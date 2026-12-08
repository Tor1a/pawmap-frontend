import type { LocationCandidate } from '../../shared/api'

// 테스트 전용 지명 후보. 앱(개발 모드 포함)에서는 쓰지 않는다. 명동 검색 결과를 흉내 낸다.
// REGION은 주소가 없고, PLACE는 도로명 주소를 가진다.
export const LOCATION_CANDIDATES: LocationCandidate[] = [
  { kind: 'REGION', name: '서울 중구 명동', lat: 37.5636, lng: 126.9826 },
  { kind: 'PLACE', name: '명동역 4호선', address: '서울 중구 퇴계로 지하 126', lat: 37.5609, lng: 126.9863 },
  { kind: 'PLACE', name: '명동성당', address: '서울 중구 명동길 74', lat: 37.5633, lng: 126.9873 },
]
