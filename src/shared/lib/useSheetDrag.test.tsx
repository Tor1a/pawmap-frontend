import { act, render, screen } from '@testing-library/react'
import { useEffect, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SheetStop, StopTops } from './sheetSnap'
import { isTextEntry, type SheetDrag, useSheetDrag } from './useSheetDrag'

// 360×780 값(설계 v3 4.3): peek 620 / mid 273 / full 100
const TOPS: StopTops = { peek: 620, mid: 273, full: 100 }
const ALL: readonly SheetStop[] = ['peek', 'mid', 'full']

let clock = 0
const now = () => clock
let api: SheetDrag

interface HarnessProps {
  stop?: SheetStop
  allowed?: readonly SheetStop[]
  enabled?: boolean
  onDragStart?: () => void
  onRelease?: (next: SheetStop, cause: 'drag' | 'fling') => void
  onCard?: () => void
  onHandle?: () => void
}

function Harness({ stop = 'mid', allowed = ALL, enabled = true, onDragStart = () => {}, onRelease = () => {}, onCard, onHandle }: HarnessProps) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const drag = useSheetDrag({ enabled, sheetRef, bodyRef, stop, allowed, stopTops: TOPS, onDragStart, onRelease, now })
  useEffect(() => {
    api = drag
  })
  return (
    <div ref={sheetRef} data-testid="sheet" data-y={drag.dragY ?? 'none'}>
      <button type="button" data-testid="handle" onClick={onHandle}>
        손잡이
      </button>
      <div data-sheet-zone="pan-x" data-testid="chips">
        <button type="button">칩</button>
      </div>
      <div ref={bodyRef} data-testid="body">
        <button type="button" data-testid="card" onClick={onCard}>
          카드
        </button>
        <input data-testid="text" />
      </div>
    </div>
  )
}

/** 터치 이벤트 대역. 훅은 touches[0]의 좌표만 읽는다. */
function touch(el: Element, type: 'touchstart' | 'touchmove' | 'touchend' | 'touchcancel', x = 0, y = 0, fingers = 1) {
  const ev = new Event(type, { bubbles: true, cancelable: true })
  const list = type === 'touchend' || type === 'touchcancel' ? [] : Array.from({ length: fingers }, () => ({ clientX: x, clientY: y }))
  Object.defineProperty(ev, 'touches', { value: list })
  act(() => {
    el.dispatchEvent(ev)
  })
  return ev
}

function pointer(target: EventTarget, type: string, init: PointerEventInit) {
  const ev = new PointerEvent(type, { bubbles: true, cancelable: true, ...init })
  act(() => {
    target.dispatchEvent(ev)
  })
  return ev
}

/** 시간 t(ms)에 y로 움직인다 */
function moveAt(el: Element, t: number, y: number, x = 0) {
  clock = t
  return touch(el, 'touchmove', x, y)
}

const sheetY = () => screen.getByTestId('sheet').getAttribute('data-y')
const nextTick = () => act(() => new Promise((r) => setTimeout(r, 0)))

beforeEach(() => {
  clock = 0
})

describe('useSheetDrag — 동작 종류 결정(6px)', () => {
  it('6px 안의 움직임은 끌기가 아니고, 넘는 순간 한 번 끌기로 정한다', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')

    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 406)
    expect(onDragStart).not.toHaveBeenCalled()
    expect(sheetY()).toBe('none')

    moveAt(handle, 20, 410)
    expect(onDragStart).toHaveBeenCalledTimes(1)
    // 끌기로 정한 자리(410)에서 바로 따라오므로 아직 그대로
    expect(sheetY()).toBe('273')

    moveAt(handle, 30, 360)
    expect(sheetY()).toBe('223')
    moveAt(handle, 40, 300)
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('판정 거리는 인자로 바꿀 수 있다(폰 확인 P2)', () => {
    const onDragStart = vi.fn()
    function Slop() {
      const sheetRef = useRef<HTMLDivElement>(null)
      const bodyRef = useRef<HTMLDivElement>(null)
      useSheetDrag({ enabled: true, sheetRef, bodyRef, stop: 'mid', allowed: ALL, stopTops: TOPS, onDragStart, onRelease: () => {}, dragSlop: 12, now })
      return (
        <div ref={sheetRef} data-testid="slop">
          <div ref={bodyRef} />
        </div>
      )
    }
    render(<Slop />)
    const el = screen.getByTestId('slop')
    touch(el, 'touchstart', 0, 400)
    moveAt(el, 10, 410)
    expect(onDragStart).not.toHaveBeenCalled()
    moveAt(el, 20, 413)
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })
})

