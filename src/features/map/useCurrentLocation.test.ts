import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_CENTER } from '../../shared/lib/geo'
import { stubGeolocation } from '../../test/geolocation'
import { useCurrentLocation } from './useCurrentLocation'
import { useMapStore } from './useMapStore'

let geo: ReturnType<typeof stubGeolocation>

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
  geo = stubGeolocation()
})
afterEach(() => geo.restore())

describe('useCurrentLocation', () => {
  it('현재 위치를 받으면 지도 중심을 옮긴다', () => {
    const { result } = renderHook(() => useCurrentLocation())
    expect(result.current).toBe('pending')

    act(() => geo.succeed(35.1, 129.1))

    expect(useMapStore.getState().center).toEqual({ lat: 35.1, lng: 129.1 })
    expect(result.current).toBe('granted')
  })

  it('위치를 쓸 수 없으면 기본 중심을 유지한다', () => {
    const { result } = renderHook(() => useCurrentLocation())
    act(() => geo.fail())

    expect(useMapStore.getState().center).toEqual(DEFAULT_CENTER)
    expect(result.current).toBe('fallback')
  })

  it.each([
    ['성공', () => geo.succeed(35.1, 129.1)],
    ['실패', () => geo.fail()],
  ])('사용자가 지도를 탐색한 뒤 온 위치 응답(%s)은 중심을 바꾸지 않는다', (_name, respond) => {
    const { result } = renderHook(() => useCurrentLocation())
    const explored = { lat: 37.6, lng: 127.0 }
    act(() => {
      useMapStore.getState().markExplored()
      useMapStore.getState().setCenter(explored)
    })

    act(() => respond())

    expect(useMapStore.getState().center).toEqual(explored)
    expect(result.current).toBe('skipped')
  })
})
