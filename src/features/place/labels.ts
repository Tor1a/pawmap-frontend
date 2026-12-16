import type { ExtraFeeStatus, PetPolicyScope, PetType, PlaceCategory, SizeAllowance } from '../../shared/api'

// 장소 기능의 화면 문구는 이 파일에 모은다.
// 탐색 필터 문구의 원본은 확정 명세 docs/design/explore-filters.md 3절 문구 표다. 문구 ID는 주석에 적는다.
// 반경 상한 문구(R-01)만 지도·사이드바 문구라 App.tsx에 있다.

export const PET_TYPE_LABEL: Record<PetType, string> = {
  DOG: '강아지',
  CAT: '고양이',
}

export const PET_POLICY_SCOPE_LABEL: Record<PetPolicyScope, string> = {
  ALL_AREAS: '전 구역',
  PARTIAL: '일부 구역',
  UNKNOWN: '알 수 없음',
}

/** 카드·상세에 쓴다. 칩은 `CATEGORY_CHIP_LABEL` */
export const CATEGORY_LABEL: Record<PlaceCategory, string> = {
  CAFE: '카페',
  RESTAURANT: '식당',
  PARK: '공원',
  ACCOMMODATION: '숙소',
  TOURIST_SPOT: '관광지',
  CULTURE: '문화시설',
}

/** F-01 업종 칩 이름. 줄 폭 때문에 카드(categoryLabel)보다 짧다(관광·문화). */
export const CATEGORY_CHIP_LABEL: Record<PlaceCategory, string> = {
  CAFE: '카페',
  RESTAURANT: '식당',
  PARK: '공원',
  ACCOMMODATION: '숙소',
  TOURIST_SPOT: '관광',
  CULTURE: '문화',
}

/** 업종 칩 순서(명세 1.1). */
export const CATEGORY_ORDER: PlaceCategory[] = ['CAFE', 'RESTAURANT', 'ACCOMMODATION', 'PARK', 'TOURIST_SPOT', 'CULTURE']

/** 명세에 없는 값이 런타임에 오면(백엔드가 값을 먼저 늘린 경우) 그대로 보여준다. */
export function categoryLabel(category: PlaceCategory): string {
  // 'constructor'처럼 객체가 상속한 속성 이름이 와도 등록된 값만 사용한다.
  return Object.hasOwn(CATEGORY_LABEL, category) ? CATEGORY_LABEL[category] : category
}

/** C-02 크기 값 */
export const SIZE_ALLOWANCE_LABEL: Record<SizeAllowance, string> = {
  UP_TO_SMALL: '소형까지',
  UP_TO_MEDIUM: '중형까지',
  LARGE_OK: '대형 가능',
  CONDITIONAL: '조건 있음',
  UNKNOWN: '확인 안 됨',
}

/** C-03 요금 값. 값마다 "요금"이 들어 있어 카드에서는 앞 글자를 붙이지 않는다. */
export const EXTRA_FEE_STATUS_LABEL: Record<ExtraFeeStatus, string> = {
  NONE: '추가 요금 없음',
  CHARGED: '추가 요금 있음',
  UNKNOWN: '요금 확인 안 됨',
}

/** C-01 카드 크기 값 앞 글자. 요금에는 앞 글자를 붙이지 않는다. */
export const SIZE_PREFIX = '크기'

/** 값 앞 기호(명세 1.2). 글자가 뜻을 다 담으므로 화면 읽기 도구에는 숨긴다. 확인 안 됨에는 기호가 없다. */
export const SIZE_SYMBOL: Partial<Record<SizeAllowance, string>> = { LARGE_OK: '✓', CONDITIONAL: '※' }
export const FEE_SYMBOL: Partial<Record<ExtraFeeStatus, string>> = { NONE: '✓' }

