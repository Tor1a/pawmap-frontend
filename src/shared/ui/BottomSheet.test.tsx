import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, type Ref, useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setViewportMatches } from '../../test/media'
import { spyScrollIntoView } from '../../test/scrollIntoView'
import { BottomSheet, type BottomSheetHandle, type BottomSheetProps, SHEET_FOCUS_SCROLL_DELAY_MS, SHEET_SETTLE_FALLBACK_MS, type SheetStop, type StopTops } from './BottomSheet'

const TOPS: StopTops = { peek: 620, mid: 273, full: 100 }
const ALL: readonly SheetStop[] = ['peek', 'mid', 'full']
const DETAIL: readonly SheetStop[] = ['mid', 'full']

type Overrides = Partial<Omit<BottomSheetProps, 'bodyRef' | 'children' | 'head'>>

/** 부모 역할: 스크롤 상자(.sidebar__body)와 그 ref를 가진다. onRequestStop을 받아 그대로 stop에 반영하지는 않는다(호출만 본다). */
function Sheet(props: Overrides & { sheetRef?: Ref<BottomSheetHandle> }) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const { sheetRef, ...rest } = props
  return (
    <BottomSheet
      enabled
      stop="mid"
      allowed={ALL}
      stopTops={TOPS}
      onRequestStop={() => {}}
      onDragStart={() => {}}
      onSettle={() => {}}
      head={<p data-testid="head">결과 줄</p>}
      handleLabel="목록 높이 조절, 지금 반쯤 펼침"
      bodyRef={bodyRef}
      raiseOnInputFocus
      keyboardInsetVar={false}
      ref={sheetRef}
      {...rest}
    >
      <div ref={bodyRef} className="sidebar__body" data-testid="body">
        <input data-testid="text" aria-label="메모" />
        <input data-testid="check" type="checkbox" aria-label="맞는 곳만" />
        <button type="button">카드</button>
      </div>
    </BottomSheet>
  )
}

const root = (container: HTMLElement) => container.firstElementChild as HTMLElement
const handle = () => screen.queryByRole('button', { name: /높이 조절/ })

function transitionEnd(el: Element, propertyName = 'transform') {
  const ev = new Event('transitionend', { bubbles: true })
  Object.defineProperty(ev, 'propertyName', { value: propertyName })
  act(() => {
    el.dispatchEvent(ev)
  })
}

function touch(el: Element, type: 'touchstart' | 'touchmove' | 'touchend', y = 0) {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(ev, 'touches', { value: type === 'touchend' ? [] : [{ clientX: 0, clientY: y }] })
  act(() => {
    el.dispatchEvent(ev)
  })
}

afterEach(() => {
  vi.useRealTimers()
})

