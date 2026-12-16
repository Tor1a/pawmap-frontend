import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { EMPTY_PLACE_FILTERS, usePlaceFilters } from './usePlaceFilters'

function setup() {
  const onChange = vi.fn()
  const hook = renderHook(() => usePlaceFilters(onChange))
  return { onChange, hook, current: () => hook.result.current }
}

describe('usePlaceFilters', () => {
  it('처음에는 모든 필터가 꺼져 있다', () => {
    const { current } = setup()
    expect(current().filters).toEqual(EMPTY_PLACE_FILTERS)
    expect(current().activeCount).toBe(0)
  })

  it('업종은 하나만 켜진다: 다른 업종을 누르면 바뀌고, 같은 업종을 다시 누르면 꺼진다', () => {
    const { current } = setup()
    act(() => current().toggleCategory('CAFE'))
    expect(current().filters.category).toBe('CAFE')

    act(() => current().toggleCategory('ACCOMMODATION'))
    expect(current().filters.category).toBe('ACCOMMODATION')

    act(() => current().toggleCategory('ACCOMMODATION'))
    expect(current().filters.category).toBeUndefined()
  })

  it('조건 필터는 누를 때마다 켜고 끈다', () => {
    const { current } = setup()
    act(() => current().toggle('largeDogOk'))
    act(() => current().toggle('noExtraFee'))
    act(() => current().toggle('dedicatedOnly'))
    expect(current().filters).toMatchObject({ largeDogOk: true, noExtraFee: true, dedicatedOnly: true })

    act(() => current().toggle('noExtraFee'))
    expect(current().filters.noExtraFee).toBe(false)
  })

  it('켜진 필터 수는 업종·조건·반려동물을 모두 센다', () => {
    const { current } = setup()
    act(() => current().toggleCategory('CAFE'))
    act(() => current().toggle('largeDogOk'))
    act(() => current().toggle('noExtraFee'))
    act(() => current().toggle('dedicatedOnly'))
    act(() => current().setPetType('DOG'))
    expect(current().activeCount).toBe(5)
  })

  it('초기화는 반려동물 종류까지 다섯 필터를 모두 되돌린다', () => {
    const { current } = setup()
    act(() => current().toggleCategory('PARK'))
    act(() => current().toggle('dedicatedOnly'))
    act(() => current().setPetType('CAT'))

    act(() => current().reset())
    expect(current().filters).toEqual(EMPTY_PLACE_FILTERS)
    expect(current().activeCount).toBe(0)
  })

  it('값이 실제로 바뀔 때만 onChange를 부른다', () => {
    const { current, onChange } = setup()
    act(() => current().setPetType(undefined))
    act(() => current().reset())
    expect(onChange).not.toHaveBeenCalled()

    act(() => current().setPetType('DOG'))
    act(() => current().setPetType('DOG'))
    expect(onChange).toHaveBeenCalledTimes(1)

    act(() => current().toggleCategory('CAFE'))
    act(() => current().toggle('largeDogOk'))
    act(() => current().reset())
    expect(onChange).toHaveBeenCalledTimes(4)
  })

  it('onChange는 초기화인지 아닌지를 함께 알린다', () => {
    const { current, onChange } = setup()
    act(() => current().toggleCategory('PARK'))
    act(() => current().toggle('noExtraFee'))
    act(() => current().setPetType('CAT'))
    act(() => current().reset())
    expect(onChange.mock.calls).toEqual([['change'], ['change'], ['change'], ['reset']])
  })
})
