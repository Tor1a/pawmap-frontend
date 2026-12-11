import { useState } from 'react'
import { useSession } from '../../shared/api'
import { canLogin, loginConfigFromEnv, PROVIDERS, type LoginConfig, type Provider } from './loginUrl'
import { useCurrentMember, useLogout } from './useAuthActions'

const PROVIDER_LABELS: Record<Provider, string> = { kakao: '카카오로 로그인', naver: '네이버로 로그인' }

interface Props {
  onLogin: (provider: Provider) => void
  config?: LoginConfig
}

/** 헤더의 로그인 상태. 로그아웃 상태면 "로그인"(제공자 선택), 로그인 상태면 닉네임과 "로그아웃". */
export function AccountMenu({ onLogin, config = loginConfigFromEnv() }: Props) {
  const status = useSession((s) => s.status)
  const member = useCurrentMember()
  const logout = useLogout()
  const [choosing, setChoosing] = useState(false)

  // 로그인 상태를 복구하는 동안에는 버튼을 바꿔 보이지 않도록 아무것도 그리지 않는다.
  if (status === 'unknown') return null

  if (status === 'signedIn') {
    return (
      <div className="account">
        {member && <span className="account__name">{member.nickname}</span>}
        <button type="button" className="account__button" onClick={() => logout.mutate()} disabled={logout.isPending}>
          로그아웃
        </button>
      </div>
    )
  }

  return (
    <div className="account">
      <button type="button" className="account__button" aria-expanded={choosing} onClick={() => setChoosing((v) => !v)}>
        로그인
      </button>
      {choosing && (
        <div className="account__providers">
          {PROVIDERS.map((provider) => {
            const enabled = canLogin(provider, config)
            return (
              <button
                key={provider}
                type="button"
                className={`account__provider account__provider--${provider}`}
                disabled={!enabled}
                title={enabled ? undefined : '로그인 설정(클라이언트 ID)이 없어요'}
                onClick={() => onLogin(provider)}
              >
                {PROVIDER_LABELS[provider]}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
