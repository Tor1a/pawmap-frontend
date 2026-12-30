import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setViewportMatches } from '../../test/media'
import { useMapStore } from './useMapStore'
import { useMapZoomer } from './useMapZoomer'

class LatLng {
  readonly lat: number
  readonly lng: number
  constructor(lat: number, lng: number) {
    this.lat = lat
    this.lng = lng
  }
}

function fakeMap(level = 5) {
  return { getLevel: vi.fn(() => level), setLevel: vi.fn() }
}
type FakeMap = ReturnType<typeof fakeMap>
const asMap = (m: FakeMap) => m as unknown as kakao.maps.Map

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
  vi.stubGlobal('kakao', { maps: { LatLng } })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useMapZoomer', () => {
  it('T3: 지도가 있으면 등록하고, 지도가 바뀌면 새 처리기로, 언마운트하면 해제한다', () => {
    const first = fakeMap()
    const { rerender, unmount } = renderHook(({ map }: { map: kakao.maps.Map | null }) => useMapZoomer(map), {
      initialProps: { map: null as kakao.maps.Map | null },
    })
    expect(useMapStore.getState().zoomer).toBeNull()

    rerender({ map: asMap(first) })
    const registered = useMapStore.getState().zoomer
    expect(registered).not.toBeNull()

    const second = fakeMap()
    rerender({ map: asMap(second) })
    expect(useMapStore.getState().zoomer).not.toBe(registered)
    useMapStore.getState().zoomOut()
    expect(first.setLevel).not.toHaveBeenCalled()
    expect(second.setLevel).toHaveBeenCalledTimes(1)

    rerender({ map: null })
    expect(useMapStore.getState().zoomer).toBeNull()

    rerender({ map: asMap(second) })
    unmount()
    expect(useMapStore.getState().zoomer).toBeNull()
  })

  it('T3(H-2): 같은 지도로 다시 렌더해도 처리기는 그대로다', () => {
    const map = asMap(fakeMap())
    const { rerender } = renderHook(({ map }: { map: kakao.maps.Map | null }) => useMapZoomer(map), { initialProps: { map } })
    const registered = useMapStore.getState().zoomer
    rerender({ map })
    rerender({ map })
    expect(useMapStore.getState().zoomer).toBe(registered)
  })

  it('T4: 부르면 보이는 중심을 기준점으로 레벨 + 1로 넓힌다. 조회값은 바꾸지 않는다', () => {
    const map = fakeMap(7)
    renderHook(() => useMapZoomer(asMap(map)))
    useMapStore.setState({ focusCenter: { lat: 37.51, lng: 127.02 } })
    const { center, radius } = useMapStore.getState()

    useMapStore.getState().zoomOut()

    expect(map.setLevel).toHaveBeenCalledTimes(1)
    const [level, options] = map.setLevel.mock.calls[0]
    expect(level).toBe(8)
    expect(options.anchor).toBeInstanceOf(LatLng)
    expect(options.anchor).toMatchObject({ lat: 37.51, lng: 127.02 })
    expect(options.animate).toBe(true)
    expect(useMapStore.getState().center).toBe(center)
    expect(useMapStore.getState().radius).toBe(radius)
  })

  it('T5: 움직임 줄이기를 켜면 애니메이션 없이 넓힌다', () => {
    setViewportMatches((query) => query === '(prefers-reduced-motion: reduce)')
    const map = fakeMap()
    renderHook(() => useMapZoomer(asMap(map)))
    useMapStore.getState().zoomOut()
    expect(map.setLevel).toHaveBeenCalledWith(6, expect.objectContaining({ animate: false }))
  })
})
