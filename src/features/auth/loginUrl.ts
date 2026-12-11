// 소셜 로그인 시작: 제공자 인가 페이지 주소를 만들고, 돌아왔을 때 확인할 state와 돌아갈 곳을 sessionStorage에 둔다.

export type Provider = 'kakao' | 'naver'

export const PROVIDERS: readonly Provider[] = ['kakao', 'naver']

const AUTHORIZE_URLS: Record<Provider, string> = {
  kakao: 'https://kauth.kakao.com/oauth/authorize',
  naver: 'https://nid.naver.com/oauth2.0/authorize',
}

const PENDING_LOGIN_KEY = 'pawmap.pendingLogin'

/**
 * @param mock MSW 목업 모드. 제공자 대신 바로 콜백으로 간다
 * @param clientIds 제공자 클라이언트 ID(공개 값). 없으면 그 제공자로 로그인할 수 없다
 */
export interface LoginConfig {
  mock: boolean
  clientIds: Partial<Record<Provider, string>>
}

export interface PendingLogin {
  provider: Provider
  state: string
  returnTo: string
}

/** 환경변수에서 읽은 설정. */
export function loginConfigFromEnv(): LoginConfig {
  return {
    mock: import.meta.env.DEV && import.meta.env.VITE_USE_MOCK !== 'false',
    clientIds: {
      kakao: import.meta.env.VITE_KAKAO_LOGIN_CLIENT_ID || undefined,
      naver: import.meta.env.VITE_NAVER_CLIENT_ID || undefined,
    },
  }
}

export function canLogin(provider: Provider, config: LoginConfig): boolean {
  return config.mock || Boolean(config.clientIds[provider])
}

/** 백엔드 허용 목록(pawmap.auth.allowed-redirect-uris)과 같은 콜백 주소. */
export function redirectUriFor(provider: Provider, origin: string = window.location.origin): string {
  return `${origin}/auth/callback/${provider}`
}

export function buildAuthorizeUrl(provider: Provider, params: { clientId: string; redirectUri: string; state: string }): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    state: params.state,
  })
  return `${AUTHORIZE_URLS[provider]}?${query}`
}

export function readPendingLogin(): PendingLogin | null {
  const raw = sessionStorage.getItem(PENDING_LOGIN_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as PendingLogin
  } catch {
    return null
  }
}

export function clearPendingLogin() {
  sessionStorage.removeItem(PENDING_LOGIN_KEY)
}

/**
 * 로그인을 시작한다. state(로그인 위조 방지)와 돌아갈 곳을 저장하고 제공자 인가 페이지로 이동한다.
 * 목업 모드에서는 제공자 대신 바로 콜백 주소로 간다.
 */
export function startLogin(
  provider: Provider,
  {
    config = loginConfigFromEnv(),
    navigate = (url: string) => window.location.assign(url),
    returnTo = window.location.pathname + window.location.search,
  }: { config?: LoginConfig; navigate?: (url: string) => void; returnTo?: string } = {},
) {
  const state = crypto.randomUUID()
  const pending: PendingLogin = { provider, state, returnTo }
  sessionStorage.setItem(PENDING_LOGIN_KEY, JSON.stringify(pending))
  if (config.mock) {
    navigate(`/auth/callback/${provider}?${new URLSearchParams({ code: 'mock', state })}`)
    return
  }
  const clientId = config.clientIds[provider]
  if (!clientId) throw new Error(`${provider} 로그인 클라이언트 ID가 설정되지 않았습니다.`)
  navigate(buildAuthorizeUrl(provider, { clientId, redirectUri: redirectUriFor(provider), state }))
}
