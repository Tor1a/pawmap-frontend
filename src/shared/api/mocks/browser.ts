import { setupWorker } from 'msw/browser'
import { createAuthHandlers, createHandlers, createReviewHandlers } from './handlers'

// 실제 장소처럼 보이는 가짜 데이터를 두지 않기 위해 개발 모드 목업은 빈 목록으로 응답한다.
// 화면을 데이터와 함께 보려면 VITE_USE_MOCK=false로 실제 백엔드에 붙인다.
export const worker = setupWorker(...createHandlers([]), ...createAuthHandlers(), ...createReviewHandlers([]))
