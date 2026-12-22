import { act, render, screen } from '@testing-library/react'
import { useEffect, useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SheetStop, StopTops } from './sheetSnap'
import { rubberBand } from './sheetSnap'
import { isTextEntry, SHEET_PAN_X_ZONE, type SheetDrag, useSheetDrag } from './useSheetDrag'

// 360×780 값(설계 v3 4.3): peek 620 / mid 273 / full 100
const TOPS: StopTops = { peek: 620, mid: 273, full: 100 }
const ALL: readonly SheetStop[] = ['peek', 'mid', 'full']
const DETAIL_STOPS: readonly SheetStop[] = ['mid', 'full']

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

describe('useSheetDrag — 6px 결정 경계 보강', () => {
  it('정확히 6px는 아직 끌기가 아니고 7px부터 끌기(세로)', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 406)
    moveAt(handle, 20, 394) // 반대 방향 6px도 같다
    expect(onDragStart).not.toHaveBeenCalled()
    moveAt(handle, 30, 407)
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('가로 움직임도 6px 안은 끌기가 아니고, 머리에서는 7px 넘으면 끌기', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 100, 400)
    moveAt(handle, 10, 400, 106)
    expect(onDragStart).not.toHaveBeenCalled()
    moveAt(handle, 20, 400, 107)
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('대각선으로 가로·세로 모두 6px 이하면 끌기가 아니다(거리가 아니라 축별 판정)', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 100, 400)
    moveAt(handle, 10, 406, 106)
    expect(onDragStart).not.toHaveBeenCalled()
  })

  it('머리에서는 6px 안 움직임에도 기본 동작(스크롤)을 막고, 목록에서는 막지 않는다', () => {
    render(<Harness stop="full" />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    expect(moveAt(handle, 10, 403).defaultPrevented).toBe(true)
    touch(handle, 'touchend')
    const card = screen.getByTestId('card')
    touch(card, 'touchstart', 0, 400)
    expect(moveAt(card, 20, 403).defaultPrevented).toBe(false)
  })

  it('칩 줄: 가로·세로가 같은 만큼이면 세로(끌기)로 본다, 가로가 1px라도 크면 가로', () => {
    const onDragStart = vi.fn()
    render(<Harness onDragStart={onDragStart} />)
    const chip = screen.getByTestId('chips').querySelector('button')!
    touch(chip, 'touchstart', 100, 400)
    moveAt(chip, 10, 410, 111) // dx 11 > dy 10 → 가로
    expect(onDragStart).not.toHaveBeenCalled()
    moveAt(chip, 20, 300, 111) // 가로로 정해졌으면 이후 세로로 바뀌지 않는다
    expect(onDragStart).not.toHaveBeenCalled()
    touch(chip, 'touchend')

    touch(chip, 'touchstart', 100, 400)
    moveAt(chip, 30, 410, 110) // dx 10 = dy 10 → 끌기
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('올림 목록: 맨 위(scrollTop 0)에서 아래로 7px는 시트, scrollTop 1이면 목록, 가로로만 밀면 목록', () => {
    const onDragStart = vi.fn()
    render(<Harness stop="full" onDragStart={onDragStart} />)
    const body = screen.getByTestId('body')
    const card = screen.getByTestId('card')

    touch(card, 'touchstart', 0, 300)
    moveAt(card, 10, 307)
    expect(onDragStart).toHaveBeenCalledTimes(1)
    touch(card, 'touchend')

    body.scrollTop = 1
    touch(card, 'touchstart', 0, 300)
    moveAt(card, 20, 320)
    expect(onDragStart).toHaveBeenCalledTimes(1)
    touch(card, 'touchend')

    body.scrollTop = 0
    touch(card, 'touchstart', 100, 300)
    moveAt(card, 30, 300, 130) // dy=0은 "아래로 당김"이 아니다
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('중간·내림에서는 목록 위에서도 시트가 먼저 움직인다(위·아래 모두)', () => {
    const onDragStart = vi.fn()
    const { rerender } = render(<Harness stop="mid" onDragStart={onDragStart} />)
    const card = screen.getByTestId('card')
    touch(card, 'touchstart', 0, 400)
    moveAt(card, 10, 390)
    expect(onDragStart).toHaveBeenCalledTimes(1)
    touch(card, 'touchend')
    rerender(<Harness stop="peek" onDragStart={onDragStart} />)
    touch(card, 'touchstart', 0, 640)
    moveAt(card, 20, 650)
    expect(onDragStart).toHaveBeenCalledTimes(2)
  })
})

describe('useSheetDrag — 놓는 속도 임계(0.5px/ms) 전후, 끝까지 흘려보기', () => {
  /** 중간에서 시작해 100ms 동안 dy만큼 움직이고 놓는다(dy<0: 위) */
  function releaseAfter100ms(dy: number, stop: SheetStop = 'mid', allowed: readonly SheetStop[] = ALL) {
    const onRelease = vi.fn()
    const { unmount } = render(<Harness stop={stop} allowed={allowed} onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410) // 끌기로 정함(표본 시작 y=410)
    moveAt(handle, 110, 410 + dy)
    touch(handle, 'touchend')
    unmount()
    return onRelease
  }

  it.each([
    // [움직인 거리(px/100ms), 기대 단계, 기대 원인]
    [-49, 'mid', 'drag'], // 0.49px/ms, 윗선 224 → 가까운 단계
    [-50, 'full', 'fling'], // 0.50px/ms → 던지기
    [-51, 'full', 'fling'],
    [49, 'mid', 'drag'], // 윗선 322 → 가까운 단계
    [50, 'peek', 'fling'],
  ] as const)('중간에서 %dpx / 100ms → %s (%s)', (dy, stop, cause) => {
    expect(releaseAfter100ms(dy)).toHaveBeenCalledExactlyOnceWith(stop, cause)
  })

  it('던졌다가 멈춘 채 100ms 넘게 들고 있다 놓으면 던지기가 아니다', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 20, 300)
    moveAt(handle, 300, 300)
    touch(handle, 'touchend')
    expect(onRelease).toHaveBeenCalledExactlyOnceWith('full', 'drag')
  })

  it('표본이 하나뿐(끌기 시작 직후 바로 놓음)이면 속도 0으로 가까운 단계', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    touch(handle, 'touchend')
    expect(onRelease).toHaveBeenCalledExactlyOnceWith('mid', 'drag')
  })

  it('상세(중간·올림)에서 아래로 던져도 중간, 원인은 속도 기준으로 fling', () => {
    expect(releaseAfter100ms(80, 'mid', DETAIL_STOPS)).toHaveBeenCalledExactlyOnceWith('mid', 'fling')
  })

  it('상세에서 중간 아래로 끌어 내린 채 놓으면 중간으로 돌아온다(저항 적용 위치)', () => {
    const onRelease = vi.fn()
    render(<Harness stop="mid" allowed={DETAIL_STOPS} onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 1000, 900)
    expect(sheetY()).toBe(String(273 + 490 * 0.3))
    touch(handle, 'touchend')
    expect(onRelease).toHaveBeenCalledExactlyOnceWith('mid', 'drag')
  })

  it('올림에서 위로 더 던져도 올림', () => {
    expect(releaseAfter100ms(-80, 'full')).toHaveBeenCalledExactlyOnceWith('full', 'fling')
  })
})

