import type { PetPolicy, Place, ReviewSummary } from '../../shared/api'

/** 리뷰가 없는 장소의 리뷰 요약 (명세상 0인 항목도 키를 포함한다). */
export const EMPTY_REVIEW_SUMMARY: ReviewSummary = {
  reviewCount: 0,
  pets: { DOG: 0, CAT: 0 },
  sizes: { SMALL: 0, MEDIUM: 0, LARGE: 0 },
  visitedAreas: { INDOOR: 0, OUTDOOR_ONLY: 0, PARTIAL: 0 },
  revisitCount: 0,
}

/**
 * 리뷰·제보 기능 전의 장소 테스트가 쓰는 기본값: 리뷰 없음, 공공데이터 장소, 크기·요금 확인 안 됨.
 * 크기·요금 값이 있는 장소는 펼친 뒤에 값을 덮어쓴다.
 */
export const PLACE_DEFAULTS = {
  reviewSummary: EMPTY_REVIEW_SUMMARY,
  userSubmitted: false,
  sizeAllowance: 'UNKNOWN',
  extraFeeStatus: 'UNKNOWN',
} as const

// 테스트 전용 가상 장소. 앱(개발 모드 포함)에서는 쓰지 않는다.
// 서울시청(37.5665, 126.9780) 주변 좌표이며 일부는 기본 반경(3km) 밖에 있다. 이름·주소·출처·문장은 모두 테스트용 값이다.
// decidesSize·decidesExtraFee는 적지 않으면 false다(장소 값을 정하지 않은 근거).
type PolicyInput = Omit<PetPolicy, 'source' | 'sourceName' | 'decidesSize' | 'decidesExtraFee'> &
  Partial<Pick<PetPolicy, 'decidesSize' | 'decidesExtraFee'>>
const policyOf =
  (source: PetPolicy['source'], sourceName: string) =>
  (policy: PolicyInput): PetPolicy => ({ source, sourceName, decidesSize: false, decidesExtraFee: false, ...policy })
export const kto = policyOf('KTO', '테스트 출처 KTO')
export const kcisa = policyOf('KCISA', '테스트 출처 KCISA')
export const mfds = policyOf('MFDS', '테스트 출처 MFDS')