describe('useSheetDrag — 놓기', () => {
  it('천천히 놓으면 가장 가까운 단계, 원인 drag', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 0, 410)
    moveAt(handle, 500, 300) // 위로 110px, 느리게
    moveAt(handle, 1000, 250) // 시트 윗선 113
    touch(handle, 'touchend')
    expect(onRelease).toHaveBeenCalledWith('full', 'drag')
    expect(sheetY()).toBe('none')
  })

  it('최근 100ms 속도가 0.5px/ms 이상이면 끌던 방향의 다음 단계, 원인 fling', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 0, 410)
    moveAt(handle, 50, 380)
    moveAt(handle, 100, 350) // 60px / 100ms = 0.6px/ms 위로, 시트 윗선 213(중간에 더 가까움)
    touch(handle, 'touchend')
    expect(onRelease).toHaveBeenCalledWith('full', 'fling')
  })

  it('아래로 던지면 다음 낮은 단계', () => {
    const onRelease = vi.fn()
    render(<Harness stop="full" onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 120)
    moveAt(handle, 0, 130)
    moveAt(handle, 80, 190) // 0.75px/ms 아래로, 시트 윗선 160
    touch(handle, 'touchend')
    expect(onRelease).toHaveBeenCalledWith('mid', 'fling')
  })

  it('끝 단계를 넘어 끌면 저항한다', () => {
    render(<Harness stop="full" />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 120)
    moveAt(handle, 0, 110)
    moveAt(handle, 10, 60) // 50px 더 위로 → 100 − 50 × 0.3
    expect(sheetY()).toBe('85')
  })

  it('touchcancel도 놓기로 처리한다', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 0, 410)
    moveAt(handle, 1000, 420)
    touch(handle, 'touchcancel')
    expect(onRelease).toHaveBeenCalledWith('mid', 'drag')
  })

  it('끌지 않고 뗀 손은 놓기를 알리지 않는다', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 403)
    touch(handle, 'touchend')
    expect(onRelease).not.toHaveBeenCalled()
  })

  it('두 번째 손가락이 닿으면 이번 동작을 끝낸다', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 0, 410)
    moveAt(handle, 1000, 420)
    touch(handle, 'touchstart', 0, 420, 2)
    expect(onRelease).toHaveBeenCalledTimes(1)
    moveAt(handle, 1100, 300)
    expect(sheetY()).toBe('none')
  })
})

describe('useSheetDrag — 목록 주고받기(스파이크 ②③)', () => {
  it('중간에서 목록을 위로 밀면 시트가 올라가고 목록 스크롤(기본 동작)은 막는다', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    const card = screen.getByTestId('card')
    touch(card, 'touchstart', 0, 450)
    const ev = moveAt(card, 10, 440)
    expect(onDragStart).toHaveBeenCalledTimes(1)
    expect(ev.defaultPrevented).toBe(true)
    moveAt(card, 20, 300)
    expect(sheetY()).toBe('133') // 끌기로 정한 440에서 140px 위로: 273 − 140
  })

  it('올림 + 목록 맨 위가 아니면 아래로 당겨도 목록만 스크롤되고, 그 동작 안에서 맨 위에 닿아도 시트로 바뀌지 않는다', () => {
    const onDragStart = vi.fn()
    render(<Harness stop="full" onDragStart={onDragStart} />)
    const body = screen.getByTestId('body')
    const card = screen.getByTestId('card')
    body.scrollTop = 200
    touch(card, 'touchstart', 0, 300)
    const ev = moveAt(card, 10, 320)
    expect(ev.defaultPrevented).toBe(false)
    body.scrollTop = 0 // 브라우저가 스크롤해 맨 위에 닿음
    moveAt(card, 20, 400)
    expect(onDragStart).not.toHaveBeenCalled()
    touch(card, 'touchend')

    // 다음 동작: 맨 위에서 아래로 당기면 시트가 내려간다
    touch(card, 'touchstart', 0, 300)
    const ev2 = moveAt(card, 30, 320)
    expect(onDragStart).toHaveBeenCalledTimes(1)
    expect(ev2.defaultPrevented).toBe(true)
  })

  it('올림 + 맨 위에서 위로 밀면 목록 스크롤', () => {
    const onDragStart = vi.fn()
    render(<Harness stop="full" onDragStart={onDragStart} />)
    const card = screen.getByTestId('card')
    touch(card, 'touchstart', 0, 300)
    const ev = moveAt(card, 10, 280)
    expect(onDragStart).not.toHaveBeenCalled()
    expect(ev.defaultPrevented).toBe(false)
  })
})

