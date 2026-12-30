import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http } from 'msw'
import { createElement, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { ExtraFeeStatus, PlaceCategory, SizeAllowance, type Place } from '../../shared/api'
import { PLACE_DEFAULTS } from '../../test/fixtures/places'
import { server } from '../../test/server'
import { EMPTY_PLACE_FILTERS, type PlaceFilters } from './usePlaceFilters'
import { matchesPlaceFilters, usePlaces } from './usePlaces'

const BASE: Place = {
  id: 900, name: '테스트 장소', category: 'CAFE', lat: 37.5, lng: 127.0,
  allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, petPolicies: [],
}
const f = (patch: Partial<PlaceFilters>): PlaceFilters => ({ ...EMPTY_PLACE_FILTERS, ...patch })

describe('matchesPlaceFilters', () => {
  it('필터가 모두 꺼져 있으면 모든 장소가 맞는다', () => {
    expect(matchesPlaceFilters(BASE, EMPTY_PLACE_FILTERS)).toBe(true)
  })

  // AC-2-1: 대형 가능·조건 있음만 남고 소형까지·중형까지·확인 안 됨은 빠진다.
  it.each([
    ['UP_TO_SMALL', false],
    ['UP_TO_MEDIUM', false],
    ['LARGE_OK', true],
    ['CONDITIONAL', true],
    ['UNKNOWN', false],
  ] as const)('대형견 가능: 크기 %s → %s', (sizeAllowance, expected) => {
    const place = { ...BASE, sizeAllowance }
    expect(matchesPlaceFilters(place, f({ largeDogOk: true }))).toBe(expected)
    expect(matchesPlaceFilters(place, f({ largeDogOk: false }))).toBe(true)
  })

  it('대형견 가능 표가 크기 값 전부를 덮는다', () => {
    expect(Object.values(SizeAllowance)).toHaveLength(5)
  })

  // AC-5-1·5-2·5-3: 없음으로 확인된 곳만 남는다.
  it.each([
    ['NONE', true],
    ['CHARGED', false],
    ['UNKNOWN', false],
  ] as const)('추가 요금 없음: 요금 %s → %s', (extraFeeStatus, expected) => {
    const place = { ...BASE, extraFeeStatus }
    expect(matchesPlaceFilters(place, f({ noExtraFee: true }))).toBe(expected)
    expect(matchesPlaceFilters(place, f({ noExtraFee: false }))).toBe(true)
  })

  it('추가 요금 없음 표가 요금 값 전부를 덮는다', () => {
    expect(Object.values(ExtraFeeStatus)).toHaveLength(3)
  })

  // AC-6-1·6-2
  it.each([
    [true, true],
    [false, false],
  ])('전용만 보기: 전용 %s → %s', (petDedicated, expected) => {
    const place = { ...BASE, petDedicated }
    expect(matchesPlaceFilters(place, f({ dedicatedOnly: true }))).toBe(expected)
    expect(matchesPlaceFilters(place, f({ dedicatedOnly: false }))).toBe(true)
  })

  // AC-1-1·1-2
  it.each(Object.values(PlaceCategory))('업종 %s: 같은 업종만 맞고, 업종을 고르지 않으면 모두 맞는다', (category) => {
    for (const other of Object.values(PlaceCategory)) {
      expect(matchesPlaceFilters({ ...BASE, category: other }, f({ category }))).toBe(other === category)
      expect(matchesPlaceFilters({ ...BASE, category: other }, f({}))).toBe(true)
    }
  })

  // AC-1-3: 켠 조건을 모두 만족해야 한다.
  it('넷을 모두 켜면 넷을 모두 만족하는 장소만 맞는다', () => {
    const all = f({ category: 'CAFE', largeDogOk: true, noExtraFee: true, dedicatedOnly: true })
    const ok: Place = { ...BASE, category: 'CAFE', sizeAllowance: 'CONDITIONAL', extraFeeStatus: 'NONE', petDedicated: true }
    expect(matchesPlaceFilters(ok, all)).toBe(true)
    expect(matchesPlaceFilters({ ...ok, category: 'PARK' }, all)).toBe(false)
    expect(matchesPlaceFilters({ ...ok, sizeAllowance: 'UP_TO_MEDIUM' }, all)).toBe(false)
    expect(matchesPlaceFilters({ ...ok, extraFeeStatus: 'UNKNOWN' }, all)).toBe(false)
    expect(matchesPlaceFilters({ ...ok, petDedicated: false }, all)).toBe(false)
  })

  it('반려동물 종류는 서버가 거르므로 여기서 보지 않는다', () => {
    expect(matchesPlaceFilters({ ...BASE, allowedPets: ['DOG'] }, f({ petType: 'CAT' }))).toBe(true)
  })
})

describe('usePlaces', () => {
  const CITY_HALL = { lat: 37.5665, lng: 126.978 }

  function recordRequests() {
    const urls: URL[] = []
    server.use(
      http.get('*/api/places', ({ request }) => {
        urls.push(new URL(request.url))
        // 아무것도 반환하지 않으면 기본 핸들러가 응답한다.
      }),
    )
    return urls
  }

  function renderPlaces(initial: { filters: PlaceFilters; center?: { lat: number; lng: number } }) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children)
    return renderHook(
      ({ filters, center = CITY_HALL }: { filters: PlaceFilters; center?: { lat: number; lng: number } }) =>
        usePlaces({ center, filters }),
      { wrapper, initialProps: initial },
    )
  }

  const ids = (places: Place[] | undefined) => places?.map((p) => p.id).sort((a, b) => a - b)

  it('화면 필터를 바꿔도 다시 조회하지 않고 받은 목록을 거른다', async () => {
    const urls = recordRequests()
    const { result, rerender } = renderPlaces({ filters: EMPTY_PLACE_FILTERS })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.filtered).toHaveLength(9)

    rerender({ filters: f({ category: 'CAFE' }) })
    await waitFor(() => expect(ids(result.current.data?.filtered)).toEqual([1, 4]))
    rerender({ filters: f({ category: 'CAFE', noExtraFee: true }) })
    await waitFor(() => expect(ids(result.current.data?.filtered)).toEqual([1]))
    rerender({ filters: f({ largeDogOk: true }) })
    await waitFor(() => expect(result.current.data?.filtered).toEqual([]))

    expect(urls).toHaveLength(1)
    expect(urls[0].searchParams.has('category')).toBe(false)
  })

  it('반려동물 종류를 바꾸면 그 값으로 다시 조회한다', async () => {
    const urls = recordRequests()
    const { result, rerender } = renderPlaces({ filters: EMPTY_PLACE_FILTERS })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    rerender({ filters: f({ petType: 'CAT' }) })
    await waitFor(() => expect(urls).toHaveLength(2))
    expect(urls[1].searchParams.get('petType')).toBe('CAT')
    await waitFor(() => expect(ids(result.current.data?.filtered)).toEqual([1, 4, 6, 7, 9]))
  })

  it('지도를 옮기는 동안 보이는 이전 목록에도 지금 필터를 적용한다', async () => {
    let release = () => {}
    const { result, rerender } = renderPlaces({ filters: f({ category: 'CAFE' }) })
    await waitFor(() => expect(ids(result.current.data?.filtered)).toEqual([1, 4]))

    server.use(
      http.get('*/api/places', async () => {
        await new Promise<void>((resolve) => {
          release = resolve
        })
      }),
    )
    // 중심을 옮기고(새 조회, 이전 목록 유지) 그 사이에 필터를 바꾼다.
    rerender({ filters: f({ category: 'CAFE' }), center: { lat: 37.5797, lng: 126.9705 } })
    await waitFor(() => expect(result.current.isPlaceholderData).toBe(true))
    rerender({ filters: f({ category: 'CAFE', dedicatedOnly: true }), center: { lat: 37.5797, lng: 126.9705 } })

    await waitFor(() => expect(ids(result.current.data?.filtered)).toEqual([4]))
    expect(result.current.isPlaceholderData).toBe(true)
    release()
  })
  it('all은 화면 필터 전 응답 그대로이고 filtered만 거른다(설계 v2 1.2)', async () => {
    const { result, rerender } = renderPlaces({ filters: EMPTY_PLACE_FILTERS })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    rerender({ filters: f({ largeDogOk: true }) })
    await waitFor(() => expect(result.current.data?.filtered).toEqual([]))
    expect(result.current.data?.all).toHaveLength(9)
  })

  it('H-5: 같은 응답·같은 필터로 다시 렌더하면 filtered는 같은 배열이다', async () => {
    const { result, rerender } = renderPlaces({ filters: f({ category: 'CAFE' }) })
    await waitFor(() => expect(ids(result.current.data?.filtered)).toEqual([1, 4]))
    const filtered = result.current.data!.filtered
    rerender({ filters: f({ category: 'CAFE' }) })
    rerender({ filters: f({ category: 'CAFE' }) })
    expect(result.current.data!.filtered).toBe(filtered)
  })
})
