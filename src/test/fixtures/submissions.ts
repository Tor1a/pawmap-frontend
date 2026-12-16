import type { PetPolicy, Place } from '../../shared/api'
import { EMPTY_REVIEW_SUMMARY } from './places'

/**
 * 제보 장소 테스트 데이터. TEST_PLACES에는 넣지 않는다(기존 테스트가 반경 안 개수를 단언한다).
 * 테스트마다 seedMockSubmittedPlace(place, submittedBy)로 시드한다. userSubmitted는 시드 때 true가 된다.
 * 앱(개발 모드 포함)에서는 쓰지 않는다. 이름·주소·문장은 모두 테스트용 값이다.
 */

/** 제보 장소들이 모여 있는 기준점. 서울시청 근처이지만 TEST_PLACES와는 겹치지 않는 곳이다. */
export const SUBMISSION_CENTER = { lat: 37.57, lng: 126.982 } as const

// 제보 근거의 scope는 제보 리뷰의 visitedArea로 정해진다(INDOOR는 ALL_AREAS, 그 밖은 PARTIAL). 기본은 실내까지 간 제보다.
// 제보에는 크기·요금 정보가 없어 장소 값이 UNKNOWN이고, 어느 근거도 값을 정하지 않는다(decides* false).
const userPolicy: PetPolicy = {
  source: 'USER',
  sourceName: '사용자 제보',
  scope: 'ALL_AREAS',
  allowedPets: ['DOG'],
  verifiedOn: '2026-12-01',
  decidesSize: false,
  decidesExtraFee: false,
}

const base: Omit<Place, 'id' | 'name' | 'lat' | 'lng'> = {
  category: 'CAFE',
  allowedPets: ['DOG'],
  petDedicated: false,
  petPolicies: [userPolicy],
  reviewSummary: EMPTY_REVIEW_SUMMARY,
  userSubmitted: true,
  sizeAllowance: 'UNKNOWN',
  extraFeeStatus: 'UNKNOWN',
}

export const TEST_SUBMITTED_PLACES: Place[] = [
  // 기준점에서 약 33m
  { ...base, id: 9001, name: '테스트 제보 카페', lat: 37.5703, lng: 126.982 },
  // 약 67m
  { ...base, id: 9002, name: '테스트 제보 공원', category: 'PARK', petPolicies: [{ ...userPolicy, scope: 'PARTIAL' }], lat: 37.5706, lng: 126.982 },
  // 약 222m: 100m 밖
  { ...base, id: 9003, name: '테스트 제보 먼 곳', lat: 37.572, lng: 126.982 },
]

/** 위 장소를 다른 회원이 제보했다고 볼 때의 회원 ID. */
export const OTHER_MEMBER_ID = 1001
