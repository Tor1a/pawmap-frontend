import { describe, expect, it } from 'vitest'
import type { Place } from '../../shared/api'
import { PLACE_DEFAULTS } from '../../test/fixtures/places'
import { appliedFilterNames, emptyCause, relaxOptions } from './appliedFilters'
import { countActiveFilters, EMPTY_PLACE_FILTERS, type PlaceFilters } from './usePlaceFilters'

const f = (patch: Partial<PlaceFilters>): PlaceFilters => ({ ...EMPTY_PLACE_FILTERS, ...patch })
let nextId = 1
const place = (patch: Partial<Place>): Place => ({
  id: nextId++, name: '장소', category: 'CAFE', lat: 37.5, lng: 127.0,
  allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, petPolicies: [], ...patch,
})

describe('appliedFilterNames(D4 꼬리)', () => {
  it('켠 순서와 상관없이 칩 줄 순서: 업종 → 대형견 가능 → 추가 요금 없음 → 전용만 보기 → 반려동물 종류(칩 글자 그대로)', () => {
    const all = f({ petType: 'CAT', dedicatedOnly: true, noExtraFee: true, largeDogOk: true, category: 'TOURIST_SPOT' })
    expect(appliedFilterNames(all)).toEqual(['관광', '대형견 가능', '추가 요금 없음', '전용만 보기', '고양이'])
    expect(appliedFilterNames(f({ petType: 'DOG', noExtraFee: true }))).toEqual(['추가 요금 없음', '강아지'])
  })

  it('필터가 모두 꺼지면 빈 배열이다', () => {
    expect(appliedFilterNames(EMPTY_PLACE_FILTERS)).toEqual([])
  })

  it.each([
    f({}),
    f({ category: 'CAFE' }),
    f({ largeDogOk: true }),
    f({ petType: 'DOG' }),
    f({ category: 'PARK', dedicatedOnly: true }),
    f({ noExtraFee: true, dedicatedOnly: true, petType: 'CAT' }),
    f({ category: 'CULTURE', largeDogOk: true, noExtraFee: true, dedicatedOnly: true, petType: 'DOG' }),
  ])('항목 수는 머리 수 배지(countActiveFilters)와 같다 %#', (filters) => {
    expect(appliedFilterNames(filters)).toHaveLength(countActiveFilters(filters))
  })
})

describe('relaxOptions([끄기] 후보)', () => {
  // 카페 + 대형견 가능 + 추가 요금 없음 + 전용만 보기를 모두 켜면 0곳이 되는 목록
  const all = [
    place({ category: 'PARK', sizeAllowance: 'LARGE_OK', extraFeeStatus: 'NONE', petDedicated: true }), // 업종만 끄면 1곳
    place({ sizeAllowance: 'UP_TO_SMALL', extraFeeStatus: 'NONE', petDedicated: true }), // 대형견만 끄면
    place({ sizeAllowance: 'UP_TO_SMALL', extraFeeStatus: 'NONE', petDedicated: true }),
    place({ sizeAllowance: 'UP_TO_SMALL', extraFeeStatus: 'NONE', petDedicated: true }),
    place({ sizeAllowance: 'LARGE_OK', extraFeeStatus: 'CHARGED', petDedicated: true }), // 요금만 끄면
    place({ sizeAllowance: 'LARGE_OK', extraFeeStatus: 'CHARGED', petDedicated: true }),
    place({ sizeAllowance: 'CONDITIONAL', extraFeeStatus: 'NONE', petDedicated: false }), // 전용만 끄면
    place({ sizeAllowance: 'LARGE_OK', extraFeeStatus: 'NONE', petDedicated: false }),
  ]
  const four = f({ category: 'CAFE', largeDogOk: true, noExtraFee: true, dedicatedOnly: true, petType: 'DOG' })

  it('하나만 끈 곳 수를 많은 순으로, 같으면 칩 줄 순으로 센다. 반려동물 종류는 후보가 아니다', () => {
    expect(relaxOptions(all, four, 4)).toEqual([
      { key: 'largeDogOk', label: '대형견 가능', count: 3 },
      { key: 'noExtraFee', label: '추가 요금 없음', count: 2 },
      { key: 'dedicatedOnly', label: '전용만 보기', count: 2 },
      { key: 'category', label: '카페', count: 1 },
    ])
  })

  it('기본은 최대 2개다(후보 3·4개)', () => {
    expect(relaxOptions(all, four).map((o) => o.key)).toEqual(['largeDogOk', 'noExtraFee'])
    const three = f({ largeDogOk: true, noExtraFee: true, dedicatedOnly: true })
    expect(relaxOptions(all, three, 3).map((o) => o.key)).toEqual(['largeDogOk', 'noExtraFee', 'dedicatedOnly'])
    expect(relaxOptions(all, three)).toHaveLength(2)
  })

  it('곳 수가 0인 후보는 빠진다', () => {
    const onlyCafe = [place({ category: 'CAFE', sizeAllowance: 'UP_TO_SMALL' })]
    // 카페 + 대형견: 대형견을 끄면 1곳, 업종을 끄면 0곳
    expect(relaxOptions(onlyCafe, f({ category: 'CAFE', largeDogOk: true }))).toEqual([{ key: 'largeDogOk', label: '대형견 가능', count: 1 }])
    expect(relaxOptions([], f({ category: 'CAFE', largeDogOk: true }))).toEqual([])
  })

  it('업종 후보의 이름은 업종 칩 글자이고 곳 수는 그 업종만 끈 수다', () => {
    const list = [place({ category: 'PARK' }), place({ category: 'RESTAURANT' })]
    expect(relaxOptions(list, f({ category: 'TOURIST_SPOT' }))).toEqual([{ key: 'category', label: '관광', count: 2 }])
  })

  it('반려동물 종류만 켜져 있으면 후보가 없다', () => {
    expect(relaxOptions(all, f({ petType: 'CAT' }))).toEqual([])
  })
})

describe('emptyCause(D5·D10 원인 판정)', () => {
  it('필터 전 목록도 0곳이고 반려동물 종류가 꺼져 있으면 지역 탓(S-2)이다', () => {
    expect(emptyCause([], f({ category: 'CAFE', largeDogOk: true }))).toEqual({ nearbyEmpty: true, options: [] })
    expect(emptyCause([], EMPTY_PLACE_FILTERS)).toEqual({ nearbyEmpty: true, options: [] })
  })

  it('필터 전 목록이 0곳이어도 반려동물 종류가 켜져 있으면 S-3(후보 없음)이다', () => {
    expect(emptyCause([], f({ petType: 'DOG', category: 'CAFE' }))).toEqual({ nearbyEmpty: false, options: [] })
  })

  it('필터 전 목록이 있으면 [끄기] 후보를 센다', () => {
    const list = [place({ category: 'PARK' })]
    expect(emptyCause(list, f({ category: 'CAFE' }))).toEqual({ nearbyEmpty: false, options: [{ key: 'category', label: '카페', count: 1 }] })
  })
})
