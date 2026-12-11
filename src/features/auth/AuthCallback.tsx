import type { Provider } from './loginUrl'
import { useLoginCallback } from './useLoginCallback'

interface Props {
  provider: Provider
  /** 콜백 주소의 쿼리 문자열(?code=...&state=...) */
  search: string
  /** 로그인에 성공해 지도로 돌아갈 때 */
  onDone: () => void
}

/** 소셜 로그인 콜백 화면. 로그인 중 안내 또는 실패 이유와 돌아가기 링크를 보여 준다. */
export function AuthCallback({ provider, search, onDone }: Props) {
  const state = useLoginCallback(provider, search, onDone)
  return (
    <main className="auth-callback">
      {state.status === 'pending' ? (
        <p className="auth-callback__message" role="status">
          로그인하는 중이에요…
        </p>
      ) : (
        <>
          <p className="auth-callback__message" role="alert">
            {state.message}
          </p>
          <a className="auth-callback__back" href="/">
            지도로 돌아가기
          </a>
        </>
      )}
    </main>
  )
}