describe('BottomSheet — 켜짐(모바일)', () => {
  it('윗선을 top(올림 윗선)과 translateY(단계 윗선 − 올림 윗선)로만 그린다', () => {
    const { container, rerender } = render(<Sheet stop="mid" />)
    const sheet = root(container)
    expect(sheet).toHaveClass('sheet', 'sheet--on')
    expect(sheet).not.toHaveClass('sheet--off')
    expect(sheet).toHaveAttribute('data-sheet-stop', 'mid')
    expect(sheet.style.top).toBe('100px')
    expect(sheet.style.getPropertyValue('--sheet-y')).toBe('173px')

    rerender(<Sheet stop="peek" />)
    expect(sheet.style.getPropertyValue('--sheet-y')).toBe('520px')
    rerender(<Sheet stop="peek" stopTops={{ ...TOPS, peek: 580 }} />)
    expect(sheet.style.getPropertyValue('--sheet-y')).toBe('480px')
  })

  it('손잡이는 받은 이름의 버튼이고 머리·본문을 그린다', () => {
    render(<Sheet handleLabel="목록 높이 조절, 지금 접힘" />)
    expect(screen.getByRole('button', { name: '목록 높이 조절, 지금 접힘' })).toBeInTheDocument()
    expect(screen.getByTestId('head')).toBeInTheDocument()
    expect(screen.getByTestId('body')).toBeInTheDocument()
  })

  it.each([
    ['peek', ALL, 'mid'],
    ['mid', ALL, 'full'],
    ['full', ALL, 'mid'],
    ['full', DETAIL, 'mid'],
    ['mid', DETAIL, 'full'],
  ] as const)('손잡이 누르기: %s(%j) → %s', async (stop, allowed, next) => {
    const onRequestStop = vi.fn()
    render(<Sheet stop={stop} allowed={allowed} onRequestStop={onRequestStop} />)
    await userEvent.click(handle()!)
    expect(onRequestStop).toHaveBeenCalledExactlyOnceWith(next, 'handle')
  })

  it('Enter·Space로도 순환한다', async () => {
    const onRequestStop = vi.fn()
    render(<Sheet stop="mid" onRequestStop={onRequestStop} />)
    handle()!.focus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard(' ')
    expect(onRequestStop.mock.calls).toEqual([
      ['full', 'handle'],
      ['full', 'handle'],
    ])
  })

  it('↑↓ 키는 허용 단계 안에서 한 단계, 끝이면 부르지 않는다', async () => {
    const onRequestStop = vi.fn()
    const { rerender } = render(<Sheet stop="mid" onRequestStop={onRequestStop} />)
    handle()!.focus()
    await userEvent.keyboard('{ArrowUp}')
    await userEvent.keyboard('{ArrowDown}')
    expect(onRequestStop.mock.calls).toEqual([
      ['full', 'key'],
      ['peek', 'key'],
    ])

    onRequestStop.mockClear()
    rerender(<Sheet stop="mid" allowed={DETAIL} onRequestStop={onRequestStop} />)
    await userEvent.keyboard('{ArrowDown}')
    expect(onRequestStop).not.toHaveBeenCalled()
    rerender(<Sheet stop="full" allowed={ALL} onRequestStop={onRequestStop} />)
    await userEvent.keyboard('{ArrowUp}')
    expect(onRequestStop).not.toHaveBeenCalled()
  })

  it('허용 단계가 하나면 손잡이 줄을 그리지 않는다(제보 고정 단계)', () => {
    const { container, rerender } = render(<Sheet stop="peek" allowed={['peek']} />)
    expect(handle()).toBeNull()
    expect(container.querySelector('.sheet__handle-row')).toBeNull()
    rerender(<Sheet stop="full" allowed={['full']} />)
    expect(handle()).toBeNull()
  })

  it('목록 상자: 올림이 아니면 locked, 올림이면 scroll. 올림에서 내려가면 맨 위로', () => {
    const { rerender } = render(<Sheet stop="mid" />)
    const body = screen.getByTestId('body')
    expect(body).toHaveAttribute('data-sheet-body', 'locked')
    expect(body).toHaveClass('sidebar__body') // 스크롤 상자는 부모의 상자 그대로

    rerender(<Sheet stop="full" />)
    expect(body).toHaveAttribute('data-sheet-body', 'scroll')
    body.scrollTop = 240
    rerender(<Sheet stop="mid" />)
    expect(body).toHaveAttribute('data-sheet-body', 'locked')
    expect(body.scrollTop).toBe(0)
  })

  it('끄는 동안 data-dragging을 달고 시트가 손가락을 따라간다. 놓으면 onRequestStop(…, drag)', () => {
    const onRequestStop = vi.fn()
    const onDragStart = vi.fn()
    const { container } = render(<Sheet stop="mid" onRequestStop={onRequestStop} onDragStart={onDragStart} />)
    const sheet = root(container)
    const h = handle()!
    touch(h, 'touchstart', 300)
    touch(h, 'touchmove', 310)
    expect(onDragStart).toHaveBeenCalledTimes(1)
    expect(sheet).toHaveAttribute('data-dragging')
    touch(h, 'touchmove', 330)
    expect(sheet.style.getPropertyValue('--sheet-y')).toBe('193px')
    touch(h, 'touchend')
    expect(sheet).not.toHaveAttribute('data-dragging')
    // 놓은 단계는 실제 시간 속도에 따라 달라지므로(판정은 useSheetDrag·sheetSnap 테스트) 호출 원인만 본다
    expect(onRequestStop).toHaveBeenCalledTimes(1)
    expect(['drag', 'fling']).toContain(onRequestStop.mock.calls[0][1])
  })
})

