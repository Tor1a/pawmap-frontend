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
})
