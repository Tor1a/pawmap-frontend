import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'

const queryClient = new QueryClient()

/**
 * 개발 서버에서는 기본으로 MSW 목업을 켠다.
 * 실제 백엔드를 쓰려면 .env.local에 VITE_USE_MOCK=false (필요하면 VITE_API_BASE_URL)를 설정한다.
 * 프로덕션 빌드에는 목업 코드가 포함되지 않는다.
 */
async function enableMocking() {
  if (!import.meta.env.DEV || import.meta.env.VITE_USE_MOCK === 'false') return
  const { worker } = await import('./shared/api/mocks/browser')
  await worker.start({ onUnhandledFrame: 'bypass' })
}

enableMocking().then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  )
})
