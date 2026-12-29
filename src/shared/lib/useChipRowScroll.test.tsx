import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { setMobileViewport } from '../../test/media'
import { useChipRowScroll } from './useChipRowScroll'

// jsdom에는 배치가 없다. 줄 너비·내용 너비를 고정하고 scrollLeft는 넣은 값을 그대로 돌려준다(실제 브라우저처럼 0~최대로 자르지 않음).
function Row() {
  const ref = useRef<HTMLDivElement>(null)
  useChipRowScroll(ref)
  return (
    <div ref={ref} data-testid="row">
      <button type="button">카페</button>
      <button type="button">식당</button>
      <button type="button">병원</button>
      <button type="button">숙소</button>
      <button type="button">공원</button>
    </div>
  )
}

function renderRow({ client = 300, content = 500, left = 0 } = {}) {
  render(<Row />)
  const row = screen.getByTestId('row')
  let scrollLeft = left
  Object.defineProperty(row, 'clientWidth', { configurable: true, value: client })
  Object.defineProperty(row, 'scrollWidth', { configurable: true, value: content })
  Object.defineProperty(row, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (value: number) => {
      scrollLeft = value
    },
  })
  return row
}

/** 휠 한 번. 돌려준 값은 기본 동작이 막혔는지 */
function wheel(row: HTMLElement, init: WheelEventInit) {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init })
  act(() => {
    row.dispatchEvent(event)
  })
  return event.defaultPrevented
}

afterEach(() => {
  vi.restoreAllMocks()
})

/**
 * 누름으로 온 포커스에서 브라우저가 줄을 미는 경우(다 가려진 칩 등)를 흉내 낸다. 마우스 누름 위치 유지·터치·모바일 테스트만 쓴다.
 * 키보드 포커스는 브라우저가 밀어 준다고 가정하지 않는다(BUG-W2-1: Chromium은 일부 보이는 요소를 밀지 않음). 아래 배치 흉내로 훅이 미는 것을 본다
 */
function focusWithBrowserScroll(row: HTMLElement, button: HTMLElement, scrolledTo: number) {
  row.scrollLeft = scrolledTo
  act(() => button.focus())
}

describe('useChipRowScroll 데스크톱 세로 휠 → 가로(G-1 3.1)', () => {
  it('넘치는 줄에서 아래로 굴리면 오른쪽으로, 위로 굴리면 왼쪽으로 같은 거리만큼 옮기고 바깥 스크롤을 막는다', () => {
    const row = renderRow({ left: 50 })
    expect(wheel(row, { deltaY: 40 })).toBe(true)
    expect(row.scrollLeft).toBe(90)
    expect(wheel(row, { deltaY: -30 })).toBe(true)
    expect(row.scrollLeft).toBe(60)
  })

  it('끝 가까이에서는 끝까지만 옮기고, 끝에 닿아 더 못 움직이면 막지 않고 넘긴다', () => {
    const row = renderRow({ left: 180 })
    expect(wheel(row, { deltaY: 40 })).toBe(true)
    expect(row.scrollLeft).toBe(200)
    expect(wheel(row, { deltaY: 40 })).toBe(false)
    expect(row.scrollLeft).toBe(200)

    row.scrollLeft = 0
    expect(wheel(row, { deltaY: -40 })).toBe(false)
    expect(row.scrollLeft).toBe(0)
  })

  it('넘치지 않는 줄에서는 아무것도 하지 않는다', () => {
    const row = renderRow({ client: 500, content: 500 })
    expect(wheel(row, { deltaY: 40 })).toBe(false)
    expect(row.scrollLeft).toBe(0)
  })

  it.each([
    ['가로 휠(가로 성분이 더 큼)', { deltaX: 30, deltaY: 10 }],
    ['가로·세로가 같은 휠', { deltaX: 20, deltaY: 20 }],
    ['Shift+휠', { deltaY: 40, shiftKey: true }],
    ['Ctrl+휠(확대)', { deltaY: 40, ctrlKey: true }],
  ])('%s은 브라우저 기본 그대로 둔다', (_, init) => {
    const row = renderRow({ left: 50 })
    expect(wheel(row, init)).toBe(false)
    expect(row.scrollLeft).toBe(50)
  })

  it('줄 단위 휠(deltaMode 1)은 한 줄을 16px로 옮긴다', () => {
    const row = renderRow()
    expect(wheel(row, { deltaY: 3, deltaMode: WheelEvent.DOM_DELTA_LINE })).toBe(true)
    expect(row.scrollLeft).toBe(48)
  })
})

