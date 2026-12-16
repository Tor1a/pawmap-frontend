import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { startLogin } from './features/auth/loginUrl'
import { clearLoginDraft } from './shared/lib/loginDraft'
import { useLoginDraft } from './useLoginDraft'

// useLoginDraft 단위: 로그인 시작(onLogin)의 바깥 방어(결재 C3, #1R 지적 3).
// 통합 테스트(I-sub C3 행)는 안쪽 catch가 예외를 먹는 경우만 본다. 여기서는 안쪽 catch의 지우기까지 예외를 내게 한다.

vi.mock('./features/auth/loginUrl', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./features/auth/loginUrl')>()),
  startLogin: vi.fn(),
}))
vi.mock('./shared/lib/loginDraft', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./shared/lib/loginDraft')>()),
  clearLoginDraft: vi.fn(() => {
    throw new Error('지우기 실패(테스트)')
  }),
}))

function renderLoginDraft(readSubmission: () => never) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return renderHook(
    () =>
      useLoginDraft({
        readSubmission,
        restoreSubmission: () => {},
        readReport: () => null,
        restoreReport: () => {},
        isBusy: () => false,
      }),
    { wrapper },
  )
}

describe('useLoginDraft onLogin', () => {
  it('스냅숏 만들기와 안쪽 지우기가 모두 예외를 내도 startLogin을 부른다 (결재 C3 try/finally)', () => {
    const { result } = renderLoginDraft(() => {
      throw new Error('스냅숏 실패(테스트)')
    })
    // 바깥 finally가 로그인을 시작한 뒤 지우기 예외는 밖으로 나간다. 여기서는 로그인이 시작됐는지만 본다.
    expect(() => result.current.onLogin('kakao')).toThrow('지우기 실패(테스트)')
    expect(vi.mocked(clearLoginDraft)).toHaveBeenCalled()
    expect(vi.mocked(startLogin)).toHaveBeenCalledWith('kakao')
  })
})