describe('BottomSheet — onSettle', () => {
  it('단계가 바뀌면 시트의 transform transitionend 뒤 한 번 부른다(자식·다른 속성은 무시)', () => {
    const onSettle = vi.fn()
    const { container, rerender } = render(<Sheet stop="mid" onSettle={onSettle} />)
    expect(onSettle).not.toHaveBeenCalled() // 처음 그릴 때는 부르지 않는다

    rerender(<Sheet stop="full" onSettle={onSettle} />)
    expect(onSettle).not.toHaveBeenCalled()
    transitionEnd(screen.getByTestId('body'))
    transitionEnd(root(container), 'opacity')
    expect(onSettle).not.toHaveBeenCalled()
    transitionEnd(root(container))
    expect(onSettle).toHaveBeenCalledExactlyOnceWith('full')
    transitionEnd(root(container))
    expect(onSettle).toHaveBeenCalledTimes(1)
  })

  it('transitionend가 오지 않으면 320ms 뒤 멈춘 것으로 본다', () => {
    vi.useFakeTimers()
    const onSettle = vi.fn()
    const { rerender } = render(<Sheet stop="mid" onSettle={onSettle} />)
    rerender(<Sheet stop="peek" onSettle={onSettle} />)
    act(() => vi.advanceTimersByTime(SHEET_SETTLE_FALLBACK_MS - 1))
    expect(onSettle).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(onSettle).toHaveBeenCalledExactlyOnceWith('peek')
  })

  it('움직이는 중 단계가 또 바뀌면 마지막 단계로 한 번만 부른다', () => {
    vi.useFakeTimers()
    const onSettle = vi.fn()
    const { rerender } = render(<Sheet stop="mid" onSettle={onSettle} />)
    rerender(<Sheet stop="full" onSettle={onSettle} />)
    act(() => vi.advanceTimersByTime(100))
    rerender(<Sheet stop="peek" onSettle={onSettle} />)
    act(() => vi.advanceTimersByTime(SHEET_SETTLE_FALLBACK_MS))
    expect(onSettle).toHaveBeenCalledExactlyOnceWith('peek')
  })

  it('움직임 줄이기 설정이면 바로 부른다', () => {
    setViewportMatches((q) => q === '(prefers-reduced-motion: reduce)')
    const onSettle = vi.fn()
    const { rerender } = render(<Sheet stop="mid" onSettle={onSettle} />)
    rerender(<Sheet stop="full" onSettle={onSettle} />)
    expect(onSettle).toHaveBeenCalledExactlyOnceWith('full')
  })

  it('끌기가 끝나면 단계가 그대로여도 한 번 부른다(부모가 끄는 중 표시를 끌 수 있게)', () => {
    vi.useFakeTimers()
    const onSettle = vi.fn()
    render(<Sheet stop="mid" onSettle={onSettle} />)
    const h = handle()!
    touch(h, 'touchstart', 300)
    touch(h, 'touchmove', 310)
    touch(h, 'touchmove', 320)
    touch(h, 'touchend')
    act(() => vi.advanceTimersByTime(SHEET_SETTLE_FALLBACK_MS))
    expect(onSettle).toHaveBeenCalledExactlyOnceWith('mid')
  })

  it('부모가 놓기 요청을 받아 단계를 바꾸면 그 단계로 한 번 부른다', () => {
    vi.useFakeTimers()
    const onSettle = vi.fn()
    function Controlled() {
      const [stop, setStop] = useState<SheetStop>('mid')
      return <Sheet stop={stop} onRequestStop={(next) => setStop(next)} onSettle={onSettle} />
    }
    render(<Controlled />)
    const h = handle()!
    touch(h, 'touchstart', 300)
    touch(h, 'touchmove', 290)
    touch(h, 'touchmove', 100) // 시트 윗선 83 → 올림
    touch(h, 'touchend')
    act(() => vi.advanceTimersByTime(SHEET_SETTLE_FALLBACK_MS))
    expect(onSettle).toHaveBeenCalledExactlyOnceWith('full')
  })

  it('꺼져 있으면(데스크톱) 부르지 않는다', () => {
    vi.useFakeTimers()
    const onSettle = vi.fn()
    const { rerender } = render(<Sheet enabled={false} stop="mid" onSettle={onSettle} />)
    rerender(<Sheet enabled={false} stop="full" onSettle={onSettle} />)
    act(() => vi.advanceTimersByTime(SHEET_SETTLE_FALLBACK_MS * 2))
    expect(onSettle).not.toHaveBeenCalled()
  })
})

