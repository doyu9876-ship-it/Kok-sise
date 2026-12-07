"""콕시세 가격 수집기 (쿠팡 파트너스 오픈 API).

products.json 의 모델별 쿠팡 최저가를 찾아 docs/data/history.json 에 하루 최저가를 쌓고,
사이트가 읽는 docs/data/latest.json 을 만든다.

쿠팡 검색 API는 호출 제한이 엄격하다(위반 시 24시간 정지, 반복되면 계정 제한).
그래서 한 번 실행할 때 BATCH_SIZE(기본 8)개 검색만 하고, 다음 실행 때 이어서 한다.
GitHub Actions가 매시간 돌면 22개 검색이 약 3시간에 한 바퀴 돈다.

실행:
  COUPANG_ACCESS_KEY=... COUPANG_SECRET_KEY=... python collector/collect.py
  MOCK=1 python collector/collect.py                 # API 없이 가짜 응답으로 테스트
  MOCK=1 python collector/collect.py --backfill 180  # 테스트용 가짜 이력 180일 생성
  python collector/collect.py --test "KBB79 셔틀콕"   # 검색 1회만 해서 결과 확인 (호출 1회 사용)
"""
import json, os, re, sys, time, random, html, hmac, hashlib, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "docs", "data")
KST = timezone(timedelta(hours=9))
MOCK = os.environ.get("MOCK") == "1"

CP_HOST = "https://api-gateway.coupang.com"
CP_PATH = "/v2/providers/affiliate_open_api/apis/openapi/v1/products/search"
SUB_ID = os.environ.get("COUPANG_SUB_ID") or "koksise"  # 파트너스 리포트에서 이 사이트 실적을 구분하는 채널 ID
BATCH_SIZE = int(os.environ.get("BATCH_SIZE") or 8)       # 1회 실행당 검색 횟수 (시간당 10회 미만 유지)
CALL_GAP = 4  # 검색 사이 간격(초)

HISTORY_DAYS = 400   # 보관 기간
MIN_DAYS_FOR_SIGNAL = 14  # 쿠팡(매일) 기록이 이보다 짧으면 '수집 중'
MIN_WEB_POINTS = 4        # 다나와 최저가(주 1회 직접 입력) 기록이 이보다 적으면 '수집 중'
# 다나와 최저가 입력표(구글 시트). '링크가 있는 모든 사용자: 뷰어'로 공유돼 있어야 읽을 수 있다.
SHEET_ID = os.environ.get("SHEET_ID") or "1-qp0YTz9WMSKL54liBU98lKO1DVjkE5-CJE0OOL9OU4"


