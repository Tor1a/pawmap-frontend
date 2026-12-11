import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { server } from '../../test/server'
import { ApiError, customFetch } from './fetcher'
import type { LoginResponse } from './generated/pawmap'
import { refreshSession, useSession } from './session'

const LOGIN: LoginResponse = { accessToken: 'token-1', expiresIn: 900, member: { id: 7, nickname: '초코맘', role: 'USER' } }
const REFRESHED: LoginResponse = { ...LOGIN, accessToken: 'token-2' }

function countingRefresh(response: () => Response) {
  const calls = { count: 0 }
  server.use(
    http.post('*/api/auth/refresh', () => {
      calls.count++
      return response()
    }),
  )
  return calls
}

afterEach(() => useSession.getState().signOut())

describe('session', () => {
  it('refreshSession is single-flight', async () => {
    const calls = countingRefresh(() => HttpResponse.json(REFRESHED))

    const results = await Promise.all([refreshSession(), refreshSession(), refreshSession()])

    expect(results).toEqual([true, true, true])
    expect(calls.count).toBe(1)
    expect(useSession.getState()).toMatchObject({ status: 'signedIn', accessToken: 'token-2' })
  })

  it('signs out when refresh fails', async () => {
    useSession.getState().signIn(LOGIN.accessToken)
    countingRefresh(() => new HttpResponse(null, { status: 401 }))

    expect(await refreshSession()).toBe(false)
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', accessToken: null })
  })

  it('attaches bearer token', async () => {
    useSession.getState().signIn(LOGIN.accessToken)
    let authorization: string | null = null
    server.use(
      http.get('*/api/members/me', ({ request }) => {
        authorization = request.headers.get('Authorization')
        return HttpResponse.json(LOGIN.member)
      }),
    )

    await customFetch('/api/members/me')

    expect(authorization).toBe('Bearer token-1')
  })

  it('refreshes once for concurrent 401s and retries each request with the new token', async () => {
    useSession.getState().signIn(LOGIN.accessToken)
    const calls = countingRefresh(() => HttpResponse.json(REFRESHED))
    server.use(
      http.get('*/api/members/me', ({ request }) =>
        request.headers.get('Authorization') === 'Bearer token-2'
          ? HttpResponse.json(LOGIN.member)
          : new HttpResponse(null, { status: 401 })),
    )

    const results = await Promise.all([customFetch('/api/members/me'), customFetch('/api/members/me')])

    expect(results.map((r) => (r as { status: number }).status)).toEqual([200, 200])
    expect(calls.count).toBe(1)
  })

  it('throws 401 and signs out when refresh also fails', async () => {
    useSession.getState().signIn(LOGIN.accessToken)
    const calls = countingRefresh(() => new HttpResponse(null, { status: 401 }))
    server.use(http.get('*/api/members/me', () => new HttpResponse(null, { status: 401 })))

    await expect(customFetch('/api/members/me')).rejects.toMatchObject({ status: 401 })
    expect(calls.count).toBe(1)
    expect(useSession.getState().status).toBe('signedOut')
  })

  it('signs out when the retry after a successful refresh is still 401', async () => {
    useSession.getState().signIn(LOGIN.accessToken)
    const calls = countingRefresh(() => HttpResponse.json(REFRESHED))
    server.use(http.get('*/api/members/me', () => new HttpResponse(null, { status: 401 })))

    await expect(customFetch('/api/members/me')).rejects.toMatchObject({ status: 401 })
    expect(calls.count).toBe(1)
    expect(useSession.getState()).toMatchObject({ status: 'signedOut', accessToken: null })
  })

  it('serializes refresh across tabs with a Web Lock when available', async () => {
    const request = vi.fn((_name: string, fn: () => Promise<unknown>) => fn())
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
    const calls = countingRefresh(() => HttpResponse.json(REFRESHED))
    try {
      expect(await refreshSession()).toBe(true)
    } finally {
      Reflect.deleteProperty(navigator, 'locks')
    }

    expect(request).toHaveBeenCalledWith('pawmap.auth.refresh', expect.any(Function))
    expect(calls.count).toBe(1)
  })

  it('does not refresh on /api/auth/* 401', async () => {
    const calls = countingRefresh(() => HttpResponse.json(REFRESHED))
    server.use(http.post('*/api/auth/kakao/login', () => new HttpResponse(null, { status: 401 })))

    await expect(customFetch('/api/auth/kakao/login', { method: 'POST' })).rejects.toBeInstanceOf(ApiError)
    expect(calls.count).toBe(0)
  })
})
