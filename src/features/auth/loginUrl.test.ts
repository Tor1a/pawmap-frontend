import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildAuthorizeUrl, readPendingLogin, redirectUriFor, startLogin } from './loginUrl'

afterEach(() => sessionStorage.clear())

describe('loginUrl', () => {
  it('builds kakao authorize url', () => {
    const url = new URL(buildAuthorizeUrl('kakao', { clientId: 'kakao-key', redirectUri: 'http://localhost:5173/auth/callback/kakao', state: 's1' }))

    expect(url.origin + url.pathname).toBe('https://kauth.kakao.com/oauth/authorize')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      response_type: 'code',
      client_id: 'kakao-key',
      redirect_uri: 'http://localhost:5173/auth/callback/kakao',
      state: 's1',
    })
  })

  it('builds naver authorize url', () => {
    const url = new URL(buildAuthorizeUrl('naver', { clientId: 'naver-id', redirectUri: 'http://localhost:5173/auth/callback/naver', state: 's2' }))

    expect(url.origin + url.pathname).toBe('https://nid.naver.com/oauth2.0/authorize')
    expect(url.searchParams.get('client_id')).toBe('naver-id')
    expect(url.searchParams.get('state')).toBe('s2')
  })

  it('redirect uri is the callback path on this origin', () => {
    expect(redirectUriFor('naver', 'http://localhost:5173')).toBe('http://localhost:5173/auth/callback/naver')
  })

  it('startLogin saves state and return path, then goes to the provider', () => {
    const navigate = vi.fn()

    startLogin('kakao', { config: { mock: false, clientIds: { kakao: 'kakao-key' } }, navigate, returnTo: '/?x=1' })

    const pending = readPendingLogin()
    expect(pending).toMatchObject({ provider: 'kakao', returnTo: '/?x=1' })
    const url = new URL(navigate.mock.calls[0][0] as string)
    expect(url.host).toBe('kauth.kakao.com')
    expect(url.searchParams.get('state')).toBe(pending?.state)
  })

  it('startLogin in mock mode goes straight to the callback', () => {
    const navigate = vi.fn()

    startLogin('naver', { config: { mock: true, clientIds: {} }, navigate, returnTo: '/' })

    const url = new URL(navigate.mock.calls[0][0] as string, 'http://localhost')
    expect(url.pathname).toBe('/auth/callback/naver')
    expect(url.searchParams.get('code')).toBe('mock')
    expect(url.searchParams.get('state')).toBe(readPendingLogin()?.state)
  })
})
