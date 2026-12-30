import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStore } from './useMapStore'

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
})

describe('useMapStore', () => {
  it('focusLocation은 중심과 라벨을 정하고 탐색으로 표시한다', () => {
    useMapStore.getState().focusLocation({ lat: 37.56, lng: 126.98 }, '명동')

    const s = useMapStore.getState()
    expect(s.center).toEqual({ lat: 37.56, lng: 126.98 })
    expect(s.searchLabel).toBe('명동')
    expect(s.explored).toBe(true)
  })

  it('markExplored는 라벨을 유지한다', () => {
    useMapStore.getState().focusLocation({ lat: 37.56, lng: 126.98 }, '명동')
    useMapStore.getState().markExplored()

    expect(useMapStore.getState().searchLabel).toBe('명동')
    expect(useMapStore.getState().explored).toBe(true)
  })

  it('markDragged는 라벨을 지우고 탐색으로 표시한다', () => {
    useMapStore.getState().focusLocation({ lat: 37.56, lng: 126.98 }, '명동')
    useMapStore.getState().markDragged()

    expect(useMapStore.getState().searchLabel).toBeNull()
    expect(useMapStore.getState().explored).toBe(true)
  })

  it('처음 반경은 3000이고 상한에 걸리지 않은 상태다', () => {
    expect(useMapStore.getState().radius).toBe(3000)
    expect(useMapStore.getState().radiusClamped).toBe(false)
  })

  it('setView는 중심과 반경을 한 번에 바꾼다', () => {
    const changes: unknown[] = []
    const unsubscribe = useMapStore.subscribe((s) => changes.push(s))
    useMapStore.getState().setView({ center: { lat: 33.4889, lng: 126.5 }, radius: 41_000, radiusClamped: false })
    unsubscribe()

    expect(changes).toHaveLength(1)
    const s = useMapStore.getState()
    expect(s.center).toEqual({ lat: 33.4889, lng: 126.5 })
    expect(s.radius).toBe(41_000)
    expect(s.radiusClamped).toBe(false)
  })

  it('focusLocation은 반경을 바꾸지 않는다', () => {
    useMapStore.getState().setView({ center: { lat: 37.5, lng: 127 }, radius: 50_000, radiusClamped: true })
    useMapStore.getState().focusLocation({ lat: 33.4889, lng: 126.5 }, '제주')

    expect(useMapStore.getState().radius).toBe(50_000)
    expect(useMapStore.getState().radiusClamped).toBe(true)
  })

  it('setCenter는 중심만 바꾸고 반경과 상한 표시는 그대로 둔다', () => {
    useMapStore.getState().setView({ center: { lat: 37.5, lng: 127 }, radius: 50_000, radiusClamped: true })
    useMapStore.getState().setCenter({ lat: 35.1, lng: 129 })

    const s = useMapStore.getState()
    expect(s.center).toEqual({ lat: 35.1, lng: 129 })
    expect(s.radius).toBe(50_000)
    expect(s.radiusClamped).toBe(true)
  })

  it('focusLocation은 jumpId를 올리지만 setView는 올리지 않는다', () => {
    useMapStore.getState().setView({ center: { lat: 37.5, lng: 127 }, radius: 5000, radiusClamped: false })
    expect(useMapStore.getState().jumpId).toBe(0)
    useMapStore.getState().focusLocation({ lat: 33.4889, lng: 126.5 }, '제주')
    expect(useMapStore.getState().jumpId).toBe(1)
  })
})