describe('useSheetDrag — 끌기 시작 기준 위치와 다시 잡기', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  /** jsdom에는 DOMMatrixReadOnly가 없다. 마지막 숫자(m42)만 읽는 대역 */
  function stubVisualTransform(value: string | (() => string)) {
    class Matrix {
      m42: number
      constructor(text: string) {
        if (text === 'throw') throw new SyntaxError('bad matrix')
        this.m42 = Number(text.replace(/^matrix\(|\)$/g, '').split(',')[5])
      }
    }
    vi.stubGlobal('DOMMatrixReadOnly', Matrix)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
      () => ({ transform: typeof value === 'function' ? value() : value }) as unknown as CSSStyleDeclaration,
    )
  }

  it('움직이는 중(전환 중)에 잡으면 목표 위치가 아니라 지금 그려진 위치에서 따라온다', () => {
    stubVisualTransform('matrix(1, 0, 0, 1, 0, 150)') // 올림(100) + 150 = 250에 그려진 상태, 목표는 중간 273
    render(<Harness stop="mid" />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 20, 380)
    expect(sheetY()).toBe('220') // 250 + (380 − 410), 목표 기준이면 243
  })

  it('transform이 none이면 목표 위치에서 시작', () => {
    stubVisualTransform('none')
    render(<Harness stop="mid" />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 20, 380)
    expect(sheetY()).toBe('243')
  })

  it('transform을 읽다 오류가 나도 목표 위치에서 시작한다', () => {
    stubVisualTransform('throw')
    render(<Harness stop="mid" />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 20, 380)
    expect(sheetY()).toBe('243')
  })

  it('움직이는 중 잡은 끌기도 끝 단계 저항·놓기 판정은 그려진 위치를 기준으로 한다', () => {
    stubVisualTransform('matrix(1, 0, 0, 1, 0, 150)') // 250
    const onRelease = vi.fn()
    render(<Harness stop="mid" onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 1000, 330) // 250 − 80 = 170 → 올림(100)보다 중간(273)에서 멀다
    touch(handle, 'touchend')
    expect(onRelease).toHaveBeenCalledExactlyOnceWith('full', 'drag')
  })

  it('끌던 중에 한 손가락으로 다시 닿으면 지금 끌던 위치에서 이어서 따라온다', () => {
    const onDragStart = vi.fn()
    render(<Harness stop="mid" onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 20, 360)
    expect(sheetY()).toBe('223')
    touch(handle, 'touchstart', 0, 500) // 놓지 않은 채 새 터치(한 손가락)
    moveAt(handle, 30, 510)
    expect(onDragStart).toHaveBeenCalledTimes(2)
    moveAt(handle, 40, 480)
    expect(sheetY()).toBe('193') // 223 + (480 − 510)
  })

  it('놓은 직후 다음 틱에 다시 잡아 끌어도 시작·놓기가 정상으로 한 번씩 난다', async () => {
    const onDragStart = vi.fn()
    const onRelease = vi.fn()
    render(<Harness stop="mid" onDragStart={onDragStart} onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    for (let i = 0; i < 2; i += 1) {
      touch(handle, 'touchstart', 0, 400)
      moveAt(handle, 10, 410)
      moveAt(handle, 1000, 411)
      touch(handle, 'touchend')
      await nextTick()
    }
    expect(onDragStart).toHaveBeenCalledTimes(2)
    expect(onRelease).toHaveBeenCalledTimes(2)
  })

  it('끈 뒤 한 틱이 지나면 다시 잡은 누르기(끌지 않음)의 클릭은 막지 않는다', async () => {
    const onCard = vi.fn()
    render(<Harness onCard={onCard} />)
    const handle = screen.getByTestId('handle')
    const card = screen.getByTestId('card')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 1000, 411)
    touch(handle, 'touchend')
    act(() => card.click())
    expect(onCard).not.toHaveBeenCalled()
    await nextTick()

    touch(card, 'touchstart', 0, 300)
    touch(card, 'touchend')
    // 이어지는 끌기 없이 끝나면 다음 클릭은 통과한다. (끌기가 한 번도 없던 누르기에서 suppress가 켜지지 않는다)
    act(() => card.click())
    expect(onCard).toHaveBeenCalledTimes(1)
  })
})