describe('useSheetDrag — 칩 줄·입력 칸', () => {
  it('칩 줄을 가로로 밀면 끌기가 아니고, 세로로 밀면 끌기', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    const chips = screen.getByTestId('chips')
    touch(chips, 'touchstart', 100, 350)
    const ev = moveAt(chips, 10, 352, 60)
    expect(ev.defaultPrevented).toBe(false)
    expect(onDragStart).not.toHaveBeenCalled()
    touch(chips, 'touchend')

    touch(chips, 'touchstart', 100, 350)
    moveAt(chips, 20, 330, 102)
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('입력 칸에서 시작한 터치는 끌기 대상이 아니다', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    const input = screen.getByTestId('text')
    touch(input, 'touchstart', 0, 500)
    moveAt(input, 10, 400)
    expect(onDragStart).not.toHaveBeenCalled()
  })

  it('isTextEntry: 글자 칸만 참(체크·라디오·버튼은 거짓)', () => {
    const make = (type: string) => Object.assign(document.createElement('input'), { type })
    expect(isTextEntry(make('text'))).toBe(true)
    expect(isTextEntry(make('number'))).toBe(true)
    expect(isTextEntry(document.createElement('textarea'))).toBe(true)
    expect(isTextEntry(make('checkbox'))).toBe(false)
    expect(isTextEntry(make('radio'))).toBe(false)
    expect(isTextEntry(document.createElement('button'))).toBe(false)
    expect(isTextEntry(null)).toBe(false)
  })
})

describe('useSheetDrag — 끈 뒤 클릭 막기', () => {
  it('끌기로 정해진 동작 뒤 한 틱 동안 시트 안 클릭(손잡이·카드)을 막고, 다음 틱에 푼다', async () => {
    const onCard = vi.fn()
    const onHandle = vi.fn()
    render(<Harness onCard={onCard} onHandle={onHandle} />)
    const card = screen.getByTestId('card')
    touch(card, 'touchstart', 0, 450)
    moveAt(card, 10, 430)
    touch(card, 'touchend')
    act(() => card.click())
    act(() => screen.getByTestId('handle').click())
    expect(onCard).not.toHaveBeenCalled()
    expect(onHandle).not.toHaveBeenCalled()

    await nextTick()
    act(() => card.click())
    expect(onCard).toHaveBeenCalledTimes(1)
  })

  it('끌지 않은 누르기의 클릭은 막지 않는다', () => {
    const onHandle = vi.fn()
    render(<Harness onHandle={onHandle} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 402)
    touch(handle, 'touchend')
    act(() => handle.click())
    expect(onHandle).toHaveBeenCalledTimes(1)
  })
})

describe('useSheetDrag — 마우스(Pointer Events)', () => {
  it('마우스로 손잡이를 끌고 놓으면 단계를 고른다', () => {
    const onRelease = vi.fn()
    const onDragStart = vi.fn()
    render(<Harness onRelease={onRelease} onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    pointer(handle, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    clock = 0
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 410 })
    expect(onDragStart).toHaveBeenCalledTimes(1)
    clock = 1000
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 900 })
    expect(sheetY()).toBe(String(620 + (273 + 490 - 620) * 0.3))
    pointer(window, 'pointerup', { pointerType: 'mouse', clientX: 0, clientY: 900 })
    expect(onRelease).toHaveBeenCalledWith('peek', 'drag')
  })

  it('터치에서 온 pointerdown은 터치 이벤트 경로에 맡기고 무시한다', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    pointer(screen.getByTestId('handle'), 'pointerdown', { pointerType: 'touch', clientX: 0, clientY: 400 })
    pointer(window, 'pointermove', { pointerType: 'touch', clientX: 0, clientY: 300 })
    expect(onDragStart).not.toHaveBeenCalled()
  })
})

