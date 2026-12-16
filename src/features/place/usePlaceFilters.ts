import { useState } from 'react'
import type { PetType, PlaceCategory } from '../../shared/api'

/**
 * 탐색 필터(클라이언트 상태).
 * petType은 서버 조회 조건(쿼리 파라미터)이고, 나머지는 받은 목록을 화면에서 거른다(usePlaces).
 */
export type PlaceFilters = {
  petType?: PetType
  /** 하나만 고른다. 없으면 전체. */
  category?: PlaceCategory
  largeDogOk: boolean
  noExtraFee: boolean
  dedicatedOnly: boolean
}

export type PlaceFilterToggle = 'largeDogOk' | 'noExtraFee' | 'dedicatedOnly'

/** 필터가 어떻게 바뀌었는지. 초기화는 결과 알림(L-06)과 포커스 규칙이 다르다. */
export type PlaceFilterChange = 'change' | 'reset'

export const EMPTY_PLACE_FILTERS: PlaceFilters = {
  petType: undefined,
  category: undefined,
  largeDogOk: false,
  noExtraFee: false,
  dedicatedOnly: false,
}

const sameFilters = (a: PlaceFilters, b: PlaceFilters) =>
  a.petType === b.petType &&
  a.category === b.category &&
  a.largeDogOk === b.largeDogOk &&
  a.noExtraFee === b.noExtraFee &&
  a.dedicatedOnly === b.dedicatedOnly

/** 켜진 필터 수(업종·조건 셋·반려동물, 최대 5). */
export function countActiveFilters(f: PlaceFilters): number {
  return (
    Number(f.petType !== undefined) +
    Number(f.category !== undefined) +
    Number(f.largeDogOk) +
    Number(f.noExtraFee) +
    Number(f.dedicatedOnly)
  )
}

/**
 * @param onChange 필터 값이 실제로 바뀔 때만 부른다(같은 값을 다시 고르면 부르지 않는다). 초기화면 'reset'.
 */
export function usePlaceFilters(onChange?: (kind: PlaceFilterChange) => void) {
  const [filters, setFilters] = useState<PlaceFilters>(EMPTY_PLACE_FILTERS)

  const apply = (next: PlaceFilters, kind: PlaceFilterChange = 'change') => {
    if (sameFilters(next, filters)) return
    setFilters(next)
    onChange?.(kind)
  }

  return {
    filters,
    activeCount: countActiveFilters(filters),
    setPetType: (petType: PetType | undefined) => apply({ ...filters, petType }),
    /** 같은 업종을 다시 누르면 꺼져 전체로 돌아간다. */
    toggleCategory: (category: PlaceCategory) =>
      apply({ ...filters, category: filters.category === category ? undefined : category }),
    toggle: (key: PlaceFilterToggle) => apply({ ...filters, [key]: !filters[key] }),
    reset: () => apply(EMPTY_PLACE_FILTERS, 'reset'),
  }
}
