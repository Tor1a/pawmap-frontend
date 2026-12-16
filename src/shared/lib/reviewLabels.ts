// 리뷰 항목 라벨. 리뷰 목록·리뷰 폼과 제보 폼의 리뷰 입력이 함께 쓴다.
import type { PetSize, PetType, VisitedArea } from '../api'

export const PET_LABEL: Record<PetType, string> = { DOG: '강아지', CAT: '고양이' }

export const SIZE_LABEL: Record<PetSize, string> = { SMALL: '소형', MEDIUM: '중형', LARGE: '대형' }

export const AREA_LABEL: Record<VisitedArea, string> = {
  INDOOR: '실내까지',
  OUTDOOR_ONLY: '야외만',
  PARTIAL: '일부 구역',
}
