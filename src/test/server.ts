import { setupServer } from 'msw/node'
import {
  createAuthHandlers,
  createHandlers,
  createReportHandlers,
  createReviewHandlers,
  createSubmissionHandlers,
} from '../shared/api/mocks/handlers'
import { LOCATION_CANDIDATES } from './fixtures/locations'
import { TEST_PLACES } from './fixtures/places'

/** 테스트(Node) 환경용 MSW 서버. 테스트 전용 가상 장소로 응답한다. */
export const server = setupServer(
  ...createHandlers(TEST_PLACES, LOCATION_CANDIDATES),
  ...createAuthHandlers(),
  ...createReviewHandlers(TEST_PLACES),
  ...createSubmissionHandlers(TEST_PLACES),
  ...createReportHandlers(),
)