def today():
    return datetime.now(KST).strftime("%Y-%m-%d")


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def save(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


# ---------- 검색 ----------
def cp_auth(method, path, query):
    ak, sk = os.environ.get("COUPANG_ACCESS_KEY"), os.environ.get("COUPANG_SECRET_KEY")
    if not ak or not sk:
        sys.exit("COUPANG_ACCESS_KEY / COUPANG_SECRET_KEY 환경변수가 없습니다. (테스트는 MOCK=1)")
    signed = time.strftime("%y%m%dT%H%M%SZ", time.gmtime())
    msg = signed + method + path + query
    sig = hmac.new(sk.encode(), msg.encode(), hashlib.sha256).hexdigest()
    return f"CEA algorithm=HmacSHA256, access-key={ak}, signed-date={signed}, signature={sig}"


class RateLimited(Exception):
    pass


def search(query):
    """쿠팡 검색 결과를 공통 형식 [{title, lprice, mallName, link}] 으로 돌려준다."""
    if MOCK:
        return mock_search(query)
    q = urllib.parse.urlencode({"keyword": query, "limit": 10, "subId": SUB_ID, "imageSize": "300x300"}, quote_via=urllib.parse.quote)
    req = urllib.request.Request(f"{CP_HOST}{CP_PATH}?{q}", headers={
        "Authorization": cp_auth("GET", CP_PATH, q), "Content-Type": "application/json;charset=UTF-8"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            body = json.load(r)
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "ignore")[:300]
        if e.code in (403, 429):
            # 제한에 걸리면 즉시 멈춘다. 재시도하면 정지가 길어진다.
            raise RateLimited(f"{e.code} {txt}")
        print(f"  ! {query}: HTTP {e.code} {txt}")
        return []
    except Exception as e:
        print(f"  ! {query}: {e}")
        return []
    if str(body.get("rCode")) != "0":
        print(f"  ! {query}: {body.get('rCode')} {body.get('rMessage')}")
        return []
    items = []
    for it in (body.get("data") or {}).get("productData", []):
        items.append({"title": it.get("productName", ""), "lprice": it.get("productPrice", 0),
                      "mallName": "쿠팡 로켓배송" if it.get("isRocket") else "쿠팡",
                      "link": it.get("productUrl", ""), "pid": it.get("productId"),
                      "image": it.get("productImage", "")})
    return items


# ---------- 수량 파싱 ----------
def clean(t):
    return html.unescape(re.sub(r"<[^>]+>", "", t or ""))


def parse_qty(title):
    """제목에서 셔틀콕 개수 추정. 모르면 None.
    '1타 6개입'처럼 개수가 명시되면 개수를, 없으면 '타'(12개)로 계산한다."""
    t = title.replace(" ", "")
    m = re.search(r"(\d+)(개입|개|P|pcs)", t, re.I)
    if m and int(m.group(1)) in (2, 3, 6, 10, 12, 24, 36, 60, 120, 144, 240, 300):
        return int(m.group(1))
    m = re.search(r"(\d+)타", t)
    if m:
        return int(m.group(1)) * 12
    if re.search(r"(한|1)박스", t):
        return 300
    return None


# 셔틀콕 이름이 들어가도 셔틀콕 자체가 아닌 상품
GLOBAL_EXCLUDE = ["키링", "열쇠고리", "키홀더", "스티커", "케이스", "거치대", "런처", "연습기",
                  "머신", "리턴", "보관통", "가방", "라켓", "그립", "스트링", "양말", "티셔츠"]


def match(item, cfg, qty, ref):
    """이 검색 결과가 해당 모델·수량의 상품인지 판정."""
    title = clean(item.get("title"))
    up = title.upper().replace(" ", "")
    if not any(k.upper().replace(" ", "") in up for k in cfg["include"]):
        return None
    if not all(k.upper().replace(" ", "") in up for k in cfg.get("must", [])):
        return None
    if any(k.upper().replace(" ", "") in up for k in cfg.get("exclude", []) + GLOBAL_EXCLUDE):
        return None
    try:
        price = int(item.get("lprice") or 0)
    except ValueError:
        return None
    if price <= 0:
        return None
    q = parse_qty(title)
    if q is not None and q != qty:
        return None
    # 수량 표기가 없거나 이상한 가격(부품·세트·오기)은 기준가 대비 밴드로 거른다
    lo, hi = (0.55, 1.6) if q is not None else (0.7, 1.35)
    if not (ref * lo <= price <= ref * hi):
        return None
    return {"price": price, "mall": item.get("mallName") or "", "title": title, "image": item.get("image") or "",
            "link": item.get("link") or "", "qtyKnown": q is not None}


def best_offers(query, cfg, qty, ref, items=None):
    items = search(query) if items is None else items
    hits = [h for h in (match(i, cfg, qty, ref) for i in items) if h]
    hits.sort(key=lambda h: (h["price"], not h["qtyKnown"]))
    seen, out = set(), []
    for h in hits:
        k = h["link"] or h["title"]
        if k in seen:
            continue
        seen.add(k)
        out.append(h)
        if len(out) == 5:
            break
    return out


# ---------- 통계 ----------
def pct(vals, p):
    s = sorted(vals)
    k = (len(s) - 1) * p
    f = int(k)
    return s[f] + (s[min(f + 1, len(s) - 1)] - s[f]) * (k - f)


def stats(series, current, min_n=MIN_DAYS_FOR_SIGNAL):
    """series: [[날짜, 가격], ...] 최근 1년. 저점선=하위 20%, 고점선=상위 20%."""
    cut = (datetime.now(KST).date() - timedelta(days=365)).isoformat()
    vals = [v for d, v in series if d >= cut]
    if not vals:
        return {"days": 0, "signal": "collecting"}
    avg = sum(vals) / len(vals)
    low, high = pct(vals, 0.2), pct(vals, 0.8)
    st = {"days": len(vals), "avg": round(avg), "low": round(low), "high": round(high),
          "min": min(vals), "max": max(vals)}
    if len(vals) < min_n:
        st["signal"] = "collecting"
    elif current <= low:
        st["signal"] = "low"
    elif current >= high:
        st["signal"] = "high"
    else:
        st["signal"] = "mid"
    return st


# ---------- 다나와 최저가 입력표 ----------
def parse_date(t):
    """'2026-12-07', '2026. 12. 7', '2026/12/7', '12/7/2026' 모두 받아 'YYYY-MM-DD'로."""
    t = (t or "").strip()
    m = re.match(r"^(\d{4})\D+(\d{1,2})\D+(\d{1,2})", t)
    if m:
        y, mo, da = m.groups()
    else:
        m = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})", t)
        if not m:
            return None
        mo, da, y = m.groups()
    try:
        return datetime(int(y), int(mo), int(da)).date().isoformat()
    except ValueError:
        return None


