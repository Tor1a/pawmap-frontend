import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { nextFilterChange, useFilterAnnouncement, widenOutcome, type FilterAnnouncementInput } from './useFilterAnnouncement'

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

describe('useFilterAnnouncement 넓힌 뒤 알림(W-1~W-3, 설계 v2 8.4)', () => {
  it('W-1: 필터 켬이면 "지도를 넓혔어요. 조건에 맞는 장소 N곳", 꺼짐이면 "지도를 넓혔어요. 장소 N곳"', () => {
    const on = setup({ filtersActive: true, count: 0, ...SETTLED })
    on.update({ filtersActive: true, count: 3, ...SETTLED, widen: { seq: 1, count: 3, capped: false } })
    expect(on.message()).toBe('지도를 넓혔어요. 조건에 맞는 장소 3곳')
    const off = setup({ filtersActive: false, count: 0, ...SETTLED })
    off.update({ filtersActive: false, count: 7, ...SETTLED, widen: { seq: 1, count: 7, capped: false } })
    expect(off.message()).toBe('지도를 넓혔어요. 장소 7곳')
  })

  it('W-2: 0곳이고 상한이 아니면 "지도를 넓혔어요. 조건에 맞는 장소가 없어요."', () => {
    const { update, message } = setup({ filtersActive: true, count: 0, ...SETTLED })
    update({ filtersActive: true, count: 0, ...SETTLED, widen: { seq: 1, count: 0, capped: false } })
    expect(message()).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요.')
  })

  it('W-3: 0곳이고 상한이면 끝에 "더 넓게는 찾을 수 없어요."를 붙인다', () => {
    const { update, message } = setup({ filtersActive: true, count: 0, ...SETTLED })
    update({ filtersActive: true, count: 0, ...SETTLED, widen: { seq: 1, count: 0, capped: true } })
    expect(message()).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요. 더 넓게는 찾을 수 없어요.')
  })

  it('상한이어도 1곳 이상이면 W-1만 읽힌다(상한 문장 없음)', () => {
    const { update, message } = setup({ filtersActive: true, count: 0, ...SETTLED })
    update({ filtersActive: true, count: 2, ...SETTLED, widen: { seq: 1, count: 2, capped: true } })
    expect(message()).toBe('지도를 넓혔어요. 조건에 맞는 장소 2곳')
  })

  it('같은 W 문장이 두 번이면 보이지 않는 문자를 붙여 다시 읽힌다', () => {
    const { update, message } = setup({ filtersActive: true, count: 0, ...SETTLED })
    update({ filtersActive: true, count: 0, ...SETTLED, widen: { seq: 1, count: 0, capped: false } })
    const first = message()
    update({ filtersActive: true, count: 0, ...SETTLED, widen: { seq: 2, count: 0, capped: false } })
    const second = message()
    expect(first).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요.')
    expect(second).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요.\u00A0')
  })

  it('widen 신호 없이 조회만 바뀌면(같은 seq 포함) 문장은 그대로다', () => {
    const { update, message } = setup({ filtersActive: true, count: 0, ...SETTLED })
    const widen = { seq: 1, count: 0, capped: false }
    update({ filtersActive: true, count: 0, ...SETTLED, widen })
    update({ filtersActive: true, count: 5, ...SETTLED, widen })
    update({ filtersActive: true, count: 4, ...SETTLED, widen: null })
    expect(message()).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요.')
  })
})

describe('widenOutcome 넓힌 뒤 포커스 자리(설계 v2 1.5 표)', () => {
  it('F-4 조회 오류: 목록 영역, 알림 없음', () => {
    expect(widenOutcome({ isError: true, count: 0, capped: false, hasZoomer: true })).toEqual({ focus: 'list', announce: false })
  })

  it('F-1 1곳 이상: 첫 카드, 상한이어도 같다', () => {
    expect(widenOutcome({ isError: false, count: 3, capped: false, hasZoomer: true })).toEqual({ focus: 'top', announce: true })
    expect(widenOutcome({ isError: false, count: 3, capped: true, hasZoomer: false })).toEqual({ focus: 'top', announce: true })
  })

  it('F-2 0곳, 상한 아님, 처리기 있음: [지도 넓게 보기]', () => {
    expect(widenOutcome({ isError: false, count: 0, capped: false, hasZoomer: true })).toEqual({ focus: 'widen', announce: true })
  })

  it('A19 F-2b 0곳, 상한 아님, 처리기 없음: 목록 영역, 알림은 W-2(상한 아님이라 W-3 아님)', () => {
    const outcome = widenOutcome({ isError: false, count: 0, capped: false, hasZoomer: false })
    expect(outcome).toEqual({ focus: 'list', announce: true })
    // 알림 문장은 capped 값을 그대로 넘겨 만든다. 상한이 아니므로 W-2다
    const { update, message } = setup({ filtersActive: true, count: 0, ...SETTLED })
    update({ filtersActive: true, count: 0, ...SETTLED, widen: { seq: 1, count: 0, capped: false } })
    expect(message()).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요.')
  })

  it('F-3 0곳, 상한: 처리기 유무와 상관없이 목록 영역', () => {
    expect(widenOutcome({ isError: false, count: 0, capped: true, hasZoomer: true })).toEqual({ focus: 'list', announce: true })
    expect(widenOutcome({ isError: false, count: 0, capped: true, hasZoomer: false })).toEqual({ focus: 'list', announce: true })
  })
})
