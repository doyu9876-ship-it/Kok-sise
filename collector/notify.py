"""새로 저점에 들어온 셔틀콕을 텔레그램 채널(콕시세 저점 알림방)에 올린다.

TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID 가 없으면 아무것도 하지 않는다.
DRY_RUN=1 이면 보내지 않고 메시지만 출력한다.
"""
import json, os, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.environ.get("SITE_URL", "")


def main():
    with open(os.path.join(ROOT, "docs", "data", "latest.json"), encoding="utf-8") as f:
        data = json.load(f)
    hits = [p for p in data["products"] if p.get("newLow") and not data.get("mock")]
    if os.environ.get("DRY_RUN") == "1":
        hits = [p for p in data["products"] if p.get("signal") == "low"]
    if not hits:
        print("새 저점 없음")
        return
    lines = ["🏸 콕시세 저점 알림"]
    for p in hits:
        o = (p.get("offers") or [{}])[0]
        lines.append(f"\n<b>{p['brand']} {p['model']}</b> {p['price']:,}원 (개당 {p['unit']:,}원)\n"
                     f"1년 평균 {p['avg']:,}원 · 저점선 {p['low']:,}원\n"
                     f"{o.get('mall', '')} {o.get('link', '')}")
    if SITE:
        lines.append(f"\n전체 시세: {SITE}")
    msg = "\n".join(lines)
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if os.environ.get("DRY_RUN") == "1" or not token or not chat:
        print(msg)
        return
    body = urllib.parse.urlencode({"chat_id": chat, "text": msg, "parse_mode": "HTML",
                                   "disable_web_page_preview": "true"}).encode()
    urllib.request.urlopen(f"https://api.telegram.org/bot{token}/sendMessage", body, timeout=15)
    print(f"알림 전송: {len(hits)}종")


if __name__ == "__main__":
    main()
