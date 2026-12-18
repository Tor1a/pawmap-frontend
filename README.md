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
| `seedPlaces(places)` | 장소 목업을 넣고 넣은 id 배열을 돌려준다. 각 항목은 `lat`·`lng`만 필수이고 나머지는 기본값이다(id 800001부터, 이름 "목업 장소 {id}", 카페, 강아지 동반, 정책·리뷰 없음). `name`처럼 `Place` 필드를 주면 그 값을 쓴다. 지도 핀 묶기 확인용이다. 아래 "지도 핀 묶기" 참고. | `pawmapMock.seedPlaces([{ lat: 37.5665, lng: 126.978 }])` |
| `reset()` | 유도한 오류, 제보·신고 상태, 목업 리뷰, `seedPlaces`로 넣은 장소를 모두 비운다. 로그인 상태는 그대로 둔다. | `pawmapMock.reset()` |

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

## 지도 핀 묶기

지도의 장소 핀이 가까이 몰리면 숫자가 적힌 동그라미 하나로 묶어 보여 준다. 카카오 SDK의 클러스터러 라이브러리는 쓰지 않고 직접 묶는다.

- 지도 확대 레벨 4 이상에서만 묶는다. 레벨 3 이하는 항상 낱개 핀이다.
- 묶음 중심에서 가로·세로 60px 안에 있는 장소끼리 한 묶음이 된다. 묶음 안 숫자는 장소 수이고, 동그라미를 누르면 지도가 한 단계 확대된다.
- 선택한 장소는 묶음에서 빠져 선택 핀으로 보인다. 장소 제보 중에는 동그라미를 눌러도 확대되지 않는다.
- 지도가 움직이거나 확대·축소되면 다시 묶는다.
- 지도 틀(DOM)에 `data-cluster-count`(붙은 동그라미 수)와 `data-clustered-places`(동그라미 안 장소 수의 합)가 붙는다. 화면에서 센 값과 대조할 때 쓴다. 화면 안 장소만 묶으므로 중심이 화면 안에 있는 동그라미 개수·숫자 합과 같다(화면 끝에 반쯤 걸린 원도 센다).

### 설정 상수

묶는 기준 값은 `src/features/map/clusterOptions.ts`에 모여 있다. 값을 바꿀 때는 이 파일만 고친다.

| 상수 | 뜻 |
|---|---|
| `MIN_CLUSTER_LEVEL` | 이 레벨부터 묶는다 |
| `CLUSTER_GRID_PX` | 묶는 거리(화면 px) |
| `WCONG_PER_PX_AT_LEVEL3` | 레벨 3에서 화면 1px의 거리. 레벨별 px 환산에 쓴다 |

같은 파일에 동그라미 크기 단계(`clusterSize`), 안의 숫자 표기(`clusterText`), 마우스 제목(`clusterTitle`)을 정하는 함수도 있다. 묶는 계산은 `clusterPlaces.ts`, 지도에 붙이는 일은 `useClusterLayer.ts`가 맡는다.

### 개발 모드에서 장소 많이 넣기

목업은 빈 목록으로 시작하므로, 묶이는 모습을 보려면 개발 서버(`npm run dev`)를 연 브라우저 콘솔에서 `pawmapMock.seedPlaces`로 장소를 넣는다. `seedPlaces`는 개발 모드에서만 있다.

1. 지도를 보고 싶은 곳에 둔다.
2. 지도 중심 근처 좌표로 장소를 만들어 넣는다. 목업의 장소 조회는 지도 중심에서 반경 안의 장소만 돌려주므로, 중심에서 먼 좌표는 목록에 안 나온다.

```js
// 지도 중심 (lat, lng) 근처에 장소 200곳을 흩뿌린다. 중심 좌표는 지금 보는 곳으로 바꾼다.
const c = { lat: 37.5665, lng: 126.978 }
pawmapMock.seedPlaces(
  Array.from({ length: 200 }, () => ({
    lat: c.lat + (Math.random() - 0.5) * 0.02,
    lng: c.lng + (Math.random() - 0.5) * 0.02,
  })),
)
```

3. 지도를 한 번 움직이거나 확대·축소해 장소를 다시 불러온다. 레벨 4 이상이면 동그라미가 보인다.
4. 같은 좌표 여러 곳, 가까운 2곳 같은 경계 모양은 좌표를 직접 적어 넣는다. 이름은 `{ lat, lng, name: '목업 카페' }`처럼 줄 수 있다.
5. 비우려면 `pawmapMock.reset()`을 부른다. 새로고침해도 사라진다.

### 성능 측정 빌드

`npm run build`는 `.env/.env.prod`를 읽는다. 이 파일이 없거나 거기에 `VITE_KAKAO_MAP_APP_KEY`가 없으면 키 없음 안내만 들어가고 지도 코드가 번들에서 빠진다. 이 경우 지도 성능 측정이나 번들 검색은 아래처럼 개발 모드 환경으로 빌드한다.

```sh
npx vite build --mode development --outDir /tmp/pawmap-dist   # 저장소 밖에 만든다
npx vite preview --mode development --outDir /tmp/pawmap-dist --port 5173 --strictPort
```

- 이 빌드는 배포용 번들과 같이 개발 모드가 꺼져 있다(`import.meta.env.DEV`가 false). 그래서 `pawmapMock`과 `seedPlaces`가 없고 MSW 목업도 켜지지 않는다. 측정할 장소는 Playwright의 `page.route`로 `/api/places` 응답을 바꿔 넣는다.
- 개발 모드 전용 코드(`seedPlaces`, 레벨 대조 경고)가 번들에 없는지는 이 빌드 결과물에서 문자열로 확인한다.
- 측정이 끝나면 만든 빌드 폴더를 지운다. 키 값이 든 출력은 로그·문서에 남기지 않는다.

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
