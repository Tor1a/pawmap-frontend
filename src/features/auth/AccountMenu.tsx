import { useSession } from '../../shared/api'
import { LoginStartContext } from '../../shared/lib/loginStart'
import { LoginStart } from '../../shared/ui/LoginStart'
import { loginStartOptions } from './loginOptions'
import { loginConfigFromEnv, type LoginConfig, type Provider } from './loginUrl'
import { useCurrentMember, useLogout } from './useAuthActions'

interface Props {
  onLogin: (provider: Provider) => void
  config?: LoginConfig
}

/** 헤더의 로그인 상태. 로그아웃 상태면 "로그인"(제공자 선택), 로그인 상태면 닉네임과 "로그아웃". */
export function AccountMenu({ onLogin, config = loginConfigFromEnv() }: Props) {
  const status = useSession((s) => s.status)
  const member = useCurrentMember()
  const logout = useLogout()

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

  // 다른 입구와 같은 "로그인 시작" 부품을 쓴다. 클래스는 account__ 그대로다(설계안 1.2절)
  return (
    <div className="account">
      <LoginStartContext.Provider value={loginStartOptions(onLogin, config)}>
        <LoginStart look="header" />
      </LoginStartContext.Provider>
    </div>
  )
}
