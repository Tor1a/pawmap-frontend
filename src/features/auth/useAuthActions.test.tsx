import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { postApiAuthProviderLogin, refreshSession, useSession } from '../../shared/api'
import { getApiPlaceSubmissionsNearby } from '../../shared/api/generated/pawmap'
import { expireMockSession, MOCK_MEMBER } from '../../shared/api/mocks/handlers'
import { server } from '../../test/server'
import { readCachedMemberId, useCurrentMember, useCurrentMemberCheck, useLogout, useRefreshMemberOnSignIn, type MemberCheck } from './useAuthActions'

// U-auth: 로그인 왕복 초안의 작성 회원 식별(설계안 0절 R2-26, 1.3절, dev-lead 결재 C1).
// 실제 앱처럼 StrictMode로 렌더한다(이펙트가 두 번 돌아도 구독·요청이 한 번이어야 한다).

/** 목업 로그인 API로 리프레시 쿠키 상태(mockAuth)를 켜고 액세스 토큰을 돌려준다. 세션은 바꾸지 않는다. */
async function mockLogin(): Promise<string> {
  const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback/kakao' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
  return res.data.accessToken
}

/** GET /api/members/me 요청 수를 센다. */
function countMeRequests() {
  let count = 0
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'GET' && new URL(request.url).pathname === '/api/members/me') count++
  })
  return () => count
}

/** 다음 /api/members/me 응답들을 release()까지 붙잡는다. 놓으면 기본 목업이 응답한다. */
function holdMe() {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.get('*/api/members/me', async () => {
      await gate
    }),
  )
  return () => act(() => release())
}

/** 앱처럼 회원 정보 관찰자(머리 AccountMenu 역할)와 R7 구독(앱에 한 번)을 함께 둔다. */
function renderAuth() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const hook = renderHook(
    () => {
      useRefreshMemberOnSignIn()
      return { member: useCurrentMember(), logout: useLogout() }
    },
    { wrapper, reactStrictMode: true },
  )
  return { client, hook }
}

async function signInAndLoad() {
  const token = await mockLogin()
  const view = renderAuth()
  act(() => useSession.getState().signIn(token))
  await waitFor(() => expect(view.hook.result.current.member?.id).toBe(MOCK_MEMBER.id))
  return view
}

afterEach(() => {
  server.events.removeAllListeners()
})

describe('readCachedMemberId — 세션이 풀린 뒤에도 시작한 회원을 안다 (R2-26 고정)', () => {
  it('캐시가 없으면 null(작성 회원 모름)', () => {
    const { client } = renderAuth()
    expect(readCachedMemberId(client)).toBeNull()
  })

  it('401 자동 로그아웃(리프레시도 실패) 뒤에도 캐시의 회원 id를 돌려준다', async () => {
    const { client } = await signInAndLoad()
    expireMockSession()
    // 보호된 요청이 401 → 리프레시 401 → fetcher가 signOut만 부른다(fetcher.ts, session.ts).
    await act(async () => {
      await getApiPlaceSubmissionsNearby({ lat: 37.5, lng: 127 }).catch(() => undefined)
    })
    expect(useSession.getState().status).toBe('signedOut')
    expect(readCachedMemberId(client)).toBe(MOCK_MEMBER.id)
  })

  it('직접 로그아웃하면 회원 캐시를 지우므로 null이다 (작성 회원 모름 → 저장하지 않음, AC-F-S-23-17)', async () => {
    const { client, hook } = await signInAndLoad()
    await act(async () => {
      await hook.result.current.logout.mutateAsync()
    })
    expect(useSession.getState().status).toBe('signedOut')
    expect(readCachedMemberId(client)).toBeNull()
  })
})

