# 내 옷장 사이즈 (PWA)

구매한 옷의 실측 사이즈를 저장하고, 새 옷의 사이즈표와 비교해 사이즈를 추천하는 개인용 PWA. 사용자는 한 명이고, 화면 문구는 한국어로 쓴다.

## 구조
- 빌드 과정 없는 정적 웹앱이다. 프레임워크나 npm 패키지를 추가하지 않는다 (PC에 Node.js가 없다).
- `js/app.js`: 화면과 해시 라우터. `js/db.js`: IndexedDB. `js/records.js`: 백업 검증과 값 검사 함수. `js/sizeParser.js`: 사이즈표 텍스트 해석. `js/measures.js`: 측정 항목, 카테고리, 브랜드.
- 데이터는 기기 IndexedDB에만 있다. 서버는 없다.

## 실행과 테스트
- `python tools/serve_local.py` → http://localhost:8765
- 테스트 페이지는 `python tools/serve_local.py --port 8766`으로 별도 포트에서 연다 (실제 데이터를 쓰기 때문).
  - `tools/parser-test.html`: 사이즈표 해석
  - `tools/backup-test.html`: 백업 불러오기와 악성 입력 차단
  - `tools/ui-test.html`: 등록 → 저장 → 비교 흐름
- 새 파일을 추가하면 `tools/serve_local.py`의 `FILES`와 `sw.js`의 `SHELL`에도 넣는다.
- 헤드리스 Edge로 확인할 때 IndexedDB 작업은 `--virtual-time-budget`과 함께 타이머를 계속 돌려야 끝난다 (테스트 페이지들의 tick 참고).

## 보안 규칙
- `innerHTML`에 넣는 사용자 값은 모두 `esc()`로 감싼다. 사진, ID, 착용감, 링크는 `records.js`의 `safePhoto`, `safeItemId`, `safeFit`, `safeProductUrl`을 거친다.
- 백업으로 들어오는 데이터는 `parseBackup`에서 검증한다. 새 필드를 추가하면 거기에도 검증을 넣는다.
- `index.html`의 CSP를 지킨다: 인라인 스크립트, 인라인 스타일, `eval`을 쓰지 않는다. 외부 서버를 호출하게 되면 `connect-src`에 그 주소만 추가한다.
- 다른 쇼핑몰의 봇 차단(Cloudflare 등)을 우회하는 수집 코드를 만들지 않는다. 무신사는 자동 수집을 막고 있어서 사이즈표 붙여넣기 방식을 쓴다.

## 배포
- GitHub Pages: https://gopink.github.io/closet-size/ (저장소 GoPink/closet-size, `main` 브랜치 루트). push하면 1~2분 뒤 반영된다.
- 앱 파일을 바꿔 배포할 때는 `sw.js`의 `CACHE` 버전 숫자를 올린다. 올리지 않으면 설치된 앱의 오프라인 사본이 갱신되지 않는다.
