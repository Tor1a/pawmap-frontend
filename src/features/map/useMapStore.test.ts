import { beforeEach, describe, expect, it } from 'vitest'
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
