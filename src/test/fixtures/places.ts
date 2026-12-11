import type { PetPolicy, Place, ReviewSummary } from '../../shared/api'

/** 리뷰가 없는 장소의 리뷰 요약 (명세상 0인 항목도 키를 포함한다). */
export const EMPTY_REVIEW_SUMMARY: ReviewSummary = {
  reviewCount: 0,
  pets: { DOG: 0, CAT: 0 },
  sizes: { SMALL: 0, MEDIUM: 0, LARGE: 0 },
  visitedAreas: { INDOOR: 0, OUTDOOR_ONLY: 0, PARTIAL: 0 },
  revisitCount: 0,
}

/** 리뷰·제보 기능 전의 장소 테스트가 쓰는 기본값: 리뷰 없음, 공공데이터 장소. */
export const PLACE_DEFAULTS = { reviewSummary: EMPTY_REVIEW_SUMMARY, userSubmitted: false } as const

// 테스트 전용 가상 장소. 앱(개발 모드 포함)에서는 쓰지 않는다.
// 서울시청(37.5665, 126.9780) 주변 좌표이며 일부는 기본 반경(3km) 밖에 있다. 이름·주소·출처·문장은 모두 테스트용 값이다.
const kto = (policy: Omit<PetPolicy, 'source' | 'sourceName'>): PetPolicy => ({
  source: 'KTO',
  sourceName: '테스트 출처 KTO',
  ...policy,
})
const kcisa = (policy: Omit<PetPolicy, 'source' | 'sourceName'>): PetPolicy => ({
  source: 'KCISA',
  sourceName: '테스트 출처 KCISA',
  ...policy,
})

// allowedPets는 명세대로 petPolicies의 allowedPets 합집합이고, petPolicies는 verifiedOn 최신순이다.
export const TEST_PLACES: Place[] = [
  {
    id: 1, name: '테스트 장소 01', category: 'CAFE', address: '테스트 주소', lat: 37.5671, lng: 126.9794,
    allowedPets: ['DOG', 'CAT'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [
      kto({ scope: 'PARTIAL', allowedPets: ['DOG', 'CAT'], sizeLimit: '테스트 10kg 이하 소형견', conditions: '테스트 실내에서는 이동장을 이용해 주세요.', extraFee: '테스트 없음', verifiedOn: '2026-10-01' }),
      kcisa({ scope: 'ALL_AREAS', allowedPets: ['DOG'], verifiedOn: '2025-06-15' }),
    ],
  },
  {
    id: 2, name: '테스트 장소 02', category: 'PARK', address: '테스트 주소', lat: 37.5658, lng: 126.9751,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG'], conditions: '테스트 목줄을 착용하고 배변 봉투를 지참해 주세요.', verifiedOn: '2026-08-20' })],
  },
  {
    id: 3, name: '테스트 장소 03', category: 'RESTAURANT', address: '테스트 주소', lat: 37.5662, lng: 126.9858,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'PARTIAL', allowedPets: ['DOG'], conditions: '테스트 테라스 좌석만 동반 가능합니다.', verifiedOn: '2026-05-11' })],
  },
  {
    id: 4, name: '테스트 장소 04', category: 'CAFE', address: '테스트 주소', lat: 37.5802, lng: 126.9817,
    allowedPets: ['CAT'], petDedicated: true, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['CAT'], extraFee: '테스트 1마리당 음료 1잔 주문', verifiedOn: '2026-09-03' })],
  },
  {
    id: 5, name: '테스트 장소 05', category: 'PARK', address: '테스트 주소', lat: 37.5567, lng: 126.9707,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2025-11-30' })],
  },
  {
    id: 6, name: '테스트 장소 06', category: 'ACCOMMODATION', address: '테스트 주소', lat: 37.5531, lng: 126.9845,
    allowedPets: ['DOG', 'CAT'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [
      kto({ scope: 'PARTIAL', allowedPets: ['DOG', 'CAT'], sizeLimit: '테스트 15kg 이하', conditions: '테스트 객실 내 침구 위에는 올라가지 않게 해 주세요.', extraFee: '테스트 1박 1마리 2만원', verifiedOn: '2026-07-22' }),
    ],
  },
  {
    id: 7, name: '테스트 장소 07', category: 'RESTAURANT', address: '테스트 주소', lat: 37.5725, lng: 126.9768,
    allowedPets: ['DOG', 'CAT'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'PARTIAL', allowedPets: ['DOG', 'CAT'], conditions: '테스트 이동장 또는 유모차 이용 시 실내 동반 가능', verifiedOn: '2026-04-02' })],
  },
  {
    id: 8, name: '테스트 장소 08', category: 'CULTURE', address: '테스트 주소', lat: 37.5695, lng: 126.9910,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kcisa({ scope: 'PARTIAL', allowedPets: ['DOG'], conditions: '테스트 야외 조각 정원만 동반 가능합니다.', verifiedOn: '2026-10-28' })],
  },
  {
    id: 9, name: '테스트 장소 09', category: 'ACCOMMODATION', address: '테스트 주소', lat: 37.5797, lng: 126.9705,
    allowedPets: ['CAT'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['CAT'], verifiedOn: '2026-01-19' })],
  },
  {
    id: 10, name: '테스트 장소 10', category: 'TOURIST_SPOT', address: '테스트 주소', lat: 37.5235, lng: 126.9800,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [
      kto({ scope: 'PARTIAL', allowedPets: ['DOG'], sizeLimit: '테스트 중형견 이하', verifiedOn: '2026-06-05' }),
      kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2024-12-10' }),
    ],
  },
  {
    id: 11, name: '테스트 장소 11', category: 'CAFE', address: '테스트 주소', lat: 37.5446, lng: 127.0557,
    allowedPets: ['DOG'], petDedicated: true, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG'], extraFee: '테스트 입장료 1인 8천원', verifiedOn: '2026-03-14' })],
  },
  {
    id: 12, name: '테스트 장소 12', category: 'RESTAURANT', address: '테스트 주소', lat: 37.5627, lng: 126.9254,
    allowedPets: ['DOG', 'CAT'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG', 'CAT'], verifiedOn: '2025-09-09' })],
  },
]
