import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { resetMockAuth, resetMockReviews } from '../shared/api/mocks/handlers'
import { useSession } from '../shared/api/session'
import { installMatchMedia, resetMatchMedia } from './media'
import { server } from './server'

// jsdom에는 ResizeObserver가 없다. 크기 변화를 다루는 테스트는 직접 대체한다.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
}

// 기본은 데스크톱(어떤 미디어 조건도 맞지 않음). 모바일 테스트는 test/media.ts로 바꾼다.
installMatchMedia()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  resetMockAuth()
  resetMockReviews()
  resetMatchMedia()
  useSession.setState({ accessToken: null, status: 'unknown' })
  cleanup()
})
afterAll(() => server.close())
