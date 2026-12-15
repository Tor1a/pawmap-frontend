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

// 제보 폼과 함께 쓰려고 shared/lib/category.ts로 옮겼다. 기존 import 경로를 지키려고 다시 내보낸다.
export { categoryLabel } from '../../shared/lib/category'
