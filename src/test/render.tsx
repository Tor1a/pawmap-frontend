import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { loginStartOptions } from '../features/auth/loginOptions'
import { LoginStartContext } from '../shared/lib/loginStart'

/** [로그인] 제공자 목록(고르면 아무것도 하지 않음). start 호출을 보는 테스트는 직접 공급자를 준다 */
export const NOOP_LOGIN_OPTIONS = loginStartOptions(() => {}, { mock: true, clientIds: {} })

/** 테스트마다 새 QueryClient(재시도 없음)로 감싸 렌더링한다. */
export function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <LoginStartContext.Provider value={NOOP_LOGIN_OPTIONS}>{ui}</LoginStartContext.Provider>
    </QueryClientProvider>,
  )
}
