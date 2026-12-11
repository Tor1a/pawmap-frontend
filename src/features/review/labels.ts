import type { PetSize, PetType, VisitedArea } from '../../shared/api'

export const PET_LABEL: Record<PetType, string> = { DOG: '강아지', CAT: '고양이' }

export const SIZE_LABEL: Record<PetSize, string> = { SMALL: '소형', MEDIUM: '중형', LARGE: '대형' }

export const AREA_LABEL: Record<VisitedArea, string> = {
  INDOOR: '실내까지',
  OUTDOOR_ONLY: '야외만',
  PARTIAL: '일부 구역',
}