describe('useSheetDrag — enabled 전환', () => {
  it('끌던 중 데스크톱으로 바뀌면 끌기를 버리고 손을 떼도 놓기를 알리지 않는다', () => {
    const onRelease = vi.fn()
    const onDragStart = vi.fn()
    const { rerender } = render(<Harness onRelease={onRelease} onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 20, 360)
    expect(sheetY()).toBe('223')

    rerender(<Harness enabled={false} onRelease={onRelease} onDragStart={onDragStart} />)
    expect(sheetY()).toBe('none')
    moveAt(handle, 30, 300)
    touch(handle, 'touchend')
    expect(onRelease).not.toHaveBeenCalled()
    expect(sheetY()).toBe('none')
  })

  it('꺼졌다 다시 켜지면 새 끌기가 처음부터 된다(이전 끌기 값이 남지 않음)', () => {
    const onDragStart = vi.fn()
    const { rerender } = render(<Harness onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 410)
    moveAt(handle, 20, 350)
    rerender(<Harness enabled={false} onDragStart={onDragStart} />)
    rerender(<Harness onDragStart={onDragStart} />)
    expect(sheetY()).toBe('none')

    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 30, 410)
    moveAt(handle, 40, 380)
    expect(onDragStart).toHaveBeenCalledTimes(2)
    expect(sheetY()).toBe('243') // 273 + (380 − 410)
  })

  it('마우스로 끌던 중 데스크톱으로 바뀌어도 이후 움직임·놓기는 무시한다', () => {
    const onRelease = vi.fn()
    const { rerender } = render(<Harness onRelease={onRelease} />)
    const handle = screen.getByTestId('handle')
    pointer(handle, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    clock = 0
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 410 })
    rerender(<Harness enabled={false} onRelease={onRelease} />)
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 300 })
    pointer(window, 'pointerup', { pointerType: 'mouse', clientX: 0, clientY: 300 })
    expect(onRelease).not.toHaveBeenCalled()
    expect(sheetY()).toBe('none')
  })

  it('허용 단계가 둘 이상 → 하나로 바뀌면 다음 터치부터 끌기가 시작되지 않는다', () => {
    const onDragStart = vi.fn()
    const { rerender } = render(<Harness stop="mid" onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    rerender(<Harness stop="full" allowed={['full']} onDragStart={onDragStart} />)
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 10, 300)
    expect(onDragStart).not.toHaveBeenCalled()
    rerender(<Harness stop="full" allowed={['mid', 'full']} onDragStart={onDragStart} />)
    touch(handle, 'touchend')
    touch(handle, 'touchstart', 0, 400)
    moveAt(handle, 20, 410)
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })
})

