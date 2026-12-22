import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CENTER } from '../../shared/lib/geo'
import { stubGeolocation } from '../../test/geolocation'
import { useCurrentLocation, useRelocate } from './useCurrentLocation'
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

describe('useRelocate([내 위치])', () => {
  it('성공하면 지도 중심을 내 위치로 옮기고 true를 돌려주며, 찾는 동안 busy다', async () => {
    const { result } = renderHook(() => useRelocate())
    expect(result.current.supported).toBe(true)
    let done: Promise<boolean> | undefined
    act(() => {
      done = result.current.relocate()
    })
    expect(result.current.busy).toBe(true)

    await act(async () => {
      geo.succeed(35.1, 129.1)
      await done
    })

    await expect(done).resolves.toBe(true)
    expect(useMapStore.getState().center).toEqual({ lat: 35.1, lng: 129.1 })
    expect(result.current.busy).toBe(false)
  })

  it('실패하면 지도를 옮기지 않고(서울시청으로도 옮기지 않음) false를 돌려준다', async () => {
    const seen = { lat: 37.6, lng: 127.0 }
    act(() => useMapStore.getState().setCenter(seen))
    const { result } = renderHook(() => useRelocate())
    let done: Promise<boolean> | undefined
    act(() => {
      done = result.current.relocate()
    })
    await act(async () => {
      geo.fail()
      await done
    })

    await expect(done).resolves.toBe(false)
    expect(useMapStore.getState().center).toEqual(seen)
    expect(result.current.busy).toBe(false)
  })

  it('찾는 중에 다시 누르면 새 요청을 만들지 않고 같은 결과를 받는다', async () => {
    const calls = vi.spyOn(navigator.geolocation, 'getCurrentPosition')
    const { result } = renderHook(() => useRelocate())
    let first: Promise<boolean> | undefined
    let second: Promise<boolean> | undefined
    act(() => {
      first = result.current.relocate()
      second = result.current.relocate()
    })
    expect(second).toBe(first)
    expect(calls).toHaveBeenCalledTimes(1)
    await act(async () => {
      geo.succeed(35.1, 129.1)
      await first
    })
  })

  it('첫 진입 위치 상태는 [내 위치] 성공·실패로 바뀌지 않는다', async () => {
    const status = renderHook(() => useCurrentLocation())
    act(() => geo.fail())
    expect(status.result.current).toBe('fallback')

    const { result } = renderHook(() => useRelocate())
    let done: Promise<boolean> | undefined
    act(() => {
      done = result.current.relocate()
    })
    await act(async () => {
      geo.succeed(35.1, 129.1)
      await done
    })
    expect(status.result.current).toBe('fallback')
  })

  it('브라우저가 위치 기능을 지원하지 않으면 supported가 false이고 요청 없이 false다', async () => {
    geo.restore()
    const original = Object.getOwnPropertyDescriptor(navigator, 'geolocation')
    Reflect.deleteProperty(navigator, 'geolocation')
    try {
      const { result } = renderHook(() => useRelocate())
      expect(result.current.supported).toBe(false)
      await expect(result.current.relocate()).resolves.toBe(false)
    } finally {
      if (original) Object.defineProperty(navigator, 'geolocation', original)
    }
  })
  it('다시 찾을 때는 캐시를 쓰지 않고(maximumAge 0) 시간 제한 8초, 첫 진입은 60초 캐시 그대로다', async () => {
    geo.restore()
    const calls: (PositionOptions | undefined)[] = []
    const original = Object.getOwnPropertyDescriptor(navigator, 'geolocation')
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, fail?: PositionErrorCallback | null, options?: PositionOptions) => {
          calls.push(options)
          fail?.({ code: 3, message: 'timeout' } as GeolocationPositionError)
        },
      },
    })
    try {
      renderHook(() => useCurrentLocation())
      const { result } = renderHook(() => useRelocate())
      await act(async () => {
        await result.current.relocate()
      })
      expect(calls).toEqual([
        { timeout: 8000, maximumAge: 60_000 },
        { timeout: 8000, maximumAge: 0 },
      ])
    } finally {
      if (original) Object.defineProperty(navigator, 'geolocation', original)
      else Reflect.deleteProperty(navigator, 'geolocation')
    }
  })

  it('첫 진입 요청보다 [내 위치]가 먼저 성공하면, 늦게 온 첫 응답은 지도를 옛 좌표로 되돌리지 않는다(C1-X 5)', async () => {
    geo.restore()
    const pendingCalls: PositionCallback[] = []
    const original = Object.getOwnPropertyDescriptor(navigator, 'geolocation')
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition: (ok: PositionCallback) => pendingCalls.push(ok) },
    })
    const at = (latitude: number, longitude: number) => ({ coords: { latitude, longitude } }) as GeolocationPosition
    try {
      const { result: status } = renderHook(() => useCurrentLocation())
      const { result } = renderHook(() => useRelocate())
      let found: Promise<boolean> = Promise.resolve(false)
      act(() => {
        found = result.current.relocate()
      })
      expect(pendingCalls).toHaveLength(2)

      // 다시 찾기(두 번째 요청)가 먼저, 첫 진입(첫 번째 요청)이 나중에 온다
      await act(async () => {
        pendingCalls[1](at(35.1, 129.1))
        await found
      })
      act(() => pendingCalls[0](at(37.4, 127.2)))
      expect(useMapStore.getState().center).toEqual({ lat: 35.1, lng: 129.1 })
      expect(status.current).toBe('granted')
    } finally {
      if (original) Object.defineProperty(navigator, 'geolocation', original)
      else Reflect.deleteProperty(navigator, 'geolocation')
    }
  })
})