describe('useChipRowScroll 마우스 누름 위치 유지(G-1 3.2)', () => {
  it('마우스로 칩을 누르면 포커스 직후 줄을 누르기 전 위치로 되돌린다', () => {
    const row = renderRow({ left: 40 })
    const chip = screen.getByRole('button', { name: '식당' })
    fireEvent.pointerDown(chip, { pointerType: 'mouse' })
    focusWithBrowserScroll(row, chip, 120)
    expect(row.scrollLeft).toBe(40)
    expect(chip).toHaveFocus()
  })

  it('터치로 누르면 손대지 않는다', () => {
    const row = renderRow({ left: 40 })
    const chip = screen.getByRole('button', { name: '식당' })
    fireEvent.pointerDown(chip, { pointerType: 'touch' })
    focusWithBrowserScroll(row, chip, 120)
    expect(row.scrollLeft).toBe(120)
  })
})

/**
 * 배치 흉내: 줄은 화면 왼쪽 0에서 보이는 폭 300, 칩은 폭 120에 130 간격(왼쪽 안쪽 여백 4).
 * 카페 4~124, 식당 134~254, 병원 264~384, 숙소 394~514, 공원 524~644, 내용 폭 648(최대 scrollLeft 348). 화면 위치 = 자리 - scrollLeft
 */
function layoutRow() {
  const row = renderRow({ client: 300, content: 648 })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this === row) return new DOMRect(0, 0, 300, 44)
    const index = [...row.children].indexOf(this)
    if (index >= 0) return new DOMRect(4 + index * 130 - row.scrollLeft, 4, 120, 36)
    return new DOMRect()
  })
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  onTestFinished(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })
  return { row, scrollIntoView }
}

/** 키보드 Tab·Shift+Tab: 키 입력 뒤 포커스. 브라우저 스크롤은 흉내 내지 않는다 */
function tabTo(button: HTMLElement) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' })
  act(() => button.focus())
}

