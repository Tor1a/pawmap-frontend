import { createContext, useContext } from 'react'

// "로그인 시작" 부품(shared/ui/LoginStart)이 펼치는 제공자 목록. 제공자 이름과 시작 방법은 부르는 쪽(features/auth)이 채운다.
// start는 앱에서 하나뿐인 로그인 시작 경로(초안 저장 → 로그인 시작)를 감싼 닫힘이다(설계안 1.2절).

export type LoginStartOption = {
  key: string
  label: string
  /** 있으면 버튼을 누를 수 없고 title로 이유를 보인다 */
  disabledReason?: string
  start: () => void
}

export const LoginStartContext = createContext<readonly LoginStartOption[] | null>(null)

/** 제공자 목록. 공급자가 없으면 입구가 빠진 것이므로 조용히 숨기지 않고 오류를 던진다 */
export function useLoginStartOptions(): readonly LoginStartOption[] {
  const options = useContext(LoginStartContext)
  if (options === null) throw new Error('LoginStartContext 공급자가 없습니다')
  return options
}
