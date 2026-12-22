import { type PointerEvent as ReactPointerEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  type DragSample,
  pickStop,
  releaseVelocity,
  rubberBand,
  SHEET_DRAG_SLOP,
  SHEET_FLING_VELOCITY,
  SHEET_VELOCITY_WINDOW_MS,
  type SheetStop,
  type StopTops,
} from './sheetSnap'

/**
 * 하단 시트 끌기 입력(설계 v3 3.1, 스파이크 5절 3·4·6·7).
 *
 * - 터치는 touch 이벤트로 받는다(`touchmove` passive: false). Pointer Events만 쓰면 `pan-y` 목록에서 브라우저가
 *   스크롤을 가져가는 순간 `pointercancel`이 나서 "올림 + 목록 맨 위에서 아래로 당기면 시트"를 만들 수 없다.
 * - 마우스는 Pointer Events로 받는다.
 * - 손가락이 `dragSlop`(6px)을 넘는 순간 이번 동작을 끌기·스크롤·가로 스크롤 중 하나로 한 번 정하고, 그 동작 안에서는 바꾸지 않는다.
 * - 끌기로 정해진 동작 뒤에는 한 틱 동안 시트 안 클릭(손잡이 순환, 카드 누름)을 막는다.
 * - `startDragFrom`: 시트 밖(지도 잠금 막)에서 시작한 포인터를 시트 요소에 잡아(`setPointerCapture`) 끌기로 받는다.
 *
 * 구역: `bodyRef` 안 = 목록, `SHEET_PAN_X_ZONE` 속성 안 = 가로 스크롤 줄(칩 줄), 그 밖의 시트 안 = 머리.
 * 허용 단계가 하나뿐이면(제보 고정 단계) 어떤 끌기도 시작하지 않는다.
 */

export type SheetDragCause = 'drag' | 'fling'

/**
 * 시트 안 가로 스크롤 줄(칩 줄)에 펼쳐 붙이는 속성: `<div {...SHEET_PAN_X_ZONE}>`.
 * 이 줄에서 가로로 민 동작은 시트를 움직이지 않는다(touch-action: pan-x). 글자를 직접 쓰지 말고 이 상수를 쓴다.
 */
export const SHEET_PAN_X_ZONE = { 'data-sheet-zone': 'pan-x' } as const
const PAN_X_SELECTOR = `[data-sheet-zone="${SHEET_PAN_X_ZONE['data-sheet-zone']}"]`

export interface UseSheetDragOptions {
  enabled: boolean
  sheetRef: RefObject<HTMLElement | null>
  /** 목록 스크롤 상자(부모가 가진 `.sidebar__body`) */
  bodyRef: RefObject<HTMLElement | null>
  stop: SheetStop
  allowed: readonly SheetStop[]
  stopTops: StopTops
  /** 끌기로 정해진 순간 한 번 */
  onDragStart: () => void
  /** 손을 뗐을 때 멈출 단계 */
  onRelease: (next: SheetStop, cause: SheetDragCause) => void
  /** 끄는 동안 움직임마다 지금 윗선(고무줄 적용 뒤), 끌기가 끝나면 null 한 번 */
  onDragMove?: (top: number | null) => void
  flingVelocity?: number
  dragSlop?: number
  velocityWindowMs?: number
  /** 시간 대역(테스트). 기본 `performance.now` */
  now?: () => number
}

export interface SheetDrag {
  /** 끄는 중인 시트 윗선 y(px, 부모 맨 위 기준). 끄지 않을 때 null */
  dragY: number | null
  startDragFrom: (e: ReactPointerEvent<Element> | PointerEvent) => void
}

type Zone = 'head' | 'pan-x' | 'list'
type Mode = 'pending' | 'drag' | 'scroll' | 'none'

interface Gesture {
  zone: Zone
  mode: Mode
  startX: number
  startY: number
  startSheetY: number
  samples: DragSample[]
}

const NON_TEXT_INPUT = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'])

/** 글자를 넣는 칸(화면 키보드가 올라오는 칸)인지 */
export function isTextEntry(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUT.has(el.type)
  return false
}

/** 지금 화면에 그려진 시트 윗선(움직이는 중이면 그 중간 값). 읽을 수 없으면 fallback */
function readVisualY(sheet: HTMLElement, fullTop: number, fallback: number): number {
  if (typeof DOMMatrixReadOnly === 'undefined') return fallback
  const transform = getComputedStyle(sheet).transform
  if (!transform || transform === 'none') return fallback
  try {
    return new DOMMatrixReadOnly(transform).m42 + fullTop
  } catch {
    return fallback
  }
}