describe('useChipRowScroll 데스크톱 키보드 포커스(BUG-W2-1, G-1 3.2)', () => {
  it('오른쪽으로 가려진 칩에 Tab이 오면 칩과 링 4px이 다 보이도록 그 줄만 필요한 만큼 민다(scrollIntoView 안 씀)', () => {
    const { row, scrollIntoView } = layoutRow()
    tabTo(screen.getByRole('button', { name: '병원' }))
    expect(row.scrollLeft).toBe(88)
    expect(screen.getByRole('button', { name: '병원' }).getBoundingClientRect().right + 4).toBe(300)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('왼쪽으로 가려진 칩에 Shift+Tab이 오면 칩 왼쪽 링까지 보이도록 민다', () => {
    const { row, scrollIntoView } = layoutRow()
    row.scrollLeft = 200
    tabTo(screen.getByRole('button', { name: '식당' }))
    expect(row.scrollLeft).toBe(130)
    expect(screen.getByRole('button', { name: '식당' }).getBoundingClientRect().left - 4).toBe(0)
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('다 가려진 칩은 끝까지만 민다(최대 scrollLeft로 자름)', () => {
    const { row } = layoutRow()
    tabTo(screen.getByRole('button', { name: '공원' }))
    expect(row.scrollLeft).toBe(348)
  })

  it('이미 링까지 다 보이는 칩이면 옮기지 않는다', () => {
    const { row } = layoutRow()
    row.scrollLeft = 40
    tabTo(screen.getByRole('button', { name: '식당' }))
    expect(row.scrollLeft).toBe(40)
  })

  it('링 4px 경계: 칩은 다 보여도 링이 2px 잘리면 2px만 밀고, 링 끝이 줄 끝과 같으면 옮기지 않는다', () => {
    const { row } = layoutRow()
    const clinic = screen.getByRole('button', { name: '병원' })
    row.scrollLeft = 86
    expect(clinic.getBoundingClientRect().right).toBe(298)
    tabTo(clinic)
    expect(row.scrollLeft).toBe(88)

    act(() => clinic.blur())
    tabTo(clinic)
    expect(row.scrollLeft).toBe(88)
  })

  it('누름이 아닌 코드 포커스([필터 초기화] 뒤 "카페")도 같은 규칙으로 민다', () => {
    const { row } = layoutRow()
    row.scrollLeft = 300
    act(() => screen.getByRole('button', { name: '카페' }).focus())
    expect(row.scrollLeft).toBe(0)
  })

  it('넘치지 않는 줄은 가려져 보이는 칩이라도 옮기지 않는다', () => {
    const { row } = layoutRow()
    Object.defineProperty(row, 'scrollWidth', { configurable: true, value: 300 })
    tabTo(screen.getByRole('button', { name: '병원' }))
    expect(row.scrollLeft).toBe(0)
  })

  it.each(['touch', 'pen'])('%s 누름으로 온 포커스는 손대지 않는다(누름이 끝나기 전 포커스, 손을 뗀 뒤 포커스 모두)', (pointerType) => {
    const { row } = layoutRow()
    const clinic = screen.getByRole('button', { name: '병원' })
    fireEvent.pointerDown(clinic, { pointerType })
    act(() => clinic.focus())
    expect(row.scrollLeft).toBe(0)

    act(() => clinic.blur())
    fireEvent.pointerDown(clinic, { pointerType })
    fireEvent.pointerUp(clinic, { pointerType })
    act(() => clinic.focus())
    expect(row.scrollLeft).toBe(0)
    fireEvent.click(clinic)
  })

  it('마우스 누름은 위치를 되돌린 뒤 키보드 규칙을 타지 않는다(일부 가려진 칩도 그대로)', () => {
    const { row } = layoutRow()
    const clinic = screen.getByRole('button', { name: '병원' })
    fireEvent.pointerDown(clinic, { pointerType: 'mouse' })
    act(() => clinic.focus())
    expect(row.scrollLeft).toBe(0)
  })

  it('click 없이 끝난 누름(밖에서 뗌)이 남아도 다음 키 입력이면 키보드 규칙이 다시 걸린다', () => {
    const { row } = layoutRow()
    const clinic = screen.getByRole('button', { name: '병원' })
    fireEvent.pointerDown(clinic, { pointerType: 'touch' })
    fireEvent.pointerCancel(clinic, { pointerType: 'touch' })
    tabTo(clinic)
    expect(row.scrollLeft).toBe(88)
  })
})

describe('useChipRowScroll 모바일 폭(720 이하)', () => {
  const ROW_EVENTS = ['wheel', 'pointerdown', 'pointerup', 'pointercancel', 'focusin']

  it('처음부터 모바일 폭이면 줄에 리스너를 달지 않고, 휠·누름에 손대지 않는다', () => {
    setMobileViewport()
    const add = vi.spyOn(EventTarget.prototype, 'addEventListener')
    const row = renderRow({ left: 40 })
    const onRow = add.mock.calls.filter((_, i) => add.mock.contexts[i] === row).map(([type]) => type)
    expect(onRow.filter((type) => ROW_EVENTS.includes(type))).toEqual([])

    expect(wheel(row, { deltaY: 40 })).toBe(false)
    expect(row.scrollLeft).toBe(40)
    const chip = screen.getByRole('button', { name: '식당' })
    fireEvent.pointerDown(chip, { pointerType: 'mouse' })
    focusWithBrowserScroll(row, chip, 120)
    expect(row.scrollLeft).toBe(120)
  })

  it('키보드 포커스도 손대지 않고, 누름 끝 판정용 창 리스너도 달지 않는다', () => {
    setMobileViewport()
    const add = vi.spyOn(window, 'addEventListener')
    const { row } = layoutRow()
    expect(add.mock.calls.filter(([type]) => type === 'click' || type === 'keydown')).toEqual([])
    tabTo(screen.getByRole('button', { name: '병원' }))
    expect(row.scrollLeft).toBe(0)
  })

  it('데스크톱에서 모바일 폭으로 줄이면 단 리스너를 뗀다', () => {
    const row = renderRow({ left: 40 })
    const remove = vi.spyOn(EventTarget.prototype, 'removeEventListener')
    const removeOnWindow = vi.spyOn(window, 'removeEventListener')
    act(() => setMobileViewport())
    const offRow = remove.mock.calls.filter((_, i) => remove.mock.contexts[i] === row).map(([type]) => type)
    expect([...offRow].sort()).toEqual([...ROW_EVENTS].sort())
    // 누름 끝 판정용 창 리스너(캡처)도 함께 뗀다. jsdom 창의 리스너 함수는 EventTarget.prototype을 거치지 않아 창에 따로 스파이를 둔다
    const offWindow = removeOnWindow.mock.calls
    expect(offWindow).toContainEqual(['click', expect.any(Function), true])
    expect(offWindow).toContainEqual(['keydown', expect.any(Function), true])
    expect(wheel(row, { deltaY: 40 })).toBe(false)
    expect(row.scrollLeft).toBe(40)
  })
})
