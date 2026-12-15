import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { resetMockAuth, resetMockCommunity, resetMockFailures, resetMockReviews } from '../shared/api/mocks/handlers'
import { useSession } from '../shared/api/session'
import { server } from './server'

// jsdom에는 ResizeObserver가 없다. 크기 변화를 다루는 테스트는 직접 대체한다.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  resetMockAuth()
  resetMockReviews()
  resetMockCommunity()
  resetMockFailures()
  useSession.setState({ accessToken: null, status: 'unknown' })
  cleanup()
  // 로그인 왕복 초안(pawmap.loginDraft)과 로그인 진행 정보가 다음 테스트로 새지 않게 한다. 언마운트 뒤에 지운다.
  sessionStorage.clear()
})
afterAll(() => server.close())