describe('useMapStore 이동 요청(처리기)', () => {
  const MOVED = { center: { lat: 33.5, lng: 126.5 }, radius: 7000, radiusClamped: false, focusCenter: { lat: 33.4, lng: 126.5 } }

  it('처리기가 없으면 setCenter는 조회 중심과 보이는 중심을 같은 값으로 바꾼다', () => {
    useMapStore.getState().setCenter({ lat: 35.1, lng: 129 })
    expect(useMapStore.getState().center).toEqual({ lat: 35.1, lng: 129 })
    expect(useMapStore.getState().focusCenter).toEqual({ lat: 35.1, lng: 129 })
  })

  it('처리기가 없으면 focusLocation도 두 중심을 같은 값으로 바꾸고 반경은 그대로 둔다', () => {
    useMapStore.getState().focusLocation({ lat: 33.4889, lng: 126.5 }, '제주')
    const s = useMapStore.getState()
    expect(s.center).toEqual({ lat: 33.4889, lng: 126.5 })
    expect(s.focusCenter).toEqual({ lat: 33.4889, lng: 126.5 })
    expect(s.radius).toBe(3000)
  })

  it('처리기가 있으면 setCenter는 처리기를 한 번 부르고 그 결과로 한 번에 바꾼다(구독자 알림 1회)', () => {
    const mover = vi.fn(() => MOVED)
    useMapStore.getState().registerMover(mover)
    const changes: unknown[] = []
    const unsubscribe = useMapStore.subscribe((s) => changes.push(s))
    useMapStore.getState().setCenter({ lat: 33.4, lng: 126.5 })
    unsubscribe()

    expect(mover).toHaveBeenCalledTimes(1)
    expect(mover).toHaveBeenCalledWith({ lat: 33.4, lng: 126.5 })
    expect(changes).toHaveLength(1)
    expect(useMapStore.getState()).toMatchObject(MOVED)
    expect(useMapStore.getState().jumpId).toBe(0)
    expect(useMapStore.getState().explored).toBe(false)
  })

  it('처리기가 있으면 focusLocation은 처리기 결과와 라벨·탐색·jumpId를 한 번에 바꾼다', () => {
    const mover = vi.fn(() => MOVED)
    useMapStore.getState().registerMover(mover)
    const changes: unknown[] = []
    const unsubscribe = useMapStore.subscribe((s) => changes.push(s))
    useMapStore.getState().focusLocation({ lat: 33.4, lng: 126.5 }, '제주')
    unsubscribe()

    expect(mover).toHaveBeenCalledTimes(1)
    expect(changes).toHaveLength(1)
    expect(useMapStore.getState()).toMatchObject({ ...MOVED, searchLabel: '제주', explored: true, jumpId: 1 })
  })

  it('처리기를 해제하면 다시 처리기 없이 동작한다', () => {
    const mover = vi.fn(() => MOVED)
    useMapStore.getState().registerMover(mover)
    useMapStore.getState().registerMover(null)
    useMapStore.getState().setCenter({ lat: 35.1, lng: 129 })
    expect(mover).not.toHaveBeenCalled()
    expect(useMapStore.getState().center).toEqual({ lat: 35.1, lng: 129 })
  })

  it('setView에 focusCenter를 주면 함께 한 번에 바꾸고, 주지 않으면 보이는 중심은 그대로다', () => {
    useMapStore.getState().setView({ center: { lat: 37.5, lng: 127 }, radius: 5000, radiusClamped: false })
    expect(useMapStore.getState().focusCenter).toEqual(useMapStore.getInitialState().focusCenter)
    useMapStore.getState().setView({ center: { lat: 37.5, lng: 127 }, radius: 5000, radiusClamped: false, focusCenter: { lat: 37.49, lng: 127 } })
    expect(useMapStore.getState().focusCenter).toEqual({ lat: 37.49, lng: 127 })
  })
})

// [지도 넓게 보기] 처리기(D-1c ③④, T1·T2)
describe('useMapStore zoomOut', () => {
  it('T1: 처리기가 있으면 탐색 표시를 켜고 처리기를 한 번 부른다. 조회 중심·반경은 그대로다', () => {
    const zoomer = vi.fn()
    useMapStore.getState().registerZoomer(zoomer)
    const { center, radius, radiusClamped, jumpId, searchLabel } = useMapStore.getState()

    useMapStore.getState().zoomOut()

    const s = useMapStore.getState()
    expect(zoomer).toHaveBeenCalledTimes(1)
    expect(s.explored).toBe(true)
    expect(s.center).toBe(center)
    expect(s.radius).toBe(radius)
    expect(s.radiusClamped).toBe(radiusClamped)
    expect(s.jumpId).toBe(jumpId)
    expect(s.searchLabel).toBe(searchLabel)
  })

  it('T2: 처리기가 없으면 아무것도 하지 않고 탐색 표시도 켜지 않는다(해제 뒤 포함)', () => {
    expect(() => useMapStore.getState().zoomOut()).not.toThrow()
    expect(useMapStore.getState().explored).toBe(false)

    const zoomer = vi.fn()
    useMapStore.getState().registerZoomer(zoomer)
    useMapStore.getState().registerZoomer(null)
    useMapStore.getState().zoomOut()
    expect(zoomer).not.toHaveBeenCalled()
    expect(useMapStore.getState().explored).toBe(false)
  })
})