def read_sheet_csv(text):
    """입력표 CSV → {ID: [[날짜, 가격], ...]}. 1행은 머리글, 5열부터 날짜 열."""
    import csv, io
    rows = list(csv.reader(io.StringIO(text)))
    if not rows:
        return {}
    cols = [(i, parse_date(h)) for i, h in enumerate(rows[0])]
    cols = [(i, d) for i, d in cols if d]
    out = {}
    for row in rows[1:]:
        if not row or not row[0].strip():
            continue
        key, pts = row[0].strip(), {}
        for i, d in cols:
            if i < len(row):
                v = re.sub(r"[^0-9]", "", row[i])
                if v and int(v) > 0:
                    pts[d] = int(v)
        if pts:
            out[key] = sorted([d, v] for d, v in pts.items())
    return out


def load_sheet():
    if MOCK:
        p = os.path.join(ROOT, "collector", "mock_sheet.csv")
        return read_sheet_csv(open(p, encoding="utf-8").read()) if os.path.exists(p) else {}
    if not SHEET_ID:
        return {}
    url = f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv"
    try:
        with urllib.request.urlopen(url, timeout=20) as r:
            data = read_sheet_csv(r.read().decode("utf-8-sig"))
        print(f"  입력표: {len(data)}개 항목, 기록 {sum(len(v) for v in data.values())}건")
        return data
    except Exception as e:
        print(f"  ! 입력표를 읽지 못했습니다 (공유 설정 확인): {e}")
        return None


# ---------- 실행 ----------
def jobs_of(products):
    """검색 작업 목록: (작업키, 상품설정, 검색어, 수량, 기준가). 박스는 '@box'."""
    out = []
    for c in products:
        out.append((c["id"], c, c["query"], c["qty"], c["ref"]))
        if c.get("box"):
            b = c["box"]
            out.append((c["id"] + "@box", c, b["query"], b["qty"], b["ref"]))
    return out


def record(hist, key, price, d):
    last = hist.get(key, [])
    series = [r for r in last if r[0] != d]
    todays = [r[1] for r in last if r[0] == d]  # 같은 날 여러 번 돌면 그날 최저가 유지
    series.append([d, min([price] + todays)])
    hist[key] = series[-HISTORY_DAYS:]


