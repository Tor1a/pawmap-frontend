import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { nextFilterChange, useFilterAnnouncement, type FilterAnnouncementInput } from './useFilterAnnouncement'

type Input = Omit<FilterAnnouncementInput, 'change'>

function setup(initial: Input) {
  let signal: FilterAnnouncementInput['change'] = null
  const hook = renderHook((p: FilterAnnouncementInput) => useFilterAnnouncement(p), {
    initialProps: { ...initial, change: signal } as FilterAnnouncementInput,
  })
  return {
    message: () => hook.result.current,
    /** 목록·조회 상태만 바뀜(지도 이동, 새 조회 진행) */
    update: (next: Input) => hook.rerender({ ...next, change: signal }),
    /** 앱에서는 필터 변경과 신호가 같은 렌더에 함께 반영된다. */
    change: (kind: 'change' | 'reset', next: Input) => {
      signal = nextFilterChange(signal, kind)
      hook.rerender({ ...next, change: signal })
    },
  }
}

const SETTLED = { settled: true, isError: false }

describe('useFilterAnnouncement', () => {
  it('처음과 지도 이동·새 조회만으로는 아무것도 읽히지 않는다', () => {
    const { update, message } = setup({ filtersActive: false, count: 10, ...SETTLED })
    expect(message()).toBe('')
    update({ filtersActive: false, count: 0, settled: false, isError: false })
    update({ filtersActive: false, count: 4, ...SETTLED })
    expect(message()).toBe('')
  })

  it('칩을 눌러 필터가 켜지면 L-07, 0곳이면 L-04, 다 꺼지면 L-07a', () => {
    const { message, change } = setup({ filtersActive: false, count: 10, ...SETTLED })
    change('change', { filtersActive: true, count: 3, ...SETTLED })
    expect(message()).toBe('조건에 맞는 장소 3곳')
    change('change', { filtersActive: true, count: 0, ...SETTLED })
    expect(message()).toBe('조건에 맞는 장소가 없어요.')
    change('change', { filtersActive: false, count: 10, ...SETTLED })
    expect(message()).toBe('장소 10곳')
  })

  it('초기화는 L-06 뒤에 L-07a를 이어 읽힌다', () => {
    const { message, change } = setup({ filtersActive: true, count: 2, ...SETTLED })
    change('reset', { filtersActive: false, count: 12, ...SETTLED })
    expect(message()).toBe('필터를 모두 껐어요. 장소 12곳')
  })

  it('새 조회가 생기면(반려동물) 조회가 끝난 결과로 읽히고, 그 뒤 지도 이동은 읽히지 않는다', () => {
    const { update, message, change } = setup({ filtersActive: false, count: 10, ...SETTLED })
    change('change', { filtersActive: true, count: undefined, settled: false, isError: false })
    expect(message()).toBe('')
    update({ filtersActive: true, count: 6, ...SETTLED })
    expect(message()).toBe('조건에 맞는 장소 6곳')
    update({ filtersActive: true, count: 9, ...SETTLED })
    expect(message()).toBe('조건에 맞는 장소 6곳')
  })

  it('조회가 실패하면 결과 수를 읽히지 않고, 다음 성공에도 읽히지 않는다', () => {
    const { update, message, change } = setup({ filtersActive: false, count: 10, ...SETTLED })
    change('change', { filtersActive: true, count: undefined, settled: false, isError: false })
    update({ filtersActive: true, count: undefined, settled: true, isError: true })
    expect(message()).toBe('')
    update({ filtersActive: true, count: 5, ...SETTLED })
    expect(message()).toBe('')
  })

  it('같은 문장이 이어져도 끝의 보이지 않는 문자를 번갈아 붙여 내용이 바뀐다(다시 읽히게)', () => {
    const { message, change } = setup({ filtersActive: false, count: 10, ...SETTLED })
    change('change', { filtersActive: true, count: 0, ...SETTLED })
    const first = message()
    change('change', { filtersActive: true, count: 0, ...SETTLED })
    const second = message()
    change('change', { filtersActive: true, count: 0, ...SETTLED })
    const third = message()
    expect([first, second, third].map((m) => m.trim())).toEqual(Array(3).fill('조건에 맞는 장소가 없어요.'))
    expect(second).not.toBe(first)
    expect(third).not.toBe(second)
    expect(second).toBe('조건에 맞는 장소가 없어요.\u00A0')
  })
})