export function useSheetDrag(options: UseSheetDragOptions): SheetDrag {
  const { enabled, sheetRef, bodyRef } = options
  const [dragY, setDragY] = useState<number | null>(null)

  // 네이티브 리스너에서 최신 값을 읽는다
  const live = useRef({ ...options, dragY })
  useLayoutEffect(() => {
    live.current = { ...options, dragY }
  })

  const gesture = useRef<Gesture | null>(null)
  const suppressClick = useRef(false)
  /** 동작마다 붙인 window·시트 포인터 리스너를 떼는 함수. 꺼지거나 사라질 때 남은 것을 모두 뗀다 */
  const detachers = useRef(new Set<() => void>())

  const now = useCallback(() => (live.current.now ?? (() => performance.now()))(), [])

  const begin = useCallback(
    (x: number, y: number, zone: Zone): boolean => {
      const { allowed, stopTops, stop } = live.current
      if (new Set(allowed).size < 2) return false
      const sheet = sheetRef.current
      const settledY = stopTops[stop]
      gesture.current = {
        zone,
        mode: 'pending',
        startX: x,
        startY: y,
        startSheetY: live.current.dragY ?? (sheet ? readVisualY(sheet, stopTops.full, settledY) : settledY),
        samples: [{ t: now(), y }],
      }
      return true
    },
    [sheetRef, now],
  )

  /** true를 돌려주면 부른 쪽이 기본 동작(스크롤)을 막는다. */
  const move = useCallback(
    (x: number, y: number): boolean => {
      const g = gesture.current
      if (!g) return false
      const { stop, allowed, stopTops, dragSlop = SHEET_DRAG_SLOP } = live.current
      const dx = x - g.startX
      const dy = y - g.startY
      if (g.mode === 'pending') {
        if (Math.abs(dx) <= dragSlop && Math.abs(dy) <= dragSlop) return g.zone === 'head'
        if (g.zone === 'pan-x' && Math.abs(dx) > Math.abs(dy)) g.mode = 'none'
        else if (g.zone === 'list') {
          const atTop = (bodyRef.current?.scrollTop ?? 0) <= 0
          if (stop !== 'full') g.mode = 'drag' // 올림이 아니면 시트가 먼저 움직인다(스파이크 ③)
          else if (atTop && dy > 0) g.mode = 'drag' // 올림 + 맨 위 + 아래로 당김(스파이크 ②)
          else g.mode = 'scroll'
        } else g.mode = 'drag'
        if (g.mode === 'drag') {
          // 끌기로 정한 자리에서 바로 따라오도록 기준을 지금 손가락 위치로 옮긴다
          g.startY = y
          g.samples = [{ t: now(), y }]
          suppressClick.current = true
          live.current.onDragStart()
        }
      }
      if (g.mode !== 'drag') return false
      g.samples.push({ t: now(), y })
      const top = rubberBand(g.startSheetY + (y - g.startY), stopTops, allowed)
      setDragY(top)
      live.current.onDragMove?.(top)
      return true
    },
    [bodyRef, now],
  )

  const end = useCallback(() => {
    const g = gesture.current
    gesture.current = null
    if (!g || g.mode !== 'drag') return
    const {
      stopTops,
      allowed,
      onRelease,
      flingVelocity = SHEET_FLING_VELOCITY,
      velocityWindowMs = SHEET_VELOCITY_WINDOW_MS,
    } = live.current
    const last = g.samples[g.samples.length - 1]
    // 손가락을 멈춘 채 들고 있으면 touchmove가 오지 않는다. 놓는 시각에 같은 좌표 표본을 더해 멈춘 시간을 속도에 넣는다
    g.samples.push({ t: now(), y: last.y })
    const releaseY = rubberBand(g.startSheetY + (last.y - g.startY), stopTops, allowed)
    const velocity = releaseVelocity(g.samples, velocityWindowMs)
    const next = pickStop(releaseY, velocity, stopTops, allowed, flingVelocity)
    setDragY(null)
    live.current.onDragMove?.(null)
    onRelease(next, Math.abs(velocity) >= flingVelocity ? 'fling' : 'drag')
    // 끌기 뒤 바로 오는 click(손잡이 순환·카드 누름)만 막고 다음 틱에 푼다
    window.setTimeout(() => {
      suppressClick.current = false
    }, 0)
  }, [now])

  const zoneOf = useCallback(
    (target: EventTarget | null): Zone => {
      const el = target instanceof Element ? target : null
      const body = bodyRef.current
      if (el && body && body.contains(el)) return 'list'
      if (el?.closest(PAN_X_SELECTOR)) return 'pan-x'
      return 'head'
    },
    [bodyRef],
  )

  useEffect(() => {
    const sheet = sheetRef.current
    if (!enabled || !sheet) return
    const pending = detachers.current

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        // 두 손가락이 되면 이번 동작은 끝낸다
        end()
        return
      }
      if (isTextEntry(e.target)) return // 입력 칸에서 시작한 터치는 끌기 대상이 아니다
      const t = e.touches[0]
      begin(t.clientX, t.clientY, zoneOf(e.target))
    }
    const onTouchMove = (e: TouchEvent) => {
      if (!gesture.current) return
      const t = e.touches[0]
      if (t && move(t.clientX, t.clientY) && e.cancelable) e.preventDefault()
    }
    const onTouchEnd = () => end()

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      if (isTextEntry(e.target)) return
      const zone = zoneOf(e.target)
      if (zone === 'list' && live.current.stop === 'full') return // 올림 목록은 휠·스크롤 막대로
      if (!begin(e.clientX, e.clientY, zone)) return
      const onMove = (ev: PointerEvent) => {
        if (move(ev.clientX, ev.clientY)) ev.preventDefault()
      }
      const detach = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
        detachers.current.delete(detach)
      }
      const onUp = () => {
        detach()
        end()
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
      detachers.current.add(detach)
    }

    const onClickCapture = (e: MouseEvent) => {
      if (!suppressClick.current) return
      e.stopPropagation()
      e.preventDefault()
    }

    sheet.addEventListener('touchstart', onTouchStart, { passive: true })
    sheet.addEventListener('touchmove', onTouchMove, { passive: false })
    sheet.addEventListener('touchend', onTouchEnd)
    sheet.addEventListener('touchcancel', onTouchEnd)
    sheet.addEventListener('pointerdown', onPointerDown)
    sheet.addEventListener('click', onClickCapture, true)
    return () => {
      sheet.removeEventListener('touchstart', onTouchStart)
      sheet.removeEventListener('touchmove', onTouchMove)
      sheet.removeEventListener('touchend', onTouchEnd)
      sheet.removeEventListener('touchcancel', onTouchEnd)
      sheet.removeEventListener('pointerdown', onPointerDown)
      sheet.removeEventListener('click', onClickCapture, true)
      // 데스크톱으로 바뀌거나 사라지면 끄던 동작을 버린다. 끄던 중이었으면 부모에 끝(null)을 알린다
      const wasDragging = gesture.current?.mode === 'drag'
      gesture.current = null
      // 끄던 중 꺼지면 end()가 오지 않아 클릭 막기가 남는다. 다시 켜졌을 때 손잡이·카드가 막히지 않게 푼다
      suppressClick.current = false
      for (const detach of [...pending]) detach()
      setDragY(null)
      if (wasDragging) live.current.onDragMove?.(null)
    }
  }, [enabled, sheetRef, begin, move, end, zoneOf])

  const startDragFrom = useCallback(
    (e: ReactPointerEvent<Element> | PointerEvent) => {
      const sheet = sheetRef.current
      if (!live.current.enabled || !sheet) return
      if (gesture.current) return // 이미 끄는(또는 판정 중인) 동작이 있으면 새 포인터는 무시한다
      if (!begin(e.clientX, e.clientY, 'head')) return // 허용 단계 하나(제보 올림 고정)면 아무 일도 없다
      const pointerId = e.pointerId
      try {
        sheet.setPointerCapture(pointerId)
      } catch {
        // 이미 끝난 포인터면 잡지 못한다. 이어지는 이벤트가 없으니 끌기도 시작되지 않는다.
      }
      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        if (move(ev.clientX, ev.clientY)) ev.preventDefault()
      }
      const detach = () => {
        sheet.removeEventListener('pointermove', onMove)
        sheet.removeEventListener('pointerup', onUp)
        sheet.removeEventListener('pointercancel', onUp)
        sheet.removeEventListener('lostpointercapture', onUp)
        if (sheet.hasPointerCapture?.(pointerId)) sheet.releasePointerCapture(pointerId)
        detachers.current.delete(detach)
      }
      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        detach()
        end()
      }
      sheet.addEventListener('pointermove', onMove)
      sheet.addEventListener('pointerup', onUp)
      sheet.addEventListener('pointercancel', onUp)
      sheet.addEventListener('lostpointercapture', onUp)
      detachers.current.add(detach)
    },
    [sheetRef, begin, move, end],
  )

  return { dragY: enabled ? dragY : null, startDragFrom }
}