def run(backfill=0):
    products = load(os.path.join(ROOT, "products.json"), [])
    hist_path, off_path = os.path.join(DATA, "history.json"), os.path.join(DATA, "offers.json")
    state_path = os.path.join(DATA, "state.json")
    hist, offers_all, state = load(hist_path, {}), load(off_path, {}), load(state_path, {"cursor": 0})
    prev = load(os.path.join(DATA, "latest.json"), {"products": []})
    prev_sig = {p["id"]: p.get("signal") for p in prev.get("products", [])}
    d = today()

    if backfill and MOCK:
        mock_backfill(products, hist, backfill)

    # 이번 실행에서 검색할 작업만 고른다 (이어달리기)
    jobs = jobs_of(products)
    n = len(jobs) if MOCK else min(BATCH_SIZE, len(jobs))
    start = state.get("cursor", 0) % len(jobs)
    todo = [jobs[(start + i) % len(jobs)] for i in range(n)]
    done, failed = 0, []
    for i, (key, cfg, query, qty, ref0) in enumerate(todo):
        last = hist.get(key, [])
        ref = last[-1][1] if last else ref0
        try:
            offers = best_offers(query, cfg, qty, ref)
        except RateLimited as e:
            print(f"  !! 호출 제한 응답을 받아 이번 실행을 멈춥니다: {e}")
            break
        done += 1
        if offers:
            record(hist, key, offers[0]["price"], d)
            offers_all[key] = {"date": d, "list": [{k: o[k] for k in ("price", "mall", "link", "image", "title")} for o in offers]}
            print(f"  {query}: {offers[0]['price']:,}원 (후보 {len(offers)}개)")
        else:
            failed.append(key)
            print(f"  {query}: 맞는 상품 없음 — products.json 의 query/include/exclude 를 확인하세요")
        if not MOCK and i < len(todo) - 1:
            time.sleep(CALL_GAP)
    state["cursor"] = (start + done) % len(jobs)
    state["lastRun"] = datetime.now(KST).strftime("%Y-%m-%d %H:%M")
    state.setdefault("failCount", {})
    for key, *_ in todo[:done]:
        state["failCount"][key] = state["failCount"].get(key, 0) + 1 if key in failed else 0

    # 다나와 최저가 입력표: 시트가 원본이라 매번 통째로 덮어쓴다 (못 읽으면 지난 기록 유지)
    sheet = load_sheet()
    if sheet is not None:
        for k in [k for k in hist if k.endswith("@web")]:
            del hist[k]
        for k, series in sheet.items():
            hist[k + "@web"] = series

    # 전체 상품의 최신 상태로 latest.json 을 다시 만든다.
    # 시세(가격·저점 판단)는 인터넷 최저가가 있으면 그것으로, 없으면 쿠팡 가격으로.
    out = []
    for cfg in products:
        key = cfg["id"]
        cp, web = hist.get(key, []), hist.get(key + "@web", [])
        series, src = (web, "web") if web else (cp, "coupang")
        if not series:
            continue
        price = series[-1][1]
        min_n = MIN_WEB_POINTS if src == "web" else MIN_DAYS_FOR_SIGNAL
        st = stats(series, price, min_n)
        of = offers_all.get(key) or {}
        coupang = None
        if cp:
            coupang = {"price": cp[-1][1], "unit": round(cp[-1][1] / cfg["qty"]), "checked": cp[-1][0],
                       "link": next((o.get("link") for o in of.get("list", []) if o.get("link")), "")}
        box = None
        bweb, bcp = hist.get(key + "@box@web"), hist.get(key + "@box", [])
        bs = bweb or bcp
        if cfg.get("box") and bs:
            bo = (offers_all.get(key + "@box") or {}).get("list") or [{}]
            box = {"price": bs[-1][1], "qty": cfg["box"]["qty"], "unit": round(bs[-1][1] / cfg["box"]["qty"]),
                   "src": "web" if bweb else "coupang", "checked": bs[-1][0],
                   "coupang": bcp[-1][1] if bcp else None, "link": bo[0].get("link", "")}
        age = (datetime.fromisoformat(d) - datetime.fromisoformat(series[-1][0])).days
        pub = {k: cfg[k] for k in ("id", "brand", "model", "qty", "mat", "use", "spd", "grade", "tags", "desc", "query")}
        pub.update({"price": price, "unit": round(price / cfg["qty"]), **st, "src": src, "minN": min_n,
                    "coupang": coupang, "offers": of.get("list", []),
                    "image": next((o.get("image") for o in of.get("list", []) if o.get("image")), ""),
                    "checked": series[-1][0], "stale": age > (14 if src == "web" else 2), "box": box,
                    "history": series[-400:],
                    "newLow": st.get("signal") == "low" and prev_sig.get(key) != "low"})
        out.append(pub)

    latest = {"updated": datetime.now(KST).strftime("%Y-%m-%d %H:%M"), "mock": MOCK,
              "source": "다나와 최저가(직접 확인) · 쿠팡", "products": out}
    os.makedirs(DATA, exist_ok=True)
    save(hist_path, hist)
    save(off_path, offers_all)
    save(state_path, state)
    save(os.path.join(DATA, "latest.json"), latest)
    print(f"완료: 검색 {done}/{len(todo)}회, 실패 {len(failed)}건, 사이트 표시 {len(out)}종, 다음 시작 위치 {state['cursor']}")
    return latest