describe('useSheetDrag — 마우스 보강', () => {
  it('목록 위에서도 중간이면 마우스로 끌고, 올림이면 끌지 않는다(휠·스크롤 막대)', () => {
    const onDragStart = vi.fn()
    const { rerender } = render(<Harness stop="mid" onDragStart={onDragStart} />)
    const card = screen.getByTestId('card')
    pointer(card, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 420 })
    pointer(window, 'pointerup', { pointerType: 'mouse', clientX: 0, clientY: 420 })
    expect(onDragStart).toHaveBeenCalledTimes(1)

    rerender(<Harness stop="full" onDragStart={onDragStart} />)
    pointer(card, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 430 })
    pointer(window, 'pointerup', { pointerType: 'mouse', clientX: 0, clientY: 430 })
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('왼쪽 버튼이 아니거나 글자 입력 칸에서 누르면 끌기가 아니다', () => {
    const onDragStart = vi.fn()
    render(<Harness stop="mid" onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    pointer(handle, 'pointerdown', { pointerType: 'mouse', button: 2, clientX: 0, clientY: 400 })
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 500 })
    pointer(window, 'pointerup', { pointerType: 'mouse', clientX: 0, clientY: 500 })
    pointer(screen.getByTestId('text'), 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 500 })
    pointer(window, 'pointerup', { pointerType: 'mouse', clientX: 0, clientY: 500 })
    expect(onDragStart).not.toHaveBeenCalled()
  })

  it('pointercancel도 놓기로 처리하고, 놓은 뒤의 움직임은 따라가지 않는다', () => {
    const onRelease = vi.fn()
    const onDragStart = vi.fn()
    render(<Harness onRelease={onRelease} onDragStart={onDragStart} />)
    const handle = screen.getByTestId('handle')
    pointer(handle, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    clock = 0
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 410 })
    clock = 1000
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 411 })
    pointer(window, 'pointercancel', { pointerType: 'mouse' })
    expect(onRelease).toHaveBeenCalledExactlyOnceWith('mid', 'drag')
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 100 })
    expect(sheetY()).toBe('none')
    expect(onDragStart).toHaveBeenCalledTimes(1)
  })

  it('마우스로 끈 뒤에도 한 틱 동안 클릭을 막는다', async () => {
    const onHandle = vi.fn()
    render(<Harness onHandle={onHandle} />)
    const handle = screen.getByTestId('handle')
    pointer(handle, 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    clock = 0
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 420 })
    pointer(window, 'pointerup', { pointerType: 'mouse', clientX: 0, clientY: 420 })
    act(() => handle.click())
    expect(onHandle).not.toHaveBeenCalled()
    await nextTick()
    act(() => handle.click())
    expect(onHandle).toHaveBeenCalledTimes(1)
  })
})