// allowedPets는 명세대로 petPolicies의 allowedPets 합집합이고, petPolicies는 verifiedOn 최신순이다.
export const TEST_PLACES: Place[] = [
  {
    id: 1, name: '테스트 장소 01', category: 'CAFE', address: '테스트 주소', lat: 37.5671, lng: 126.9794,
    allowedPets: ['DOG', 'CAT'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'UP_TO_SMALL', extraFeeStatus: 'NONE',
    petPolicies: [
      kto({ scope: 'PARTIAL', allowedPets: ['DOG', 'CAT'], sizeLimit: '테스트 10kg 이하 소형견', conditions: '테스트 실내에서는 이동장을 이용해 주세요.', extraFee: '테스트 없음', verifiedOn: '2026-10-01', decidesSize: true, decidesExtraFee: true }),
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
    petPolicies: [
      kto({ scope: 'PARTIAL', allowedPets: ['DOG'], conditions: '테스트 테라스 좌석만 동반 가능합니다.', verifiedOn: '2026-05-11' }),
      mfds({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-03-02' }),
    ],
  },
  {
    id: 4, name: '테스트 장소 04', category: 'CAFE', address: '테스트 주소', lat: 37.5802, lng: 126.9817,
    allowedPets: ['CAT'], petDedicated: true, ...PLACE_DEFAULTS, extraFeeStatus: 'CHARGED',
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['CAT'], extraFee: '테스트 1마리당 음료 1잔 주문', verifiedOn: '2026-09-03', decidesExtraFee: true })],
  },
  {
    id: 5, name: '테스트 장소 05', category: 'PARK', address: '테스트 주소', lat: 37.5567, lng: 126.9707,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2025-11-30' })],
  },
  {
    id: 6, name: '테스트 장소 06', category: 'ACCOMMODATION', address: '테스트 주소', lat: 37.5531, lng: 126.9845,
    allowedPets: ['DOG', 'CAT'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'UP_TO_MEDIUM', extraFeeStatus: 'CHARGED',
    petPolicies: [
      kto({ scope: 'PARTIAL', allowedPets: ['DOG', 'CAT'], sizeLimit: '테스트 15kg 이하', conditions: '테스트 객실 내 침구 위에는 올라가지 않게 해 주세요.', extraFee: '테스트 1박 1마리 2만원', verifiedOn: '2026-07-22', decidesSize: true, decidesExtraFee: true }),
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
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'UP_TO_MEDIUM',
    petPolicies: [
      kto({ scope: 'PARTIAL', allowedPets: ['DOG'], sizeLimit: '테스트 중형견 이하', verifiedOn: '2026-06-05', decidesSize: true }),
      kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2024-12-10' }),
    ],
  },
  {
    id: 11, name: '테스트 장소 11', category: 'CAFE', address: '테스트 주소', lat: 37.5446, lng: 127.0557,
    allowedPets: ['DOG'], petDedicated: true, ...PLACE_DEFAULTS, extraFeeStatus: 'CHARGED',
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG'], extraFee: '테스트 입장료 1인 8천원', verifiedOn: '2026-03-14', decidesExtraFee: true })],
  },
  {
    id: 12, name: '테스트 장소 12', category: 'RESTAURANT', address: '테스트 주소', lat: 37.5627, lng: 126.9254,
    allowedPets: ['DOG', 'CAT'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG', 'CAT'], verifiedOn: '2025-09-09' })],
  },
  // ── 서울 잠실 묶음 (서울시청에서 약 12km, "서울 대형견 카페" 시나리오) ──
  {
    id: 13, name: '테스트 장소 13', category: 'CAFE', address: '테스트 주소', lat: 37.5133, lng: 127.1001,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'LARGE_OK', extraFeeStatus: 'NONE',
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG'], sizeLimit: '테스트 대형견 가능', extraFee: '테스트 없음', verifiedOn: '2026-09-10', decidesSize: true, decidesExtraFee: true })],
  },
  // 크기와 요금을 정한 근거가 다르고, 크기를 정한 근거가 두 번째다.
  {
    id: 14, name: '테스트 장소 14', category: 'CAFE', address: '테스트 주소', lat: 37.5140, lng: 127.1020,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'CONDITIONAL', extraFeeStatus: 'NONE',
    petPolicies: [
      kcisa({ scope: 'PARTIAL', allowedPets: ['DOG'], conditions: '테스트 주말에는 예약한 손님만 받아요.', extraFee: '테스트 없음', verifiedOn: '2026-10-05', decidesExtraFee: true }),
      kto({ scope: 'PARTIAL', allowedPets: ['DOG'], sizeLimit: '테스트 대형견은 테라스만', conditions: '테스트 대형견은 외부 공간만 이용할 수 있어요.', verifiedOn: '2026-02-11', decidesSize: true }),
    ],
  },
  {
    id: 15, name: '테스트 장소 15', category: 'CAFE', address: '테스트 주소', lat: 37.5120, lng: 127.0985,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-01-07' })],
  },
  {
    id: 16, name: '테스트 장소 16', category: 'RESTAURANT', address: '테스트 주소', lat: 37.5150, lng: 127.0990,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'LARGE_OK', extraFeeStatus: 'NONE',
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG'], sizeLimit: '테스트 크기 제한 없음', extraFee: '테스트 없음', verifiedOn: '2026-08-08', decidesSize: true, decidesExtraFee: true })],
  },
  {
    id: 17, name: '테스트 장소 17', category: 'CAFE', address: '테스트 주소', lat: 37.5110, lng: 127.1010,
    allowedPets: ['DOG'], petDedicated: true, ...PLACE_DEFAULTS, sizeAllowance: 'UP_TO_SMALL', extraFeeStatus: 'CHARGED',
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG'], sizeLimit: '테스트 7kg 미만', extraFee: '테스트 1마리 5천원', verifiedOn: '2026-07-01', decidesSize: true, decidesExtraFee: true })],
  },
  // ── 제주 애월 묶음 ("제주 동반 숙소" 시나리오) ──
  // 21: 애월코스트34 모양(소형까지 · 추가 요금 있음)
  {
    id: 21, name: '테스트 장소 21', category: 'ACCOMMODATION', address: '테스트 주소', lat: 33.4630, lng: 126.3100,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'UP_TO_SMALL', extraFeeStatus: 'CHARGED',
    petPolicies: [kto({ scope: 'PARTIAL', allowedPets: ['DOG'], sizeLimit: '테스트 소형견만', extraFee: '테스트 1박 2만원', verifiedOn: '2026-09-21', decidesSize: true, decidesExtraFee: true })],
  },
  {
    id: 22, name: '테스트 장소 22', category: 'ACCOMMODATION', address: '테스트 주소', lat: 33.4655, lng: 126.3200,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'UP_TO_MEDIUM', extraFeeStatus: 'NONE',
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG'], sizeLimit: '테스트 20kg 이하', extraFee: '테스트 없음', verifiedOn: '2026-08-30', decidesSize: true, decidesExtraFee: true })],
  },
  {
    id: 23, name: '테스트 장소 23', category: 'ACCOMMODATION', address: '테스트 주소', lat: 33.4590, lng: 126.3300,
    allowedPets: ['DOG', 'CAT'], petDedicated: false, ...PLACE_DEFAULTS,
    petPolicies: [kto({ scope: 'UNKNOWN', allowedPets: ['DOG', 'CAT'], verifiedOn: '2026-05-15' })],
  },
  // 24: 요금 원문은 "없음"이지만 조건에 예치금이 있어 추가 요금 있음(id 1081 모양). 같은 근거가 크기도 정한다.
  {
    id: 24, name: '테스트 장소 24', category: 'ACCOMMODATION', address: '테스트 주소', lat: 33.4700, lng: 126.3400,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'LARGE_OK', extraFeeStatus: 'CHARGED',
    petPolicies: [kto({ scope: 'PARTIAL', allowedPets: ['DOG'], sizeLimit: '테스트 대형견 가능', conditions: '테스트 목줄, 입마개, 환경예치금 50,000원', extraFee: '테스트 없음', verifiedOn: '2026-10-12', decidesSize: true, decidesExtraFee: true })],
  },
  {
    id: 25, name: '테스트 장소 25', category: 'CAFE', address: '테스트 주소', lat: 33.4620, lng: 126.3150,
    allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, sizeAllowance: 'LARGE_OK', extraFeeStatus: 'NONE',
    petPolicies: [kto({ scope: 'ALL_AREAS', allowedPets: ['DOG'], sizeLimit: '테스트 대형견 가능', extraFee: '테스트 없음', verifiedOn: '2026-06-18', decidesSize: true, decidesExtraFee: true })],
  },
]

/** 시나리오 테스트가 지도를 옮길 중심 */
export const JAMSIL = { lat: 37.5133, lng: 127.1001 }
export const AEWOL = { lat: 33.4625, lng: 126.3094 }