def test_query(query):
    """검색 1회 결과를 그대로 보여준다. products.json 조건을 다듬을 때 사용."""
    items = search(query)
    print(f"'{query}' 검색 결과 {len(items)}개")
    for it in items:
        t = clean(it["title"])
        print(f"  {int(it['lprice']):>9,}원  수량={parse_qty(t)}  {t}")


# ---------- 테스트용 가짜 데이터 ----------
_rng = random.Random(7)


def mock_search(query):
    """products.json 기준가 근처의 그럴듯한 검색 결과를 만든다(수량 섞어서)."""
    products = load(os.path.join(ROOT, "products.json"), [])
    cfg = next((p for p in products if p["query"] == query or p.get("box", {}).get("query") == query), None)
    if not cfg:
        return []
    is_box = cfg.get("box", {}).get("query") == query
    ref = cfg["box"]["ref"] if is_box else cfg["ref"]
    name = f"{cfg['brand']} {cfg['include'][0]}"
    malls = ["쿠팡 로켓배송", "쿠팡", "쿠팡", "쿠팡", "쿠팡 로켓배송"]
    items = []
    bias = random.Random(query).uniform(0.9, 1.1)  # 상품마다 저점/평시/고점이 섞이도록
    for m in malls:
        p = int(ref * bias * _rng.uniform(0.98, 1.12) / 10) * 10
        label = "25타 한박스" if is_box else (f"1타 {cfg['qty']}개입" if cfg["qty"] == 12 else f"{cfg['qty']}개입")
        items.append({"title": f"{name} 셔틀콕 {label}", "lprice": p, "mallName": m,
                      "link": f"https://link.coupang.com/a/mock{len(items)}?q=" + urllib.parse.quote(query), "image": ""})
    # 잡음: 다른 수량, 엉뚱한 상품
    items.append({"title": f"{name} 셔틀콕 5타 60개", "lprice": ref * 5, "mallName": "쿠팡", "link": ""})
    items.append({"title": f"{name} 키링 열쇠고리", "lprice": 3900, "mallName": "쿠팡", "link": ""})
    return items


def mock_backfill(products, hist, days):
    end = datetime.now(KST).date()
    for cfg in products:
        targets = [(cfg["id"], cfg["ref"])]
        if cfg.get("box"):
            targets.append((cfg["id"] + "@box", cfg["box"]["ref"]))
        for key, ref in targets:
            rows, v = [], ref * 1.02
            for i in range(days, 0, -1):
                v = v * (1 + _rng.uniform(-0.025, 0.025)) + (ref - v) * 0.08
                rows.append([(end - timedelta(days=i)).isoformat(), int(v / 10) * 10])
            hist[key] = rows


if __name__ == "__main__":
    if "--test" in sys.argv:
        test_query(sys.argv[sys.argv.index("--test") + 1])
        sys.exit()
    bf = 0
    if "--backfill" in sys.argv:
        bf = int(sys.argv[sys.argv.index("--backfill") + 1])
    run(bf)