describe('useSheetDrag — A-1b: SHEET_PAN_X_ZONE·onDragMove', () => {
  function MoveHarness({ stop = 'mid', allowed = ALL, enabled = true, onDragMove }: { stop?: SheetStop; allowed?: readonly SheetStop[]; enabled?: boolean; onDragMove: (top: number | null) => void }) {
    const sheetRef = useRef<HTMLDivElement>(null)
    const bodyRef = useRef<HTMLDivElement>(null)
    useSheetDrag({ enabled, sheetRef, bodyRef, stop, allowed, stopTops: TOPS, onDragStart: () => {}, onRelease: () => {}, onDragMove, now })
    return (
      <div ref={sheetRef} data-testid="m-sheet">
        <button type="button" data-testid="m-handle">
          손잡이
        </button>
        <div {...SHEET_PAN_X_ZONE} data-testid="m-chips">
          <button type="button">칩</button>
        </div>
        <div ref={bodyRef} data-testid="m-body">
          <button type="button" data-testid="m-card">
            카드
          </button>
        </div>
      </div>
    )
  }

  it('SHEET_PAN_X_ZONE은 data-sheet-zone="pan-x" 속성 묶음이다', () => {
    expect(SHEET_PAN_X_ZONE).toEqual({ 'data-sheet-zone': 'pan-x' })
  })

  it('상수를 펼쳐 붙인 줄에서 가로로 밀면 끌기가 아니다(판정이 같은 상수를 읽음)', () => {
    const onDragMove = vi.fn()
    render(<MoveHarness onDragMove={onDragMove} />)
    const chips = screen.getByTestId('m-chips')
    expect(chips).toHaveAttribute('data-sheet-zone', 'pan-x')
    touch(chips, 'touchstart', 100, 350)
    const ev = moveAt(chips, 10, 352, 40)
    moveAt(chips, 20, 354, 0)
    touch(chips, 'touchend')
    expect(ev.defaultPrevented).toBe(false)
    expect(onDragMove).not.toHaveBeenCalled()
  })

  it('끄는 동안 매 움직임마다 고무줄 적용 뒤 윗선을, 끝에서 null을 한 번 알린다', () => {
    const onDragMove = vi.fn()
    render(<MoveHarness stop="full" onDragMove={onDragMove} />)
    const h = screen.getByTestId('m-handle')
    touch(h, 'touchstart', 0, 130)
    moveAt(h, 0, 140) // 끌기로 정함: 윗선 100 그대로
    moveAt(h, 10, 240) // 200
    moveAt(h, 20, 60) // 100 − 80 → 고무줄
    touch(h, 'touchend')
    expect(onDragMove.mock.calls).toEqual([[100], [200], [rubberBand(20, TOPS, ALL)], [null]])
    expect(rubberBand(20, TOPS, ALL)).toBeCloseTo(76)
  })

  it('목록 스크롤로 정해진 동작은 알리지 않는다', () => {
    const onDragMove = vi.fn()
    render(<MoveHarness stop="full" onDragMove={onDragMove} />)
    const card = screen.getByTestId('m-card')
    touch(card, 'touchstart', 0, 300)
    moveAt(card, 10, 250)
    touch(card, 'touchend')
    expect(onDragMove).not.toHaveBeenCalled()
  })

  it('허용 단계가 하나면 알리지 않는다', () => {
    const onDragMove = vi.fn()
    render(<MoveHarness stop="peek" allowed={['peek']} onDragMove={onDragMove} />)
    const h = screen.getByTestId('m-handle')
    touch(h, 'touchstart', 0, 640)
    moveAt(h, 10, 500)
    touch(h, 'touchend')
    expect(onDragMove).not.toHaveBeenCalled()
  })

  it('끄는 도중 꺼지면(데스크톱 전환) null을 한 번 알린다. 끄지 않던 중이면 알리지 않는다', () => {
    const onDragMove = vi.fn()
    const { rerender } = render(<MoveHarness onDragMove={onDragMove} />)
    const h = screen.getByTestId('m-handle')
    touch(h, 'touchstart', 0, 400)
    moveAt(h, 0, 410)
    moveAt(h, 10, 380)
    onDragMove.mockClear()
    rerender(<MoveHarness enabled={false} onDragMove={onDragMove} />)
    expect(onDragMove.mock.calls).toEqual([[null]])
    rerender(<MoveHarness enabled onDragMove={onDragMove} />)
    rerender(<MoveHarness enabled={false} onDragMove={onDragMove} />)
    expect(onDragMove).toHaveBeenCalledTimes(1)
  })
})

