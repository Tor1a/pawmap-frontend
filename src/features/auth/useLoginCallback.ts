import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { ApiError, postApiAuthProviderLogin, useSession } from '../../shared/api'
import { clearPendingLogin, PROVIDERS, readPendingLogin, redirectUriFor, type Provider } from './loginUrl'

// 제공자 인가 페이지에서 돌아온 콜백(/auth/callback/{provider}?code&state)을 처리한다.

const CALLBACK_PATH = /^\/auth\/callback\/([a-z]+)\/?$/

export function parseCallbackPath(pathname: string): Provider | null {
  const provider = CALLBACK_PATH.exec(pathname)?.[1]
  return PROVIDERS.find((p) => p === provider) ?? null
}

export type LoginCallbackState = { status: 'pending' } | { status: 'error'; message: string }

const MESSAGES = {
  cancelled: '로그인을 취소했어요.',
  invalid: '로그인 요청을 확인할 수 없어요. 다시 시도해 주세요.',
  unavailable: '로그인 서비스를 잠시 쓸 수 없어요. 잠시 후 다시 시도해 주세요.',
  suspended: '이용이 정지된 계정이에요.',
  failed: '로그인하지 못했어요. 다시 시도해 주세요.',
}

type Checked = { ok: true; code: string; state: string; returnTo: string } | { ok: false; message: string }

/** 제공자가 돌려준 값과 로그인을 시작할 때 저장한 state·제공자가 맞는지 본다(로그인 위조 방지). */
function check(provider: Provider, search: string): Checked {
  const params = new URLSearchParams(search)
  if (params.has('error')) return { ok: false, message: MESSAGES.cancelled }
  const code = params.get('code')
  const state = params.get('state')
  const pending = readPendingLogin()
  if (!code || !state || !pending || pending.state !== state || pending.provider !== provider) {
    return { ok: false, message: MESSAGES.invalid }
  }
  return { ok: true, code, state, returnTo: pending.returnTo }
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError && error.status === 503) return MESSAGES.unavailable
  if (error instanceof ApiError && error.status === 403) return MESSAGES.suspended
  return MESSAGES.failed
}

/**
 * 인가 코드를 백엔드 로그인으로 바꾼다. 인가 코드는 한 번만 쓸 수 있으므로 코드별 쿼리 하나로 묶어
 * StrictMode에서 두 번 렌더링돼도 요청은 한 번만 보낸다.
 * 성공하면 로그인 상태로 바꾸고 주소를 로그인 전 위치로 돌린 뒤 onDone을 부른다.
 */
export function useLoginCallback(provider: Provider, search: string, onDone: () => void): LoginCallbackState {
  const checked = check(provider, search)
  const login = useQuery({
    queryKey: ['auth', 'login', provider, checked.ok ? checked.code : null],
    queryFn: async () => {
      if (!checked.ok) throw new Error('unreachable')
      const res = await postApiAuthProviderLogin(provider, {
        code: checked.code,
        redirectUri: redirectUriFor(provider),
        state: checked.state,
      })
      return res.data
    },
    enabled: checked.ok,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const returnTo = checked.ok ? checked.returnTo : '/'
  const data = login.data
  useEffect(() => {
    if (!data || !('accessToken' in data)) return
    useSession.getState().signIn(data.accessToken)
    clearPendingLogin()
    window.history.replaceState(null, '', returnTo)
    onDone()
  }, [data, returnTo, onDone])

  useEffect(() => {
    if (!checked.ok || login.isError) clearPendingLogin()
  }, [checked.ok, login.isError])

  if (!checked.ok) return { status: 'error', message: checked.message }
  if (login.isError) return { status: 'error', message: messageFor(login.error) }
  return { status: 'pending' }
}