describe('useRefreshMemberOnSignIn — 페이지 안에서 다시 로그인되면 회원을 다시 받는다 (R7, 결재 C1)', () => {
  it('signedOut → signedIn이면 /api/members/me를 한 번 더 받고, 받기 전에는 readCachedMemberId가 null이다', async () => {
    const meRequests = countMeRequests()
    const { client, hook } = await signInAndLoad()
    expect(meRequests()).toBe(1)

    act(() => useSession.getState().signOut())
    expect(readCachedMemberId(client)).toBe(MOCK_MEMBER.id)

    const release = holdMe()
    const token = await mockLogin()
    act(() => useSession.getState().signIn(token))
    // 갱신이 끝나기 전에는 낡은 회원을 돌려주지 않는다(C1-3).
    expect(readCachedMemberId(client)).toBeNull()
    await waitFor(() => expect(meRequests()).toBe(2))
    expect(readCachedMemberId(client)).toBeNull()

    release()
    await waitFor(() => expect(readCachedMemberId(client)).toBe(MOCK_MEMBER.id))
    expect(hook.result.current.member?.id).toBe(MOCK_MEMBER.id)
    expect(meRequests()).toBe(2)
  })

  it('다시 받기가 실패하면 계속 null(모름)이다', async () => {
    const { client } = await signInAndLoad()
    act(() => useSession.getState().signOut())
    server.use(http.get('*/api/members/me', () => new Response(null, { status: 500 })))
    const token = await mockLogin()
    act(() => useSession.getState().signIn(token))
    await waitFor(() => expect(readCachedMemberId(client)).toBeNull())
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(readCachedMemberId(client)).toBeNull()
  })

  it('첫 로그인(캐시 없음)에서는 요청이 1건이다(C1-2)', async () => {
    const meRequests = countMeRequests()
    const token = await mockLogin()
    const { client } = renderAuth()
    act(() => useSession.getState().signIn(token))
    await waitFor(() => expect(readCachedMemberId(client)).toBe(MOCK_MEMBER.id))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(meRequests()).toBe(1)
  })

  it('첫 로그인(캐시 없음)에서는 회원 쿼리를 무효화하지 않는다(C1-2 "캐시가 있을 때만", #1R 지적 2)', async () => {
    const token = await mockLogin()
    const { client } = renderAuth()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    act(() => useSession.getState().signIn(token))
    await waitFor(() => expect(readCachedMemberId(client)).toBe(MOCK_MEMBER.id))
    expect(invalidate).not.toHaveBeenCalled()
  })

  it('앱을 열 때 리프레시로 복구(unknown → signedIn)해도 요청이 1건이다(C1-2)', async () => {
    const meRequests = countMeRequests()
    await mockLogin()
    const { client } = renderAuth()
    expect(useSession.getState().status).toBe('unknown')
    await act(async () => {
      await refreshSession()
    })
    expect(useSession.getState().status).toBe('signedIn')
    await waitFor(() => expect(readCachedMemberId(client)).toBe(MOCK_MEMBER.id))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(meRequests()).toBe(1)
  })

  it('첫 /api/members/me가 진행 중일 때 세션이 풀렸다가 다른 회원으로 다시 로그인되면, 이전 응답으로 대조하지 않고 새로 받는다 (Codex 3 #1)', async () => {
    const OTHER = { ...MOCK_MEMBER, id: MOCK_MEMBER.id + 1, nickname: '다른 회원' }
    let releaseFirst = () => {}
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    let calls = 0
    server.use(
      http.get('*/api/members/me', async () => {
        calls++
        // 첫 요청(이전 회원 A)은 붙잡았다가 A로 답한다. 그 뒤 요청은 바로 B로 답한다.
        if (calls === 1) {
          await firstGate
          return HttpResponse.json(MOCK_MEMBER)
        }
        return HttpResponse.json(OTHER)
      }),
    )
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const seen: MemberCheck[] = []
    const { result } = renderHook(
      () => {
        useRefreshMemberOnSignIn()
        useCurrentMember()
        const check = useCurrentMemberCheck()
        seen.push(check)
        return check
      },
      { wrapper, reactStrictMode: true },
    )

    // A로 로그인: 첫 /me가 나가 붙잡힌다.
    const tokenA = await mockLogin()
    act(() => useSession.getState().signIn(tokenA))
    await waitFor(() => expect(calls).toBe(1))
    // 그 사이 세션이 풀리고(리프레시 실패), 다른 탭에서 로그인한 B로 이 탭이 다시 로그인된다.
    act(() => useSession.getState().signOut())
    act(() => useSession.getState().signIn('token-b'))
    // 늦게 온 A의 응답
    await act(async () => releaseFirst())

    await waitFor(() => expect(result.current).toEqual({ status: 'ready', memberId: OTHER.id }))
    expect(seen).not.toContainEqual({ status: 'ready', memberId: MOCK_MEMBER.id })
    expect(readCachedMemberId(client)).toBe(OTHER.id)
    // 취소한 A 요청 1건 + 새 세션의 요청 1건. 다시 받기가 겹쳐 더 나가지 않는다.
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls).toBe(2)
  })

  it('signedIn → signedIn(토큰만 바뀜)에서는 다시 받지 않는다(남은 한계, 결재 C1-4)', async () => {
    const meRequests = countMeRequests()
    const { client } = await signInAndLoad()
    const token = await mockLogin()
    act(() => useSession.getState().signIn(token))
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(meRequests()).toBe(1)
    expect(readCachedMemberId(client)).toBe(MOCK_MEMBER.id)
  })
})