describe('useSheetDrag — 리뷰 지적: 끄던 중 꺼졌다 켜짐', () => {
  it('끄던 중 꺼졌다 켜지면 손잡이 클릭이 막히지 않는다', () => {
    const onHandle = vi.fn()
    const { rerender } = render(<Harness onHandle={onHandle} />)
    const h = screen.getByTestId('handle')
    touch(h, 'touchstart', 0, 400)
    moveAt(h, 0, 410)
    moveAt(h, 10, 380) // 끌기로 정해져 클릭 막기가 켜진 상태
    rerender(<Harness enabled={false} onHandle={onHandle} />)
    rerender(<Harness enabled onHandle={onHandle} />)
    act(() => h.click())
    expect(onHandle).toHaveBeenCalledTimes(1)
  })

  it('마우스로 끄던 중 꺼지면 window에 붙인 포인터 리스너를 뗀다', () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    const onRelease = vi.fn()
    const { rerender } = render(<Harness onRelease={onRelease} />)
    pointer(screen.getByTestId('handle'), 'pointerdown', { pointerType: 'mouse', button: 0, clientX: 0, clientY: 400 })
    pointer(window, 'pointermove', { pointerType: 'mouse', clientX: 0, clientY: 420 })
    remove.mockClear()
    rerender(<Harness enabled={false} onRelease={onRelease} />)
    const removed = remove.mock.calls.map(([type]) => type)
    expect(removed).toEqual(expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel']))
    remove.mockRestore()
    pointer(window, 'pointerup', { pointerType: 'mouse', clientX: 0, clientY: 420 })
    expect(onRelease).not.toHaveBeenCalled()
  })
})

describe('useSheetDrag — 추가 리뷰 반영', () => {
  it('① 빠르게 끌다 멈추고(이동 이벤트 없이) 300ms 뒤 놓으면 던지기가 아니다', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const h = screen.getByTestId('handle')
    touch(h, 'touchstart', 0, 400)
    moveAt(h, 0, 410)
    moveAt(h, 20, 380)
    moveAt(h, 40, 350) // 60px / 40ms 위로, 시트 윗선 213(중간이 더 가까움)
    clock = 340 // 손가락을 멈춘 채 들고 있음: 브라우저는 touchmove를 보내지 않는다
    touch(h, 'touchend')
    expect(onRelease).toHaveBeenCalledExactlyOnceWith('mid', 'drag')
  })

  it('① 멈추지 않고 바로 놓은 던지기는 그대로 던지기다', () => {
    const onRelease = vi.fn()
    render(<Harness onRelease={onRelease} />)
    const h = screen.getByTestId('handle')
    touch(h, 'touchstart', 0, 400)
    moveAt(h, 0, 410)
    moveAt(h, 20, 380)
    moveAt(h, 40, 350)
    clock = 48
    touch(h, 'touchend')
    expect(onRelease).toHaveBeenCalledExactlyOnceWith('full', 'fling')
  })
})

describe('useSheetDrag — 추가 리뷰 반영: 잠금 막 두 번째 포인터', () => {
  const setPointerCapture = vi.fn()
  beforeEach(() => {
    setPointerCapture.mockClear()
    Object.assign(HTMLElement.prototype, { setPointerCapture, hasPointerCapture: () => false, releasePointerCapture: () => {} })
  })
  afterEach(() => {
    for (const key of ['setPointerCapture', 'hasPointerCapture', 'releasePointerCapture']) Reflect.deleteProperty(HTMLElement.prototype, key)
  })

  it('② 끄는 중 두 번째 포인터로 startDragFrom이 불려도 무시하고, 두 포인터를 떼면 끌기가 끝나고 클릭이 돌아온다', async () => {
    const onRelease = vi.fn()
    const onHandle = vi.fn()
    render(<Harness stop="full" onRelease={onRelease} onHandle={onHandle} />)
    const sheet = screen.getByTestId('sheet')
    act(() => api.startDragFrom(new PointerEvent('pointerdown', { pointerId: 1, clientX: 0, clientY: 90 })))
    pointer(sheet, 'pointermove', { pointerId: 1, clientX: 0, clientY: 100 })
    pointer(sheet, 'pointermove', { pointerId: 1, clientX: 0, clientY: 200 })
    expect(sheetY()).toBe('200')

    act(() => api.startDragFrom(new PointerEvent('pointerdown', { pointerId: 2, clientX: 50, clientY: 60 })))
    expect(setPointerCapture).toHaveBeenCalledTimes(1)
    pointer(sheet, 'pointerup', { pointerId: 2, clientX: 50, clientY: 60 })
    clock = 1000
    pointer(sheet, 'pointerup', { pointerId: 1, clientX: 0, clientY: 200 })
    expect(onRelease).toHaveBeenCalledTimes(1)
    expect(sheetY()).toBe('none')

    await nextTick()
    act(() => screen.getByTestId('handle').click())
    expect(onHandle).toHaveBeenCalledTimes(1)
  })
})
