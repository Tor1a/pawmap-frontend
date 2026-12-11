# 소셜 로그인 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** 카카오·네이버 로그인, 세션 유지·자동 갱신, 로그아웃을 지도 화면에 붙인다.

**Architecture:** shared/api/session.ts(Zustand 세션 + single-flight 갱신)를 fetcher가 쓰고, features/auth가 로그인 시작·콜백·헤더 UI를 맡는다. 라우터 없이 pathname으로 콜백 화면을 고른다.

**Tech Stack:** React 19, TypeScript, Vite, TanStack Query, Zustand, MSW, Vitest + Testing Library, orval.

**Spec:** `docs/superpowers/specs/2026-12-11-social-login-design.md`

## Global Constraints
- AGENTS.md: 서버 상태는 TanStack Query 훅, 컴포넌트에서 fetch 직접 호출 금지(`features/<기능>/use*.ts`), 기능 간 import는 shared로만.
- 액세스 토큰은 메모리에만. 갱신·코드 교환은 한 번만.
- 검증: `npm run build`, `npm test`, `npm run lint`.
- 커밋하지 않는다(사람이 `/commit`).

## Review Focus
1. StrictMode에서 시작 복구·콜백 effect가 두 번 실행돼도 refresh·login 요청은 한 번 (Task 1·3 테스트).
2. 동시에 여러 요청이 401 → refresh 한 번, 모두 재시도 (Task 1).
3. refresh도 401 → 무한 재시도 없이 signedOut (Task 1).
4. state 불일치 → 로그인 요청을 보내지 않고 오류 안내 (Task 3).
5. 로그아웃 요청 실패해도 화면은 로그아웃 상태 (Task 2).

---

### Task 1: API 타입 재생성, 세션과 fetcher
**Files:** `src/shared/api/generated/pawmap.ts`(gen:api), `src/shared/api/session.ts`, `src/shared/api/fetcher.ts`, `src/shared/api/index.ts`, `src/shared/api/mocks/handlers.ts`(auth 핸들러), 테스트 `src/shared/api/session.test.ts`
**Produces:**
- `useSession` (Zustand): `{ accessToken: string|null, member: MemberSummary|null, status: 'unknown'|'signedIn'|'signedOut', signIn(res: LoginResponse), signOut() }`
- `refreshSession(): Promise<boolean>` single-flight
- `customFetch`가 Bearer 첨부·401 갱신 재시도
- 목업: `createAuthHandlers()` — login(code 필수, provider kakao|naver) → LoginResponse + 쿠키 흉내(메모리 플래그), refresh(로그인 상태면 200, 아니면 401), logout 204, me.
- [ ] 실패 테스트: `refreshes once for concurrent 401s`, `signs out when refresh fails`, `attaches bearer token`, `refreshSession is single-flight`, `does not refresh on /api/auth/* 401`.
- [ ] 구현 → `npm test -- session` 통과.

### Task 2: 로그인 시작·헤더 UI
**Files:** `src/features/auth/loginUrl.ts`, `useAuthActions.ts`(login 시작, logout mutation), `AccountMenu.tsx`, `App.tsx`(헤더에 배치, 시작 복구), 테스트 `loginUrl.test.ts`, `AccountMenu.test.tsx`
- `buildAuthorizeUrl(provider, { clientId, redirectUri, state }): string`
- `startLogin(provider)`: state·returnTo 저장 후 `window.location.assign(url)` (목업이면 콜백 URL)
- [ ] 실패 테스트: 카카오·네이버 URL 파라미터, 로그아웃 상태 "로그인" → 제공자 선택 노출, 로그인 상태 닉네임·로그아웃, 로그아웃 실패해도 signedOut, 키 없으면 버튼 비활성화.
- [ ] 구현 → 통과.

### Task 3: 콜백 화면과 진입점
**Files:** `src/features/auth/AuthCallback.tsx`, `useLoginCallback.ts`, `src/renderApp.tsx` 또는 `App.tsx`(pathname 분기), 테스트 `AuthCallback.test.tsx`
- `parseCallbackPath(pathname): 'kakao'|'naver'|null`
- 콜백: state 확인 → login 한 번(모듈 가드) → signIn → returnTo로 `history.replaceState` + 지도 화면.
- [ ] 실패 테스트: 성공 시 login 요청 1번·세션 signedIn·주소 복원, StrictMode 이중 렌더에도 1번, state 불일치 오류·요청 없음, `error` 파라미터 오류, 백엔드 401/503 오류 안내.
- [ ] 구현 → 통과.
- [ ] 마무리: `npm run build && npm test && npm run lint`, `.env.example`에 키 추가, Codex 리뷰 1번.
