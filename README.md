# React + TypeScript + Vite

## 환경변수

환경변수 파일은 백엔드와 같이 `.env/` 폴더에 둔다 (git 제외). 키 목록과 설명은 루트의 `.env.example`을 본다.

| 실행 | 읽는 파일 |
|---|---|
| `npm run dev` | `.env/.env.development` |
| `npm run build`, `npm run preview` | `.env/.env.prod` |
| `vite --mode dev` | `.env/.env.dev` |

예전 위치에서 옮기기:
- 루트의 `.env.local`, `.env.development.local` 등 → 내용을 `.env/.env.development`로 옮긴다. 루트에 두면 더 이상 읽지 않는다.
- 루트에 `.env` **파일**이 있으면 같은 이름의 폴더를 만들 수 없으므로, 내용을 `.env/.env.development`로 옮긴 뒤 파일을 지우고 폴더를 만든다.
- `.env/.env.local`은 만들지 않는다. Vite는 `.env.local`을 배포 빌드에서도 읽어 로컬 설정이 번들에 섞인다.

## 목업으로 개발하기

백엔드 없이 MSW 목업으로 화면을 개발한다. 목업은 개발 서버(`npm run dev`)에서만 켜지고 배포 빌드에는 들어가지 않는다. 목업 코드는 `src/shared/api/mocks/`에 있다.

### 목업 모드 켜기

- `VITE_USE_MOCK`을 정하지 않거나 `true`로 두면 목업이 켜진다. `false`일 때만 실제 백엔드를 쓴다.
- `.env/.env.development`에 `VITE_USE_MOCK=false`가 들어 있으면 목업이 꺼져 있다. 그 줄을 `VITE_USE_MOCK=true`로 바꾸거나 지운 뒤 **개발 서버를 다시 시작**한다. (환경변수를 바꾸면 재시작해야 반영된다.)
- 목업 모드에서는 카카오·네이버 로그인 클라이언트 ID 없이도 로그인할 수 있다. 로그인하면 "목업 회원"(회원 ID 1)이 된다. 지도는 목업이 대신하지 않으므로 `VITE_KAKAO_MAP_APP_KEY`는 필요하다. 값은 `.env/`에만 두고 이 문서나 저장소에 적지 않는다.
- 목업은 실제 장소처럼 보이는 가짜 데이터를 두지 않으려고 **빈 목록**으로 시작한다. 데이터가 필요하면 아래 `seedDemo()`를 쓴다.
- 목업 상태(로그인, 시드, 유도한 오류)는 브라우저 메모리에만 있다. 새로고침하면 모두 사라지므로 시드는 새로고침 뒤 다시 한다.

### 콘솔 도구 `window.pawmapMock`

개발 서버를 연 브라우저의 개발자 도구 콘솔에서 쓴다(`src/shared/api/mocks/browser.ts`).

| 함수 | 하는 일 | 예 |
|---|---|---|
| `fail(spec, failure, times?)` | 다음 요청 `times`번(기본 1번)을 `failure` 응답으로 바꾼다. `spec`은 `'METHOD /경로'`(쿼리 제외). `failure`는 `400`, `401`, `403`, `404`, `409`, `'network'`(연결 실패). 근처 조회·제보·신고 요청에만 쓴다. | `pawmapMock.fail('POST /api/reports', 409)` |
| `expireSession()` | 로그인이 풀린 상태로 만든다. 다음 인증 요청은 401이고 토큰 갱신도 실패한다. 다시 로그인하면 풀린다. | `pawmapMock.expireSession()` |
| `seedReporters(type, id, n)` | 대상(`'PLACE'` 또는 `'REVIEW'`)을 이미 신고한 다른 회원 `n`명을 넣는다. 목업의 숨김 기준은 10명이라, 9명을 넣고 한 번 신고하면 숨겨진다. | `pawmapMock.seedReporters('PLACE', 900001, 9)` |
| `seedDemo(center?)` | 이름에 "목업"이 들어간 제보 장소 2곳("목업 제보 카페", "목업 제보 공원")과 각 장소의 다른 회원 리뷰 1건을 넣는다. `center`는 **지도 중심 좌표** `{ lat, lng }`이고, 두 장소는 그 근처에 놓인다. 주지 않으면 서울시청 좌표(`{ lat: 37.5665, lng: 126.978 }`)를 쓴다. | `pawmapMock.seedDemo()` |
| `reset()` | 유도한 오류, 제보·신고 상태, 목업 리뷰를 모두 비운다. 로그인 상태는 그대로 둔다. | `pawmapMock.reset()` |

`seedDemo({ lat, lng })`의 좌표는 지금 지도가 보여 주는 곳으로 맞춘다. 서울시청이 아닌 곳을 보고 있으면 장소가 화면 밖에 놓이고, 제보의 "근처 장소 확인"(반경 100m)에도 잡히지 않는다.

### 제보 목업 시드 방법

1. 개발 서버를 연 뒤 로그인한다(제보는 로그인이 필요하다).
2. 지도를 보고 싶은 곳에 둔다. 새 장소 제보만 확인하려면 시드 없이 "장소 제보"를 누르면 된다. 근처에 장소가 없으면 "근처에 등록된 장소가 없어요"가 나온다.
3. "근처 장소가 있는 경우"를 보려면 콘솔에서 `pawmapMock.seedDemo()`(지금 지도 중심이 서울시청이 아니면 그 좌표를 넘긴다)를 부른 뒤 "장소 제보 → 이 위치로 정하기"로 같은 위치를 정한다. 시드 장소가 가까운 순으로 나온다.
4. 오류 화면은 요청 직전에 유도한다. 예:
   - 근처 조회 실패: `pawmapMock.fail('GET /api/place-submissions/nearby', 'network')`
   - 제보 전송 400: `pawmapMock.fail('POST /api/place-submissions', 400)`
   - 로그인 풀림: `pawmapMock.expireSession()`
5. 같은 이름·가까운 장소가 있으면 기존 장소에 연결되는 응답을 목업도 흉내 낸다. 시드 장소와 비슷한 이름으로 제보하면 확인할 수 있다.

### 신고 목업 시드 방법

1. 로그인하고 `pawmapMock.seedDemo()`를 부른다. 시드 장소는 남이 제보한 장소라 "장소 신고"가 보이고, 그 장소의 목업 리뷰에는 "신고"가 보인다. 공공데이터 장소와 내가 쓴 리뷰에는 신고 버튼이 없다.
2. 시드 대상의 ID는 `pawmapMock.reset()` 뒤 첫 `seedDemo()`라면 장소 `900001`(목업 제보 카페)·`900002`(목업 제보 공원), 리뷰 `1`·`2`다. 이미 시드했거나 리뷰를 썼다면 개발자 도구 네트워크 탭에서 `/api/places`, `/api/places/{id}/reviews` 응답의 `id`를 본다.
3. 숨김 처리 확인: `pawmapMock.seedReporters('PLACE', 900001, 9)`로 다른 회원 9명을 넣고 그 장소를 신고하면 10명째라 장소가 숨겨진다(리뷰는 `seedReporters('REVIEW', 1, 9)`). 화면에는 기준 인원 숫자를 쓰지 않는다.
4. 거절·실패 화면: `pawmapMock.fail('POST /api/reports', 403)`(내가 제보·작성한 대상), `409`(이미 신고), `404`(숨겨졌거나 없는 대상), `401`, `400`, `'network'`를 신고 직전에 유도한다.
5. 처음 상태로 돌아가려면 `pawmapMock.reset()`을 부른다. 신고한 대상의 "신고함" 표시는 화면 메모리에만 있어 새로고침하면 사라진다.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
