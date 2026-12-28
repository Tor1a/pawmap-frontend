import type { LoginStartOption } from '../../shared/lib/loginStart'
import { canLogin, loginConfigFromEnv, PROVIDERS, type LoginConfig, type Provider } from './loginUrl'

const PROVIDER_LABELS: Record<Provider, string> = { kakao: '카카오로 로그인', naver: '네이버로 로그인' }
const NO_CLIENT_ID = '로그인 설정(클라이언트 ID)이 없어요'

/** [로그인]이 펼칠 제공자 목록. 고르면 onLogin(provider)을 부른다(설계안 1.2절). */
export function loginStartOptions(onLogin: (provider: Provider) => void, config: LoginConfig = loginConfigFromEnv()): LoginStartOption[] {
  return PROVIDERS.map((provider) => ({
    key: provider,
    label: PROVIDER_LABELS[provider],
    disabledReason: canLogin(provider, config) ? undefined : NO_CLIENT_ID,
    start: () => onLogin(provider),
  }))
}
