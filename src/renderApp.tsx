import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Root } from './Root'
import { createQueryClient } from './shared/api/queryClient'
import { MockStartError } from './shared/ui/MockStartError'

/** 준비 작업(목업 시작)이 끝나면 앱을, 실패하면 빈 화면 대신 원인과 해결 방법을 렌더링한다. */
export async function renderApp(container: HTMLElement, prepare: () => Promise<void>) {
  const root = createRoot(container)
  try {
    await prepare()
  } catch (error) {
    console.error('목업(MSW)을 시작하지 못했습니다.', error)
    root.render(<MockStartError error={error} />)
    return root
  }
  root.render(
    <StrictMode>
      <QueryClientProvider client={createQueryClient()}>
        <Root />
      </QueryClientProvider>
    </StrictMode>,
  )
  return root
}
