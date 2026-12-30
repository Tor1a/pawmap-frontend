import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { resetMockAuth, resetMockCommunity, resetMockFailures, resetMockReviews, resetMockSeededPlaces } from '../shared/api/mocks/handlers'
import { useSession } from '../shared/api/session'
import { hasDetailMark } from '../useDetailHistory'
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

// 가짜 타이머가 남아 있어도 기다림이 멈추지 않게 진짜 setImmediate를 잡아 둔다.
const realSetImmediate = globalThis.setImmediate
const nextTurn = () => new Promise<void>((resolve) => realSetImmediate(() => resolve()))

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(async () => {
  server.resetHandlers()
  resetMockAuth()
  resetMockReviews()
  resetMockCommunity()
  resetMockFailures()
  resetMockSeededPlaces()
  resetMatchMedia()
  useSession.setState({ accessToken: null, status: 'unknown' })
  cleanup()
  // 로그인 왕복 초안(pawmap.loginDraft)과 로그인 진행 정보가 다음 테스트로 새지 않게 한다. 언마운트 뒤에 지운다.
  sessionStorage.clear()
  // 상세 뒤로(useDetailHistory)가 남긴 기록 이동이 다음 테스트에서 popstate로 오지 않게 한다. jsdom은 이동을 작업 안의
  // 작업으로 두 번 미루므로 두 번 기다린다. 대기 중인 이동은 늘 표식 칸에서 시작하고 끝날 때까지 state가 그대로라 표식이 있을 때만 기다린다.
  // 무조건 기다리면 테스트 사이 시점이 바뀌어 session.test.ts(동시 401 갱신 1회)가 깨진다(dev-lead 결재 7절).
  if (hasDetailMark(window.history.state)) {
    await nextTurn()
    await nextTurn()
  }
  // state는 표식과 상관없이 비운다(표식 칸이 다음 테스트의 마운트에 남지 않게).
  window.history.replaceState(null, '', '/')
})
afterAll(() => server.close())
