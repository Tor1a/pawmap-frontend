import { useCallback, useState } from 'react'
import App from './App'
import { AuthCallback } from './features/auth/AuthCallback'
import { parseCallbackPath } from './features/auth/useLoginCallback'

/** 라우터 없이 주소로 화면을 고른다: 소셜 로그인 콜백이면 콜백 화면, 아니면 지도. */
export function Root() {
  const [provider, setProvider] = useState(() => parseCallbackPath(window.location.pathname))
  const showMap = useCallback(() => setProvider(null), [])
  if (provider) return <AuthCallback provider={provider} search={window.location.search} onDone={showMap} />
  return <App />
}
