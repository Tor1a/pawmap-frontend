import type { PetPolicyScope, PetType } from '../../shared/api'

export const PET_TYPE_LABEL: Record<PetType, string> = {
  DOG: '강아지',
  CAT: '고양이',
}

export const PET_POLICY_SCOPE_LABEL: Record<PetPolicyScope, string> = {
  ALL_AREAS: '전 구역',
  PARTIAL: '일부 구역',
  UNKNOWN: '알 수 없음',
}

const CATEGORY_LABEL: Record<string, string> = {
  CAFE: '카페',
  RESTAURANT: '식당',
  PARK: '공원',
  ACCOMMODATION: '숙소',
  TOURIST_SPOT: '관광지',
  CULTURE: '문화시설',
}

/** category는 명세상 자유 문자열이므로 모르는 값은 그대로 보여준다. */
export function categoryLabel(category: string): string {
  // 'constructor'처럼 객체가 상속한 속성 이름이 와도 등록된 값만 사용한다.
  return Object.hasOwn(CATEGORY_LABEL, category) ? CATEGORY_LABEL[category] : category
}