describe('BottomSheet — 꺼짐(데스크톱, enabled=false)', () => {
  it('감싸개는 sheet--off(display: contents)이고 손잡이·변환·단계 표시가 없다', () => {
    const { container } = render(<Sheet enabled={false} stop="mid" />)
    const sheet = root(container)
    expect(sheet).toHaveClass('sheet', 'sheet--off')
    expect(sheet).not.toHaveClass('sheet--on')
    expect(sheet.getAttribute('style')).toBeNull()
    expect(sheet).not.toHaveAttribute('data-sheet-stop')
    expect(handle()).toBeNull()
    // 시트가 만드는 감싸개(머리·본문)는 모두 sheet--off 바로 아래에 있고 역할이 없다
    const wrappers = Array.from(sheet.children) as HTMLElement[]
    expect(wrappers.map((el) => el.className)).toEqual(['sheet__head', 'sheet__content'])
    for (const el of [sheet, ...wrappers]) expect(el).not.toHaveAttribute('role')
  })

  it('스크롤 ref가 가리키는 상자는 부모의 상자 그대로이고 sheet--off가 아니며 시트 표시가 없다', () => {
    render(<Sheet enabled={false} />)
    const body = screen.getByTestId('body')
    expect(body.className).toBe('sidebar__body')
    expect(body).not.toHaveAttribute('data-sheet-body')
  })

  it('모바일 ↔ 데스크톱을 오가도 머리·본문 요소가 다시 마운트되지 않는다(입력 값 유지)', async () => {
    const { rerender } = render(<Sheet enabled />)
    const input = screen.getByTestId('text') as HTMLInputElement
    const head = screen.getByTestId('head')
    await userEvent.type(input, '메모')
    rerender(<Sheet enabled={false} />)
    expect(screen.getByTestId('text')).toBe(input)
    expect(screen.getByTestId('head')).toBe(head)
    expect(input.value).toBe('메모')
    expect(screen.getByTestId('body')).not.toHaveAttribute('data-sheet-body')
    rerender(<Sheet enabled />)
    expect(screen.getByTestId('text')).toBe(input)
    expect(screen.getByTestId('body')).toHaveAttribute('data-sheet-body', 'locked')
  })

  it('입력 포커스로 단계를 바꾸지 않는다', () => {
    const onRequestStop = vi.fn()
    render(<Sheet enabled={false} onRequestStop={onRequestStop} />)
    act(() => screen.getByTestId('text').focus())
    expect(onRequestStop).not.toHaveBeenCalled()
  })
})

describe('BottomSheet — 입력 포커스 올림', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  it('글자 칸 focusin → 올림 요청, 320ms 뒤 그 칸을 가운데로', () => {
    const scrollIntoView = spyScrollIntoView()
    const onRequestStop = vi.fn()
    render(<Sheet stop="mid" onRequestStop={onRequestStop} />)
    const input = screen.getByTestId('text')
    act(() => input.focus())
    expect(onRequestStop).toHaveBeenCalledExactlyOnceWith('full', 'focus')
    act(() => vi.advanceTimersByTime(SHEET_FOCUS_SCROLL_DELAY_MS - 1))
    expect(scrollIntoView).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'center' })
    expect(scrollIntoView.mock.contexts[0]).toBe(input)
  })

  it('이미 올림이면 요청하지 않고 칸만 보이게 한다', () => {
    const scrollIntoView = spyScrollIntoView()
    const onRequestStop = vi.fn()
    render(<Sheet stop="full" onRequestStop={onRequestStop} />)
    act(() => screen.getByTestId('text').focus())
    act(() => vi.advanceTimersByTime(SHEET_FOCUS_SCROLL_DELAY_MS))
    expect(onRequestStop).not.toHaveBeenCalled()
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('체크 상자 같은 글자 칸이 아닌 입력은 올리지 않는다', () => {
    const onRequestStop = vi.fn()
    render(<Sheet stop="mid" onRequestStop={onRequestStop} />)
    act(() => screen.getByTestId('check').focus())
    expect(onRequestStop).not.toHaveBeenCalled()
  })

  it('올림이 허용되지 않은 고정 단계(제보 위치 고르기)는 단계를 요청하지 않는다', () => {
    const onRequestStop = vi.fn()
    render(<Sheet stop="peek" allowed={['peek']} onRequestStop={onRequestStop} />)
    act(() => screen.getByTestId('text').focus())
    expect(onRequestStop).not.toHaveBeenCalled()
  })

  it('raiseOnInputFocus=false면 아무 일도 하지 않는다', () => {
    const scrollIntoView = spyScrollIntoView()
    const onRequestStop = vi.fn()
    render(<Sheet stop="mid" raiseOnInputFocus={false} onRequestStop={onRequestStop} />)
    act(() => screen.getByTestId('text').focus())
    act(() => vi.advanceTimersByTime(SHEET_FOCUS_SCROLL_DELAY_MS))
    expect(onRequestStop).not.toHaveBeenCalled()
    expect(scrollIntoView).not.toHaveBeenCalled()
  })

  it('320ms 전에 언마운트되면 스크롤하지 않는다', () => {
    const scrollIntoView = spyScrollIntoView()
    const { unmount } = render(<Sheet stop="mid" />)
    act(() => screen.getByTestId('text').focus())
    unmount()
    act(() => vi.advanceTimersByTime(SHEET_FOCUS_SCROLL_DELAY_MS))
    expect(scrollIntoView).not.toHaveBeenCalled()
  })
})

