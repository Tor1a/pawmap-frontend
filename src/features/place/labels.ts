import type { PetType } from '../../shared/api'

export const PET_TYPE_LABEL: Record<PetType, string> = {
  DOG: '강아지',
  CAT: '고양이',
}

const CATEGORY_LABEL: Record<string, string> = {
  CAFE: '카페',
  RESTAURANT: '식당',
  PARK: '공원',
  ACCOMMODATION: '숙소',
}

/** category는 명세상 자유 문자열이므로 모르는 값은 그대로 보여준다. */
export function categoryLabel(category: string): string {
  return CATEGORY_LABEL[category] ?? category
}
