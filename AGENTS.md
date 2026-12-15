# 내 옷장 사이즈 (PWA)

구매한 옷의 실측 사이즈를 저장하고, 새 옷의 사이즈표와 비교해 사이즈를 추천하는 개인용 PWA. 사용자는 한 명이고, 화면 문구는 한국어로 쓴다.

## 구조
- 앱은 빌드 과정 없는 정적 웹앱이다. 앱에는 프레임워크나 npm 패키지를 추가하지 않는다. Node.js는 `worker/` 배포에만 쓴다.
- `js/app.js`: 화면과 해시 라우터. `js/db.js`: IndexedDB. `js/records.js`: 백업 검증과 값 검사 함수. `js/sizeParser.js`: 사이즈표 텍스트 해석. `js/measures.js`: 측정 항목, 카테고리, 브랜드. `js/extract.js`: 캡처 읽기 서버 호출.
- 옷 데이터는 기기 IndexedDB에만 있다. 서버는 캡처 이미지를 읽기만 하고 아무것도 저장하지 않는다.
- `worker/`: 캡처 읽기 서버 (Cloudflare Worker, https://closet-lookup.closet-lookup.workers.dev). `POST /extract`에 이미지를 받아 Claude API(`claude-opus-5-5`, 구조화된 출력)로 실측 사이즈표를 읽는다. 접근 비밀번호(`ACCESS_TOKEN`), 하루 한도(`DAILY_LIMIT`), 허용 출처(`ALLOWED_ORIGINS`)로 보호한다.

## 실행과 테스트
- `python tools/serve_local.py` → http://localhost:8765
- 테스트 페이지는 `python tools/serve_local.py --port 8766`으로 별도 포트에서 연다 (실제 데이터를 쓰기 때문).
  - `tools/parser-test.html`: 사이즈표 해석
  - `tools/backup-test.html`: 백업 불러오기와 악성 입력 차단
  - `tools/ui-test.html`: 등록 → 저장 → 비교 흐름
  - `tools/capture-test.html#token=<접근 비밀번호>`: 캡처 읽기 전체 흐름 (실제 서버 호출, 크레딧 소량 사용)
- 새 파일을 추가하면 `tools/serve_local.py`의 `FILES`와 `sw.js`의 `SHELL`에도 넣는다.
- 헤드리스 Edge로 확인할 때 IndexedDB 작업은 `--virtual-time-budget`과 함께 타이머를 계속 돌려야 끝난다 (테스트 페이지들의 tick 참고).

## 보안 규칙
- `innerHTML`에 넣는 사용자 값은 모두 `esc()`로 감싼다. 사진, ID, 착용감, 링크는 `records.js`의 `safePhoto`, `safeItemId`, `safeFit`, `safeProductUrl`을 거친다.
- 백업으로 들어오는 데이터는 `parseBackup`에서 검증한다. 새 필드를 추가하면 거기에도 검증을 넣는다.
- `index.html`의 CSP를 지킨다: 인라인 스크립트, 인라인 스타일, `eval`을 쓰지 않는다. 외부 서버를 호출하게 되면 `connect-src`에 그 주소만 추가한다.
- 다른 쇼핑몰의 봇 차단(Cloudflare 등)을 우회하는 수집 코드를 만들지 않는다. 스파오·SSF샵·무신사 모두 robots.txt로 일반 봇을 막는다. Claude 웹 조회로 무신사 상품은 찾을 수 있지만 상품 페이지 텍스트에 사이즈표가 없고(2026-12 확인) 1회 약 $0.5라서, 사이즈표는 캡처 읽기·붙여넣기·수기 입력으로 받는다.
- 서버 응답은 믿지 않는다: 앱은 `records.js`의 `toSizeTable`로 다시 검증한다.

## 배포
- 서버: `worker/`에서 `npx wrangler deploy`. 비밀 값은 `npx wrangler secret put <이름>`으로만 넣는다 (PowerShell에서는 `npx.cmd`, 키는 `Get-Clipboard |`로 파이프). `worker/.access-token`은 앱 접근 비밀번호이며 커밋하지 않는다. 로그는 `npx wrangler tail`.
- GitHub Pages: https://gopink.github.io/closet-size/ (저장소 GoPink/closet-size, `main` 브랜치 루트). push하면 1~2분 뒤 반영된다.
- 앱 파일을 바꿔 배포할 때는 `sw.js`의 `CACHE` 버전 숫자를 올린다. 올리지 않으면 설치된 앱의 오프라인 사본이 갱신되지 않는다.