describe('BottomSheet — 키보드 높이·문서 스크롤', () => {
  let original: VisualViewport | null
  beforeEach(() => {
    original = window.visualViewport
  })
  afterEach(() => {
    Object.defineProperty(window, 'visualViewport', { value: original, configurable: true })
  })

  it('keyboardInsetVar면 innerHeight − vv.height − vv.offsetTop을 --sheet-kb-inset으로', () => {
    const vv = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0 })
    Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
    const { container } = render(<Sheet keyboardInsetVar />)
    const sheet = root(container)
    expect(sheet.style.getPropertyValue('--sheet-kb-inset')).toBe('0px')
    vv.height = window.innerHeight - 300
    act(() => {
      vv.dispatchEvent(new Event('resize'))
    })
    expect(sheet.style.getPropertyValue('--sheet-kb-inset')).toBe('300px')
  })

  it('keyboardInsetVar=false면 변수를 두지 않는다', () => {
    const { container } = render(<Sheet keyboardInsetVar={false} />)
    expect(root(container).style.getPropertyValue('--sheet-kb-inset')).toBe('')
  })

  it('켜져 있는 동안 문서가 밀려 올라가면 맨 위로 되돌린다', () => {
    const scrollTo = vi.fn()
    const originalScrollTo = window.scrollTo
    window.scrollTo = scrollTo as typeof window.scrollTo
    const { rerender } = render(<Sheet />)
    Object.defineProperty(window, 'scrollY', { value: 120, configurable: true })
    act(() => {
      window.dispatchEvent(new Event('scroll'))
    })
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0)

    rerender(<Sheet enabled={false} />)
    act(() => {
      window.dispatchEvent(new Event('scroll'))
    })
    expect(scrollTo).toHaveBeenCalledTimes(1)
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    window.scrollTo = originalScrollTo
  })
})

describe('BottomSheet — ref 손잡이 startDragFrom', () => {
  const setPointerCapture = vi.fn()
  beforeEach(() => {
    setPointerCapture.mockClear()
    Object.assign(HTMLElement.prototype, { setPointerCapture, hasPointerCapture: () => false, releasePointerCapture: () => {} })
  })
  afterEach(() => {
    for (const key of ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture']) Reflect.deleteProperty(HTMLElement.prototype, key)
  })

  it('시트 요소에 포인터를 잡는다', () => {
    const ref = createRef<BottomSheetHandle>()
    const { container } = render(<Sheet stop="full" sheetRef={ref} />)
    act(() => ref.current!.startDragFrom(new PointerEvent('pointerdown', { pointerId: 9, clientX: 0, clientY: 90 })))
    expect(setPointerCapture).toHaveBeenCalledExactlyOnceWith(9)
    expect(setPointerCapture.mock.contexts[0]).toBe(root(container))
  })

  it('허용 단계가 하나면 끌기를 시작하지 않는다', () => {
    const ref = createRef<BottomSheetHandle>()
    const onDragStart = vi.fn()
    const { container } = render(<Sheet stop="full" allowed={['full']} sheetRef={ref} onDragStart={onDragStart} />)
    act(() => ref.current!.startDragFrom(new PointerEvent('pointerdown', { pointerId: 9, clientX: 0, clientY: 90 })))
    const move = new PointerEvent('pointermove', { pointerId: 9, clientX: 0, clientY: 400, bubbles: true })
    act(() => {
      root(container).dispatchEvent(move)
    })
    expect(setPointerCapture).not.toHaveBeenCalled()
    expect(onDragStart).not.toHaveBeenCalled()
  })
})
