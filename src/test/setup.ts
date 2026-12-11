import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { resetMockAuth, resetMockReviews } from '../shared/api/mocks/handlers'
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
  useSession.setState({ accessToken: null, status: 'unknown' })
  cleanup()
})
afterAll(() => server.close())
