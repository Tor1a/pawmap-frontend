# 소셜 로그인 (프론트 PR 1) 설계

백엔드: `pawmap-backend` PR #9(로그인), 명세 `openapi.yaml`의 `/api/auth/*`, `/api/members/me`. 사람 승인 2026-12-11.

## 의도
리뷰 작성·제보·신고(다음 PR)에 필요한 로그인을 붙인다. 장소 조회는 계속 로그인 없이 된다.

## 목표 / 비목표 / 반목표
- 목표: 카카오·네이버 로그인, 새로고침 후에도 로그인 유지, 액세스 토큰 만료 시 자동 갱신, 로그아웃, 헤더에 닉네임 표시.
- 비목표: 라우터 도입, 회원 정보 수정, 계정 연결, 다른 출처(VITE_API_BASE_URL) 배포에서의 쿠키(CORS) 처리.
- 반목표: 리프레시 요청이 동시에 두 번 나가 백엔드가 모든 토큰을 폐기하는 것, 인가 코드를 두 번 교환하는 것, 액세스 토큰을
  localStorage 등에 영구 저장하는 것.

## 접근 (승인됨)
- 라우터 없이 앱 시작 때 `location.pathname`이 `/auth/callback/{kakao|naver}`면 콜백 화면을, 아니면 지도 화면을 그린다
  (백엔드 허용 redirect URI가 이 경로로 고정). 대안 react-router는 지금 페이지가 하나뿐이라 쓰지 않는다.

## 설계
- **세션(shared/api/session.ts)**: fetcher가 써야 하므로 shared에 둔다. Zustand 스토어 `{ accessToken, member, status: 'unknown'|'signedIn'|'signedOut' }`.
  - `refreshSession()`: 진행 중인 갱신 Promise를 공유하는 single-flight. 성공하면 토큰·회원 저장, 401이면 signedOut.
  - `customFetch`: 토큰이 있으면 `Authorization: Bearer`. `/api/auth/*`가 아닌 요청이 401이면 `refreshSession()` 한 번 뒤 재시도, 그래도 401이면 signedOut.
- **시작 복구**: 앱 시작 때 한 번 `refreshSession()`(single-flight라 StrictMode 이중 실행에도 한 번만 나간다).
- **로그인 시작**: 제공자 선택 → `state`(crypto.randomUUID)와 돌아갈 곳(현재 경로·쿼리)을 sessionStorage에 두고 인가 URL로 이동.
  - 카카오 `https://kauth.kakao.com/oauth/authorize?response_type=code&client_id=…&redirect_uri=…&state=…`
  - 네이버 `https://nid.naver.com/oauth2.0/authorize?response_type=code&client_id=…&redirect_uri=…&state=…`
  - redirect_uri = `${location.origin}/auth/callback/{provider}`. client id는 `VITE_KAKAO_LOGIN_CLIENT_ID`, `VITE_NAVER_CLIENT_ID`(공개 값).
  - 목업 모드(MSW)에서는 제공자 대신 바로 `/auth/callback/{provider}?code=mock&state=…`로 이동한다.
- **콜백**: `code`·`state` 확인(state 불일치·error 파라미터면 오류 안내) → `POST /api/auth/{provider}/login` **한 번만**(모듈 수준 가드) →
  세션 저장 → sessionStorage 정리 → `history.replaceState`로 돌아갈 곳 복원.
- **헤더**: 로그아웃 상태면 "로그인"(누르면 카카오·네이버 선택), 로그인 상태면 닉네임과 "로그아웃". 로그아웃은 `POST /api/auth/logout` 뒤 세션 비움(실패해도 비움).
- **목업**: `/api/auth/{provider}/login`, `/api/auth/refresh`, `/api/auth/logout`, `/api/members/me` 핸들러. 목업 세션은 메모리.

## Claude 판단
- 세션 스토어를 features가 아닌 shared/api에 둔다(fetcher가 써야 함, features→shared 방향 유지).
- 제공자 키가 비어 있으면 그 제공자 버튼을 비활성화하고 안내한다(목업 모드 제외).
- 콜백 처리 중·실패 화면은 간단한 문구 + "지도로 돌아가기".

## 구현 중 바뀐 것 (리뷰 반영)
- 세션 스토어(Zustand)에는 액세스 토큰과 상태만 둔다. 회원 정보는 `/api/members/me` 쿼리(`useCurrentMember`)로 읽고, 로그아웃 시 그 캐시를 지운다. 앱 시작 복구도 useQuery로 실행한다.
- 토큰 갱신은 탭 안 single-flight에 더해 Web Lock(`pawmap.auth.refresh`)으로 탭 사이에서도 한 번에 하나씩 보낸다. 리프레시 쿠키를 탭들이 공유해, 동시에 보내면 백엔드가 재사용으로 보고 토큰을 모두 폐기하기 때문이다.
