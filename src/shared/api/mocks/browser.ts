import { setupWorker } from 'msw/browser'
import {
  createAuthHandlers,
  createHandlers,
  createReportHandlers,
  createReviewHandlers,
  createSubmissionHandlers,
  expireMockSession,
  failMock,
  resetMockCommunity,
  resetMockFailures,
  resetMockReviews,
  resetMockSeededPlaces,
  seedMockDemo,
  seedMockPlaces,
  seedMockReporters,
  seedMockReviewsForPlace,
  type MockFailure,
  type SeedPlaceInput,
} from './handlers'

// 실제 장소처럼 보이는 가짜 데이터를 두지 않기 위해 개발 모드 목업은 빈 목록으로 응답한다.
// 화면을 데이터와 함께 보려면 VITE_USE_MOCK=false로 실제 백엔드에 붙인다.
export const worker = setupWorker(
  ...createHandlers([]),
  ...createAuthHandlers(),
  ...createReviewHandlers([]),
  ...createSubmissionHandlers([]),
  ...createReportHandlers(),
)

/** 개발 서버 콘솔에서 오류·숨김을 재현하는 도구. 이 파일은 개발 모드에서만 불러온다(main.tsx). */
const pawmapMock = {
  /** 다음 요청 times번(기본 1번)을 그 응답으로 바꾼다. 예: fail('POST /api/reports', 409) */
  fail: (spec: string, failure: MockFailure, times?: number) => failMock(spec, failure, times),
  /** 다음 인증 요청을 401로 주고 리프레시도 실패시킨다. */
  expireSession: () => expireMockSession(),
  /** 다른 회원 n명이 이미 신고한 상태로 만든다. 예: seedReporters('PLACE', id, 9) 뒤 한 번 신고하면 숨겨진다. */
  seedReporters: (type: 'PLACE' | 'REVIEW', id: number, n: number) => seedMockReporters({ type, id }, n),
  /** 이름에 "목업"이 들어간 제보 장소·리뷰를 넣는다. center를 생략하면 서울시청 근처다. */
  seedDemo: (center = { lat: 37.5665, lng: 126.978 }) => seedMockDemo(center),
  /** 목업 제보 장소 하나에 다른 회원들의 리뷰 n개를 최신으로 넣고 id를 넣은 순서대로 돌려준다(QA M3). 예: seedReviews(900001, 11) */
  seedReviews: (placeId: number, n: number): number[] => seedMockReviewsForPlace(placeId, n),
  /**
   * 장소 목업을 넣고 id를 돌려준다(지도 핀 묶기 확인용). 좌표만 주면 나머지는 기본값이다.
   * 예: seedPlaces([{ lat: 37.5665, lng: 126.978 }, { lat: 37.5666, lng: 126.9781, name: '목업 카페' }])
   */
  seedPlaces: (places: SeedPlaceInput[]): number[] => seedMockPlaces(places),
  /** 유도한 오류, 제보·신고 상태, 목업 리뷰, 넣은 장소 목업을 모두 비운다. 로그인 상태는 그대로 둔다. */
  reset: () => {
    resetMockFailures()
    resetMockCommunity()
    resetMockReviews()
    resetMockSeededPlaces()
  },
}

declare global {
  interface Window {
    pawmapMock: typeof pawmapMock
  }
}

window.pawmapMock = pawmapMock
