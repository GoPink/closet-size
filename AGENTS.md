# 내 옷장 사이즈 (PWA)

구매한 옷의 실측 사이즈를 저장하고, 새 옷의 사이즈표와 비교해 사이즈를 추천하는 개인용 PWA. 사용자는 한 명이고, 화면 문구는 한국어로 쓴다.

## 구조
- 앱은 빌드 과정 없는 정적 웹앱이다. 앱에는 프레임워크나 npm 패키지를 추가하지 않는다. Node.js는 `worker/` 배포에만 쓴다.
- `js/app.js`: 화면과 해시 라우터. `js/db.js`: IndexedDB. `js/records.js`: 백업 검증과 값 검사 함수. `js/sizeParser.js`: 사이즈표 텍스트 해석. `js/measures.js`: 측정 항목(단위 포함), 카테고리(11개 + 예전 분류 `legacy`), 브랜드. `js/extract.js`: 서버 호출(캡처 읽기, 품번 조회).
- 옷 데이터는 기기 IndexedDB에만 있다. 서버는 캡처를 Claude에 보내고, Durable Object에는 날짜와 사용 횟수만 기록한다.
- `worker/`: 서버 (Cloudflare Worker, https://closet-lookup.closet-lookup.workers.dev), Claude API(`claude-opus-5-5`).
  - `POST /extract`: 캡처 1~3장(한 사이즈표를 나눠 찍은 것)과 분류 힌트를 받아 구조화된 출력으로 실측 사이즈표를 읽는다. 하루 한도 `DAILY_LIMIT`.
  - `POST /identify`: 브랜드와 품번으로 상품명과 분류를 찾는다. Claude `web_fetch`로 무신사 검색 결과 페이지(`musinsa.com/search/goods?keyword=품번`, 서버 렌더링, robots.txt가 Claude-User 허용)를 먼저 읽고, 없으면 웹 검색 1회. 1회 약 110원. 하루 한도 `IDENTIFY_LIMIT`.
  - 접근 비밀번호(`ACCESS_TOKEN`), 한국 시간 기준 하루 한도, 허용 출처(`ALLOWED_ORIGINS`)로 보호한다. 비밀번호는 기기 브라우저의 localStorage(`closet.accessToken`)에 저장한다.
  - 측정 항목이나 분류를 바꾸면 `worker/src/claude.js`의 `MEASURE_KEYS`, `CATEGORY_KEYS`, 프롬프트도 함께 바꾼다.

## 디자인
- 화면을 만들거나 고칠 때는 `DESIGN.md`(미니멀 모노톤)를 따른다. 색·크기는 `css/style.css`의 `:root` 변수만 쓴다.

## 실행과 테스트
- `python tools/serve_local.py` → http://localhost:8765
- 테스트 페이지는 `python tools/serve_local.py --port 8766`으로 별도 포트에서 연다 (실제 데이터를 쓰기 때문).
  - `tools/parser-test.html`: 사이즈표 해석
  - `tools/backup-test.html`: 백업 불러오기와 악성 입력 차단
  - `tools/ui-test.html`: 등록 → 저장 → 비교 흐름
  - `tools/capture-test.html`: 모의 서버 응답으로 품번 조회, 캡처 2장 읽기, 색상 반영과 소수점 실측값 저장
- 새 파일을 추가하면 `tools/serve_local.py`의 `FILES`와 `sw.js`의 `SHELL`에도 넣는다.
- 헤드리스 Edge로 확인할 때 IndexedDB 작업은 `--virtual-time-budget`과 함께 타이머를 계속 돌려야 끝난다 (테스트 페이지들의 tick 참고).

## 보안 규칙
- `innerHTML`에 넣는 사용자 값은 모두 `esc()`로 감싼다. 사진, ID, 착용감, 링크는 `records.js`의 `safePhoto`, `safeItemId`, `safeFit`, `safeProductUrl`을 거친다.
- 백업으로 들어오는 데이터는 `parseBackup`에서 검증한다. 새 필드를 추가하면 거기에도 검증을 넣는다.
- `index.html`의 CSP를 지킨다: 인라인 스크립트, 인라인 스타일, `eval`을 쓰지 않는다. 외부 서버를 호출하게 되면 `connect-src`에 그 주소만 추가한다.
- 다른 쇼핑몰의 봇 차단(Cloudflare 등)을 우회하는 수집 코드를 만들지 않는다. 스파오·SSF샵·무신사 모두 robots.txt로 일반 봇을 막는다. Claude 웹 조회로 무신사 상품은 찾을 수 있지만 상품 페이지 텍스트에 사이즈표가 없고(2026-12 확인) 1회 약 $0.5라서, 사이즈표는 캡처 읽기·붙여넣기·수기 입력으로 받는다.
- 서버 응답은 믿지 않는다: 앱은 `records.js`의 `toSizeTable`로 다시 검증한다.

## 배포
- 서버: `worker/`에서 `npx wrangler deploy`. 최초 배포 시 SQLite Durable Object 마이그레이션이 적용되고 하루 사용 횟수는 새 저장소에서 시작한다. 비밀 값은 `npx wrangler secret put <이름>`으로 넣는다 (PowerShell에서는 `npx.cmd`). `worker/.access-token`은 커밋하지 않는다. 로그는 `npx wrangler tail`.
- GitHub Pages: https://gopink.github.io/closet-size/ (저장소 GoPink/closet-size, `main` 브랜치 루트). push하면 1~2분 뒤 반영된다.
- 앱 파일을 바꿔 배포할 때는 `sw.js`의 `CACHE` 버전 숫자를 올린다. 올리지 않으면 설치된 앱의 오프라인 사본이 갱신되지 않는다.
