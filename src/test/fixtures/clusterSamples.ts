import type { SeedPlaceInput } from '../../shared/api/mocks/handlers'

// 지도 핀 묶기 B층(실화면·앱 수준) 확인용 표본. 좌표만 다르고 나머지는 seedPlaces 기본값이다.
// 개발 서버 콘솔에서는 pawmapMock.seedPlaces(SAMPLE)처럼 넣을 수 있다(이 파일은 테스트·확인용이며 앱 번들에 들어가지 않는다).
// 거리는 지도 레벨 4~5 기준이다. 레벨 4에서 1px은 2m 안팎이라 60px은 120m 정도다.

/** 기본 중심(서울시청). */
export const SAMPLE_CENTER = { lat: 37.5665, lng: 126.978 }

/** 0.0003도(약 30m, 레벨 4에서 15px 안팎)만 떨어진 가까운 2곳: 묶음 1개(2곳) */
export const NEAR_PAIR: SeedPlaceInput[] = [
  { lat: SAMPLE_CENTER.lat, lng: SAMPLE_CENTER.lng, name: '목업 가까운 A' },
  { lat: SAMPLE_CENTER.lat + 0.0003, lng: SAMPLE_CENTER.lng, name: '목업 가까운 B' },
]

/** 0.02도(약 2km, 레벨 5에서도 500px)만 떨어진 먼 2곳: 낱개 2개 */
export const FAR_PAIR: SeedPlaceInput[] = [
  { lat: SAMPLE_CENTER.lat + 0.02, lng: SAMPLE_CENTER.lng + 0.02, name: '목업 먼 A' },
  { lat: SAMPLE_CENTER.lat - 0.02, lng: SAMPLE_CENTER.lng - 0.02, name: '목업 먼 B' },
]

/** 같은 좌표 4곳: 레벨 4 이상에서는 묶음 1개(4곳), 레벨 3 이하에서는 같은 자리에 겹친 낱개 핀 4개 */
export const SAME_SPOT_FOUR: SeedPlaceInput[] = [1, 2, 3, 4].map((n) => ({
  lat: SAMPLE_CENTER.lat - 0.01,
  lng: SAMPLE_CENTER.lng + 0.01,
  name: `목업 같은 자리 ${n}`,
}))

/**
 * 필터가 섞인 20곳: 같은 자리 근처(0.0002도 간격)에 업종 4가지 × 강아지·고양이를 번갈아 넣었다.
 * 짝수 번째는 고양이 가능, 홀수 번째는 강아지만 가능하다. 카페는 5곳, 고양이 가능은 10곳이다.
 */
export const MIXED_TWENTY: SeedPlaceInput[] = Array.from({ length: 20 }, (_, i) => ({
  lat: SAMPLE_CENTER.lat + 0.015,
  lng: SAMPLE_CENTER.lng - 0.015 + i * 0.0002,
  name: `목업 섞임 ${String(i + 1).padStart(2, '0')}`,
  category: (['CAFE', 'RESTAURANT', 'PARK', 'ACCOMMODATION'] as const)[i % 4],
  allowedPets: i % 2 === 0 ? ['DOG', 'CAT'] : ['DOG'],
}))

/** 위 표본 전체(2 + 2 + 4 + 20 = 28곳). 모두 이름에 "목업"이 들어 있다 */
export const SAMPLE: SeedPlaceInput[] = [...NEAR_PAIR, ...FAR_PAIR, ...SAME_SPOT_FOUR, ...MIXED_TWENTY]
