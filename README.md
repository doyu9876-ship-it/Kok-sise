# 콕시세 — 셔틀콕 가격 알리미

쿠팡 파트너스 오픈 API로 셔틀콕 쿠팡 최저가를 모으고, 1년 가격 이력으로 저점·고점을 판단해 보여주는 사이트입니다.
구매 링크가 모두 파트너스 링크라서 가격 조회와 수익화가 한 번에 됩니다.
서버 없이 **GitHub 하나로** 돌아갑니다 (수집 = GitHub Actions, 사이트 = GitHub Pages, 비용 0원).

> 네이버 쇼핑 검색 API는 2026-07-31에 종료되어 쓰지 않습니다.

```
products.json          ← 추적할 셔틀콕 목록 (모델 추가·수정은 여기만)
collector/collect.py   ← 수집기: 쿠팡 검색 → 수량·모델 필터 → 이력 누적 → 저점/고점 계산
collector/notify.py    ← 새로 저점에 들어온 콕을 텔레그램 채널로 알림 (선택)
docs/index.html, app.js← 사이트 (GitHub Pages가 docs 폴더를 그대로 공개)
docs/data/*.json       ← 자동 생성 데이터 (이력·판매처·진행위치·최신시세)
.github/workflows/collect.yml ← 매시간 자동 실행
```

## 호출 제한 — 꼭 읽어주세요

쿠팡 검색 API는 **시간당 호출 제한이 엄격**하고, 넘기면 24시간 정지, 반복되면 계정 API가 제한될 수 있습니다.
그래서 수집기는 **1회 실행에 검색 8번만** 하고 멈춘 뒤 다음 실행 때 이어서 합니다 (`docs/data/state.json`의 cursor).
매시간 실행 → 검색 22개가 약 3시간에 한 바퀴. 제한 응답(403/429)을 받으면 그 즉시 멈춥니다.
**같은 키로 다른 프로그램(블로그 자동포스팅 등)을 돌리고 있다면** Actions Variables에 `BATCH_SIZE`를 4~5로 낮추세요.

## 시작하기

1. **쿠팡 파트너스 API 키 발급** — 파트너스 로그인 → 상단 `추가기능` → `쿠팡 API` → Access Key / Secret Key 확인 (없으면 생성).
2. **GitHub 저장소 만들기** — 이 폴더 전체를 새 저장소(예: `kok-sise`)에 올립니다.
3. **비밀값 등록** — 저장소 Settings → Secrets and variables → Actions
   - Secrets: `COUPANG_ACCESS_KEY`, `COUPANG_SECRET_KEY` (필수), `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (선택)
   - Variables: `COUPANG_SUB_ID` (선택, 기본 `koksise` — 파트너스 리포트에서 이 사이트 실적 구분용), `SITE_URL`, `BATCH_SIZE`
4. **테스트 데이터 지우기** — `docs/data/*.json`은 모의 데이터입니다. 지우고 커밋하세요.
5. **첫 수집** — Actions 탭 → "셔틀콕 시세 수집" → Run workflow. 이후 매시간 자동.
6. **사이트 공개** — Settings → Pages → Branch `main`, 폴더 `/docs` → 저장.

## 내 컴퓨터에서 돌려보기

```bash
MOCK=1 python collector/collect.py --backfill 200   # API 없이 가짜 데이터로 전체 흐름 확인
cd docs && python -m http.server 8000                # http://localhost:8000 접속

COUPANG_ACCESS_KEY=... COUPANG_SECRET_KEY=... python collector/collect.py --test "KBB79 셔틀콕"  # 검색 1회 결과 확인
COUPANG_ACCESS_KEY=... COUPANG_SECRET_KEY=... python collector/collect.py   # 실제 수집 (검색 8회)
DRY_RUN=1 python collector/notify.py                 # 알림 메시지 미리보기
```
파이썬 3.9 이상이면 되고, 추가 설치는 없습니다.

## 저점·고점 판단 방식

- 모델별로 **쿠팡 하루 최저가** 1개를 기록합니다 (같은 날 여러 번 확인하면 그날 가장 싼 값).
- 최근 1년 기록 중 **하위 20% 가격 이하 = 저점**, **상위 20% 이상 = 고점**, 그 사이 = 평시가.
- 기록이 **14일 미만이면 "시세 수집 중"**으로 표시합니다. 즉, 오픈 후 2주는 데이터를 쌓는 기간입니다.

## 모델 추가하는 법 (`products.json`)

```json
{"id":"kbb-79","brand":"KBB","model":"79","query":"KBB79 셔틀콕",
 "include":["79"], "exclude":["네오","중고"], "qty":12, "ref":25720, ...,
 "box":{"query":"KBB79 셔틀콕 25타","qty":300,"ref":637500}}
```
- `query`: 쿠팡 검색어 / `include`: 제목에 반드시 있어야 할 단어 중 하나 / `exclude`: 있으면 버릴 단어
- `qty`: 기준 수량(1타=12) — 제목의 "5타", "6개입" 등을 읽어 수량이 다르면 제외합니다
- `ref`: 첫 수집 때 이상한 가격을 거르는 기준가. 이후엔 직전 가격을 기준으로 씁니다
- `box`: 25타 박스 가격도 추적하려면 추가

## 운영 체크리스트

- 처음 1~2주는 Actions 로그를 보고 "맞는 상품 없음"이 뜨는 모델의 `query`/`include`/`exclude`를 다듬으세요. `--test "검색어"`로 쿠팡이 실제로 돌려주는 상품명과 수량 인식 결과를 볼 수 있습니다 (호출 1회 사용).
- 사이트 푸터의 쿠팡 파트너스 고지 문구는 지우지 마세요 (파트너스 필수 고지).
- 쿠팡에서 안 파는 모델은 계속 "맞는 상품 없음"이 됩니다. 그런 모델은 products.json에서 빼거나 다른 모델로 바꾸세요.
