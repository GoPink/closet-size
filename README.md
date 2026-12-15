# 내 옷장 사이즈 (PWA)

구매한 옷의 실측 사이즈(총장, 어깨너비, 가슴단면, 소매길이 등)를 저장해 두고, 새 옷을 살 때 사이즈표를 붙여넣으면 내 옷과 비교해 사이즈를 추천해 준다.

## 1단계 기능
- **옷 등록**: 브랜드, 품번, 사이즈, 색상, 종류, 착용감(작음/딱 맞음/큼), 구매일, 가격, 메모, 사진, 상품 링크
- **사이즈표 캡처 읽기**: 상품 페이지의 실측 사이즈표를 캡처해 올리면 서버(`worker/`, Cloudflare Worker)가 Claude로 수치와 색상을 읽어 온다. 설정에서 접근 비밀번호를 입력해야 한다.
- **사이즈표 붙여넣기**: 공식 페이지의 실측 사이즈표를 복사해 붙여넣으면 자동 해석. 내 사이즈를 고르면 수치가 채워지고 전체 사이즈표도 함께 저장
  - 사이즈가 행/열 어느 쪽이든, 셀 구분이 탭·공백·줄바꿈이든 인식
  - "둘레" 값은 단면(÷2)으로 자동 변환
- **옷장 목록**: 검색, 종류별 필터
- **사이즈 비교**: 사려는 옷의 사이즈표를 붙여넣으면 기준 옷과 사이즈별 차이를 보여주고 가장 가까운 사이즈 추천
- **백업**: JSON 파일로 저장/불러오기 (데이터는 기기 안 IndexedDB에만 저장)

## 구조
빌드 과정 없는 정적 웹앱. 서버가 필요 없다.

```
index.html            앱 화면 틀 + 하단 탭
manifest.webmanifest  홈 화면 설치 정보
sw.js                 오프라인 캐시 (파일 수정 시 CACHE 버전 올리기)
css/style.css
js/app.js             화면(목록, 상세, 등록/수정, 비교, 설정)과 라우터
js/db.js              IndexedDB 저장소
js/measures.js        측정 항목, 카테고리, 브랜드 정의
js/records.js         백업 검증과 값 검사 (사진, ID, 링크 등)
js/extract.js         캡처 읽기 서버 호출
worker/               캡처 읽기 서버 (Cloudflare Worker, 배포: npx wrangler deploy)
js/sizeParser.js      사이즈표 텍스트 해석기
icons/                앱 아이콘 (tools/make_icons.py로 생성)
tools/                로컬 개발 서버와 테스트 페이지 (배포에는 불필요)
```

## PC에서 실행
```
python tools/serve_local.py
```
브라우저에서 http://localhost:8765 을 연다.

로컬 서버는 `127.0.0.1`에서만 요청을 받고, 앱과 테스트에 필요한 파일만 제공한다. `tools/ui-test.html`은 샘플 옷을 실제로 등록하므로 별도 포트에서 실행한다. 예를 들어 `python tools/serve_local.py --port 8766`으로 실행한 뒤 `http://localhost:8766/tools/ui-test.html`을 연다.

테스트: 서버를 켠 상태에서 `tools/parser-test.html`(사이즈표 해석), `tools/backup-test.html`(백업 불러오기·악성 입력 차단), `tools/ui-test.html`(등록→저장→비교 흐름)을 연다.

## 휴대폰에 설치
홈 화면 설치와 오프라인 동작에는 **HTTPS 주소**가 필요하다. 이 폴더를 GitHub Pages, Netlify, Cloudflare Pages 같은 정적 호스팅에 올리면 된다 (`tools/` 폴더는 빼도 됨).
- iPhone: Safari → 공유 → 홈 화면에 추가
- Android: Chrome 메뉴 → 앱 설치

공개 배포에서는 다른 웹앱과 브라우저 저장소를 공유하지 않는 전용 HTTPS 호스트를 사용한다. JSON 백업에는 사진, 실측 수치, 메모가 들어가며 암호화되지 않는다. 백업 가져오기는 25 MiB 이하, 2,000벌까지 지원한다.

## 다음 단계 후보
- 코디 추천, 날씨 기반 추천, "이 옷 어울릴까?" 질문 (AI API, 서버 필요)
- 여러 기기 동기화 (Supabase 등)