/** C-05 */
export const DEDICATED_BADGE = '반려동물 전용'
/** C-04 */
export const MFDS_BADGE = '식약처 등록 업소'
/** D-09 종류 글자 */
export const MFDS_NOTICE_TITLE = '식약처 등록 업소 안내'
/** D-09 본문(기획서 F-4 원문 그대로) */
export const MFDS_NOTICE =
  '식약처에 반려동물 동반출입 업소로 등록된 음식점이에요. 예방접종을 하지 않은 반려동물은 출입이 제한돼요. 업소마다 동물 종류나 크기를 제한할 수 있으니 입구 안내를 확인해 주세요.'

export const FILTER_LABEL = {
  /** F-02 */
  categoryGroup: '업종, 하나만 고를 수 있어요',
  /** F-04 */
  conditionGroup: '동반 조건',
  /** F-03 */
  largeDogOk: '대형견 가능',
  noExtraFee: '추가 요금 없음',
  dedicatedOnly: '전용만 보기',
  /** F-08, L-04c */
  reset: '필터 초기화',
  /** F-10 */
  resetWithCount: (n: number) => `켜진 필터 ${n}개, 필터 초기화`,
} as const

/** F-05~F-07 조건 칩 숨은 설명(aria-describedby) */
export const FILTER_DESCRIPTION = {
  largeDogOk: '25kg 이상 대형견이 들어갈 수 있는 곳만 보여요. 조건이 붙은 곳도 함께 보여요.',
  noExtraFee: '반려동물 추가 요금이 없다고 확인된 곳만 보여요. 요금을 확인하지 못한 곳은 빠져요.',
  dedicatedOnly: '반려동물 전용 장소만 보여요.',
} as const

/** 상세 동반 조건 요약(D-01~D-08) */
export const SUMMARY_LABEL = {
  title: '동반 조건 요약',
  size: '크기',
  fee: '요금',
  conditions: '조건',
  sizeConditions: '크기 조건',
  feeConditions: '요금 조건',
  original: (text: string) => ` · 원문 “${text}”`,
  noSizeText: ' · 출처에 크기 정보가 없어요',
  noFeeText: ' · 출처에 요금 정보가 없어요',
  source: (name: string) => `출처: ${name}`,
  sizeSource: (name: string) => `크기 출처: ${name}`,
  feeSource: (name: string) => `요금 출처: ${name}`,
  verifiedOn: (date: string) => `${date} 기준`,
  sizeScale: '크기 기준: 소형 10kg 이하 · 중형 11~24kg · 대형 25kg 이상',
  /** D-11 */
  expand: '조건 전체 보기',
  /** D-12 */
  collapse: '조건 접기',
} as const

/** D-10 출처별 근거 전체 제목 */
export const PET_POLICY_LIST_TITLE = '출처별 동반 근거'

const LIST_MESSAGE_NONE = '조건에 맞는 장소가 없어요.'

/** 목록 상태(L-01~L-05) */
export const LIST_MESSAGE = {
  loadingFiltered: '조건에 맞는 장소를 찾는 중…',
  loading: '주변 장소를 찾는 중…',
  error: '장소를 불러오지 못했어요.',
  errorFilteredHint: '켠 필터는 그대로 있어요. 잠시 뒤 다시 시도해 주세요.',
  errorHint: '잠시 뒤 다시 시도해 주세요.',
  retry: '다시 시도',
  emptyFiltered: LIST_MESSAGE_NONE,
  emptyFilteredHint: '지금 보는 지역에는 켠 필터를 모두 만족하는 곳이 없어요. 필터를 줄이거나 지도를 옮겨 보세요.',
  emptyFilteredClampedHint: (km: number) =>
    `지도 중심 ${km}km 안에는 켠 필터를 모두 만족하는 곳이 없어요. 필터를 줄이거나 지도를 옮겨 보세요.`,
  empty: '이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.',
} as const

/** 필터를 바꾼 뒤 숨은 role="status"로 읽히는 결과 알림 */
export const FILTER_ANNOUNCEMENT = {
  /** L-06 */
  reset: '필터를 모두 껐어요.',
  /** L-07 */
  filtered: (n: number) => `조건에 맞는 장소 ${n}곳`,
  /** L-07a */
  all: (n: number) => `장소 ${n}곳`,
  /** L-04 재사용 */
  none: LIST_MESSAGE_NONE,
} as const
