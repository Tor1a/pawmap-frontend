import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSession } from '../../shared/api'
import { server } from '../../test/server'
import { AuthCallback } from './AuthCallback'
import { readPendingLogin } from './loginUrl'
import { parseCallbackPath } from './useLoginCallback'

const PENDING = { provider: 'kakao', state: 'state-1', returnTo: '/?q=1' }

function renderCallback(search: string, onDone = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <AuthCallback provider="kakao" search={search} onDone={onDone} />
      </QueryClientProvider>
    </StrictMode>,
  )
  return onDone
}

function countLoginRequests() {
  const bodies: unknown[] = []
  server.events.on('request:start', async ({ request }) => {
    if (request.url.includes('/api/auth/kakao/login')) bodies.push(await request.clone().json())
  })
  return bodies
}

describe('parseCallbackPath', () => {
  it('reads the provider from the callback path', () => {
    expect(parseCallbackPath('/auth/callback/kakao')).toBe('kakao')
    expect(parseCallbackPath('/auth/callback/naver')).toBe('naver')
    expect(parseCallbackPath('/auth/callback/google')).toBeNull()
    expect(parseCallbackPath('/')).toBeNull()
  })
})

describe('AuthCallback', () => {
  beforeEach(() => {
    sessionStorage.setItem('pawmap.pendingLogin', JSON.stringify(PENDING))
  })
  afterEach(() => {
    sessionStorage.clear()
    server.events.removeAllListeners()
  })

  it('exchanges the code once (even in StrictMode), signs in and returns', async () => {
    const bodies = countLoginRequests()
    const replace = vi.spyOn(window.history, 'replaceState')
    const onDone = renderCallback('?code=abc&state=state-1')

    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(bodies).toEqual([{ code: 'abc', redirectUri: 'http://localhost:3000/auth/callback/kakao', state: 'state-1' }])
    expect(useSession.getState().status).toBe('signedIn')
    expect(useSession.getState().accessToken).toMatch(/^mock-access-token-/)
    expect(readPendingLogin()).toBeNull()
    expect(replace).toHaveBeenCalledWith(null, '', '/?q=1')
  })

  it('rejects a state mismatch without calling the backend', async () => {
    const bodies = countLoginRequests()
    const onDone = renderCallback('?code=abc&state=other')

    expect(await screen.findByRole('alert')).toHaveTextContent('로그인 요청을 확인할 수 없어요')
    expect(bodies).toEqual([])
    expect(onDone).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: '지도로 돌아가기' })).toHaveAttribute('href', '/')
  })

  it('shows a cancel message when the provider returns an error', async () => {
    const bodies = countLoginRequests()
    renderCallback('?error=access_denied&state=state-1')

    expect(await screen.findByRole('alert')).toHaveTextContent('로그인을 취소했어요')
    expect(bodies).toEqual([])
  })

  it.each([
    [503, '로그인 서비스를 잠시 쓸 수 없어요'],
    [403, '이용이 정지된 계정이에요'],
    [401, '로그인하지 못했어요'],
  ])('shows a message for %i', async (status, message) => {
    server.use(http.post('*/api/auth/:provider/login', () => HttpResponse.json({ title: 'x', status }, { status })))
    const onDone = renderCallback('?code=abc&state=state-1')

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(onDone).not.toHaveBeenCalled()
    expect(useSession.getState().status).not.toBe('signedIn')
  })
})
