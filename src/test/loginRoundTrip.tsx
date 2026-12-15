import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render } from '@testing-library/react'
import { StrictMode } from 'react'
import type * as LoginUrl from '../features/auth/loginUrl'
import { useMapStore } from '../features/map/useMapStore'
import { useSession } from '../shared/api'
import { LOGIN_DRAFT_KEY } from '../shared/lib/loginDraft'

// 로그인 왕복을 콜백 경유 재마운트로 흉내 내는 통합 테스트 도우미(설계안 5.2절).
//
// 떠나기: 테스트 파일에서 아래처럼 loginUrl을 감싼다. navigate만 대역이고 startLogin의 나머지(state, pendingLogin, 콜백 주소)는 실제 코드다.
//   vi.mock('./features/auth/loginUrl', async (importOriginal) =>
//     (await import('./test/loginRoundTrip')).withRecordedNavigation(await importOriginal()))
// 새로 열기: reopen(url). 모듈 메모리를 새 페이지처럼 되돌리고 renderApp과 같은 구성(StrictMode + QueryClientProvider + Root)으로 그린다.
//
// 되돌리기 목록(새 페이지에서 처음 값이어야 하는 모듈 수준 상태). 새 모듈 상태가 생기면 여기에 더한다.
// - useSession(Zustand): { accessToken: null, status: 'unknown' }
// - useMapStore(Zustand): getInitialState()
// - TanStack Query 캐시: 새 QueryClient(회원 캐시 포함 전부 사라짐)
// - 주소: history.replaceState
// - 같은 탭·같은 서버라 그대로 두는 것: sessionStorage(newTab이면 지움), MSW 목업 상태(mockAuth·리뷰·커뮤니티)
// - 따로 되돌리지 않는 것: session.ts의 refreshing(진행 중인 리프레시 promise). 끝나면 스스로 null이 된다.
//   reopen은 화면이 멈춘 뒤(요청이 끝난 뒤) 부른다.

/** 대역 navigate가 불린 순간의 기록. draft는 그 순간 저장소의 초안 원문이다(AC-F-S-23-22). */
export type Departure = { url: string; draft: string | null }

export const departures: Departure[] = []

/** 마지막으로 떠난 주소. 없으면 테스트를 실패시킨다. */
export function lastDeparture(): Departure {
  const last = departures.at(-1)
  if (!last) throw new Error('로그인으로 떠난 기록이 없습니다.')
  return last
}

/** vi.mock 팩토리에서 쓴다. 목업 모드 설정으로 startLogin을 실제로 돌리되, 페이지 이동만 기록으로 바꾼다. */
export function withRecordedNavigation(actual: typeof LoginUrl): typeof LoginUrl {
  const config: LoginUrl.LoginConfig = { mock: true, clientIds: {} }
  return {
    ...actual,
    loginConfigFromEnv: () => config,
    startLogin: (provider, options = {}) =>
      actual.startLogin(provider, {
        ...options,
        config,
        navigate: (url) => {
          departures.push({ url, draft: sessionStorage.getItem(LOGIN_DRAFT_KEY) })
        },
      }),
  }
}

/** 테스트 사이에 기록을 비운다. */
export function resetDepartures() {
  departures.length = 0
}

/**
 * 이 탭에서 url을 새로 연다. 지금 트리를 내리고 모듈 메모리를 새 페이지처럼 되돌린 뒤 앱을 그린다.
 * @param newTab 새 탭으로 연다(sessionStorage가 비어 있다)
 */
export async function reopen(url: string, { newTab = false }: { newTab?: boolean } = {}) {
  cleanup()
  useSession.setState({ accessToken: null, status: 'unknown' })
  useMapStore.setState(useMapStore.getInitialState(), true)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  window.history.replaceState(null, '', url)
  if (newTab) sessionStorage.clear()
  // Root는 loginUrl을 거쳐 가므로 테스트 파일의 vi.mock이 등록된 뒤에 불러온다.
  const { Root } = await import('../Root')
  let view!: ReturnType<typeof render>
  await act(async () => {
    view = render(
      <StrictMode>
        <QueryClientProvider client={client}>
          <Root />
        </QueryClientProvider>
      </StrictMode>,
    )
  })
  return { ...view, client }
}

/** 마지막으로 떠난 콜백 주소로 돌아온다(목업 로그인 → signIn → 돌아갈 곳으로 주소 바꿈 → 지도). */
export function returnFromLogin() {
  return reopen(lastDeparture().url)
}
