import type { Place } from '../../shared/api'
import { CATEGORY_CHIP_LABEL, FILTER_LABEL, PET_TYPE_LABEL } from './labels'
import type { PlaceFilters, PlaceFilterToggle } from './usePlaceFilters'
import { matchesPlaceFilters } from './usePlaces'

// 칩 줄의 조건 칩 순서(PlaceFilterBar: 업종 줄 → 대형견 가능 → 추가 요금 없음 → 전용만 보기 → 반려동물 종류)
const TOGGLE_ORDER: PlaceFilterToggle[] = ['largeDogOk', 'noExtraFee', 'dedicatedOnly']

/**
 * 결과 줄 꼬리(D4)에 보일 켠 필터 이름. 켠 순서가 아니라 칩 줄 순서이고 글자는 칩 글자 그대로다.
 * 항목 수는 늘 머리 [필터 초기화]의 수 배지(countActiveFilters)와 같다.
 */
export function appliedFilterNames(f: PlaceFilters): string[] {
  const names: string[] = []
  if (f.category) names.push(CATEGORY_CHIP_LABEL[f.category])
  for (const key of TOGGLE_ORDER) if (f[key]) names.push(FILTER_LABEL[key])
  if (f.petType) names.push(PET_TYPE_LABEL[f.petType])
  return names
}

/** 빈 결과의 [끄기] 후보 키. 반려동물 종류는 서버 조회 조건이라 후보가 아니다(기획 2.1) */
export type RelaxKey = 'category' | PlaceFilterToggle
/** [끄기] 버튼 하나. label은 칩 글자, count는 그 조건 하나만 껐을 때의 곳 수 */
export type RelaxOption = { key: RelaxKey; label: string; count: number }

const without = (f: PlaceFilters, key: RelaxKey): PlaceFilters => (key === 'category' ? { ...f, category: undefined } : { ...f, [key]: false })

/**
 * [끄기] 후보. all = 서버가 준 목록(화면 필터 전)을 같은 조건식(matchesPlaceFilters)으로 다시 센다. 새 요청 없음.
 * 곳 수가 1 이상인 것만, 많은 순, 같으면 칩 줄 순, 최대 max개.
 */
export function relaxOptions(all: readonly Place[], f: PlaceFilters, max = 2): RelaxOption[] {
  const keys: RelaxKey[] = [...(f.category ? (['category'] as const) : []), ...TOGGLE_ORDER.filter((k) => f[k])]
  return keys
    .map((key, order) => ({
      key,
      order,
      label: key === 'category' ? CATEGORY_CHIP_LABEL[f.category!] : FILTER_LABEL[key],
      count: all.filter((p) => matchesPlaceFilters(p, without(f, key))).length,
    }))
    .filter((o) => o.count > 0)
    .sort((a, b) => b.count - a.count || a.order - b.order)
    .slice(0, max)
    .map(({ key, label, count }) => ({ key, label, count }))
}

/**
 * 거른 목록이 0곳일 때의 원인(D5·D10).
 * - nearbyEmpty: 화면 필터 전 목록도 0곳이고 반려동물 종류가 꺼져 있음 = 지역 탓(S-2). 종류가 켜져 있으면 종류 탓일 수 있어 S-3
 * - options: 지역 탓이 아니면 [끄기] 후보(없으면 확정 S-3 모양)
 */
export function emptyCause(all: readonly Place[], f: PlaceFilters): { nearbyEmpty: boolean; options: RelaxOption[] } {
  const nearbyEmpty = all.length === 0 && f.petType === undefined
  return { nearbyEmpty, options: nearbyEmpty ? [] : relaxOptions(all, f) }
}