describe('useSheetDrag — startDragFrom(잠금 막에서 시작한 끌기)', () => {
  const setPointerCapture = vi.fn()
  beforeEach(() => {
    setPointerCapture.mockClear()
    Object.assign(HTMLElement.prototype, { setPointerCapture, hasPointerCapture: () => false, releasePointerCapture: () => {} })
  })
  afterEach(() => {
    for (const key of ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture']) Reflect.deleteProperty(HTMLElement.prototype, key)
  })

  it('시트 요소에 포인터를 잡고, 이어지는 포인터 이동으로 끌고 놓는다', () => {
    const onRelease = vi.fn()
    const onDragStart = vi.fn()
    render(<Harness stop="full" onRelease={onRelease} onDragStart={onDragStart} />)
    const sheet = screen.getByTestId('sheet')
    const down = new PointerEvent('pointerdown', { pointerId: 7, pointerType: 'touch', clientX: 50, clientY: 90 })
    act(() => api.startDragFrom(down))
    expect(setPointerCapture).toHaveBeenCalledTimes(1)
    expect(setPointerCapture.mock.contexts[0]).toBe(sheet)
    expect(setPointerCapture).toHaveBeenCalledWith(7)

    pointer(sheet, 'pointermove', { pointerId: 7, clientX: 50, clientY: 100 })
    expect(onDragStart).toHaveBeenCalledTimes(1)
    // 다른 포인터는 무시
    pointer(sheet, 'pointermove', { pointerId: 8, clientX: 50, clientY: 700 })
    clock = 1000
    pointer(sheet, 'pointermove', { pointerId: 7, clientX: 50, clientY: 280 })
    expect(sheetY()).toBe('280')
    pointer(sheet, 'pointerup', { pointerId: 7, clientX: 50, clientY: 280 })
    expect(onRelease).toHaveBeenCalledWith('mid', 'drag')
  })

  it('누르기만 하고 움직이지 않으면 끌기가 시작되지 않는다', () => {
    const onDragStart = vi.fn()
    const onRelease = vi.fn()
    render(<Harness stop="full" onDragStart={onDragStart} onRelease={onRelease} />)
    const sheet = screen.getByTestId('sheet')
    act(() => api.startDragFrom(new PointerEvent('pointerdown', { pointerId: 3, clientX: 0, clientY: 90 })))
    pointer(sheet, 'pointerup', { pointerId: 3, clientX: 0, clientY: 90 })
    expect(onDragStart).not.toHaveBeenCalled()
    expect(onRelease).not.toHaveBeenCalled()
  })

  it('허용 단계가 하나면(제보 올림 고정) 포인터를 잡지 않고 끌기를 시작하지 않는다', () => {
    const onDragStart = vi.fn()
    render(<Harness stop="full" allowed={['full']} onDragStart={onDragStart} />)
    const sheet = screen.getByTestId('sheet')
    act(() => api.startDragFrom(new PointerEvent('pointerdown', { pointerId: 4, clientX: 0, clientY: 90 })))
    pointer(sheet, 'pointermove', { pointerId: 4, clientX: 0, clientY: 400 })
    expect(setPointerCapture).not.toHaveBeenCalled()
    expect(onDragStart).not.toHaveBeenCalled()
  })

  it('enabled=false면 아무 일도 하지 않는다', () => {
    render(<Harness stop="full" enabled={false} />)
    act(() => api.startDragFrom(new PointerEvent('pointerdown', { pointerId: 5, clientX: 0, clientY: 90 })))
    expect(setPointerCapture).not.toHaveBeenCalled()
  })
})

describe('useSheetDrag — 끌 수 없는 경우', () => {
  it('허용 단계가 하나면 손잡이·목록 어디서도 끌기가 시작되지 않는다', () => {
    const onDragStart = vi.fn()
    render(<Harness stop="peek" allowed={['peek']} onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 640)
    const ev = moveAt(handle, 10, 500)
    touch(screen.getByTestId('card'), 'touchstart', 0, 700)
    moveAt(screen.getByTestId('card'), 20, 600)
    pointer(handle, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 640 })
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 400 })
    expect(onDragStart).not.toHaveBeenCalled()
    expect(ev.defaultPrevented).toBe(false)
  })

  it('enabled=false(데스크톱)면 터치·마우스 모두 무시한다', () => {
    const onDragStart = vi.fn()
    render(<Harness enabled={false} onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 300)
    pointer(handle, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 300 })
    expect(onDragStart).not.toHaveBeenCalled()
  })
})
