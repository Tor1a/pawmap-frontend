import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { nextStopOnTap, type SheetStop, stepStop, type StopTops } from '../lib/sheetSnap'
import { isTextEntry, useSheetDrag } from '../lib/useSheetDrag'

export { SHEET_PAN_X_ZONE } from '../lib/useSheetDrag'
import './sheet.css'

export type { SheetStop, StopTops } from '../lib/sheetSnap'

export type SheetStopCause = 'drag' | 'fling' | 'handle' | 'key' | 'focus'

export interface BottomSheetHandle {
  /** 시트 밖(지도 잠금 막)에서 시작한 포인터를 시트에 잡아 끌기로 받는다. 허용 단계가 하나면 아무 일도 하지 않는다. */
  startDragFrom: (e: ReactPointerEvent<Element> | PointerEvent) => void
}

export interface BottomSheetProps {
  /** false = 평범한 칸(데스크톱). 감싸개는 모두 `display: contents`이고 요소 트리는 같다(다시 마운트 없음) */
  enabled: boolean
  /** 목표 단계(부모가 쥔다) */
  stop: SheetStop
  /** 상세 ['mid','full'], 제보 위치 고르기 ['peek'], 제보 양식 ['full']. 한 단계뿐이면 손잡이 줄을 그리지 않는다 */
  allowed: readonly SheetStop[]
  /** 단계별 시트 윗선(px, 부모 맨 위 기준). 부모가 계산해 넘긴다 */
  stopTops: StopTops
  onRequestStop: (next: SheetStop, cause: SheetStopCause) => void
  /** 손이 닿아 끌기로 정해진 순간 한 번 */
  onDragStart: () => void
  /** 움직임이 끝난 뒤 한 번(transitionend, 움직임 줄이기면 바로) */
  onSettle: (stop: SheetStop) => void
  /**
   * 끄는 동안 매 움직임마다 지금 윗선(px, 부모 맨 위 기준, 고무줄 적용 뒤). 끌기가 끝나면 null 한 번.
   * 부모는 이 값으로 React 상태를 바꾸지 말고 ref로 CSS 변수만 쓴다(매 프레임 앱 전체가 다시 그려지지 않게).
   * 목록 스크롤·가로 끌기·허용 단계 하나일 때는 부르지 않는다.
   */
  onDragMove?: (top: number | null) => void
  /** 손잡이 아래 머리(필터·결과 줄) */
  head: ReactNode
  /**
   * 손잡이 줄(그릴 때만)과 머리를 함께 감싼 상자(`.sheet__head`). 부모는 내림 높이를 이 상자 하나로 잰다.
   * enabled=false면 display: contents라 잴 수 없다(부모는 enabled일 때만 잰다).
   */
  headBoxRef?: Ref<HTMLDivElement>
  /** 손잡이 버튼 이름. 예: "목록 높이 조절, 지금 반쯤 펼침" */
  handleLabel: string
  /** 부모가 가진 실제 스크롤 상자(`.sidebar__body`). 시트는 새 스크롤 상자를 만들지 않는다 */
  bodyRef: RefObject<HTMLDivElement | null>
  /** 시트 안 글자 입력 칸 focusin → onRequestStop('full','focus') + 320ms 뒤 scrollIntoView */
  raiseOnInputFocus: boolean
  /** visualViewport로 잰 키보드 높이를 시트의 `--sheet-kb-inset`으로 */
  keyboardInsetVar: boolean
  children: ReactNode
  ref?: Ref<BottomSheetHandle>
}

/** 시트 움직임(240ms) + 여유. transitionend가 오지 않을 때(위치가 그대로인 경우 등) 이 시간 뒤 멈춘 것으로 본다 */
export const SHEET_SETTLE_FALLBACK_MS = 320
/** 입력 포커스로 올린 뒤 칸을 보이게 하기까지(시트 240ms + 여유, 스파이크 5절 8) */
export const SHEET_FOCUS_SCROLL_DELAY_MS = 320

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const prefersReducedMotion = () => typeof window.matchMedia === 'function' && window.matchMedia(REDUCED_MOTION_QUERY).matches

export function BottomSheet({
  enabled,
  stop,
  allowed,
  stopTops,
  onRequestStop,
  onDragStart,
  onSettle,
  onDragMove,
  head,
  headBoxRef,
  handleLabel,
  bodyRef,
  raiseOnInputFocus,
  keyboardInsetVar,
  children,
  ref,
}: BottomSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const canMove = new Set(allowed).size > 1

  const live = useRef({ stop, allowed, onRequestStop, onSettle, raiseOnInputFocus })
  useLayoutEffect(() => {
    live.current = { stop, allowed, onRequestStop, onSettle, raiseOnInputFocus }
  })

  const { dragY, startDragFrom } = useSheetDrag({
    enabled,
    sheetRef,
    bodyRef,
    stop,
    allowed,
    stopTops,
    onDragStart,
    onDragMove,
    onRelease: (next, cause) => onRequestStop(next, cause),
  })
  const dragging = dragY !== null

  useImperativeHandle(ref, () => ({ startDragFrom }), [startDragFrom])

  // ── 멈춤 알림: 단계가 바뀌었거나 끌기가 끝났을 때 한 번 ──
  const prev = useRef({ stop, dragging })
  const settleCleanup = useRef<(() => void) | null>(null)
  useLayoutEffect(() => {
    const before = prev.current
    prev.current = { stop, dragging }
    if (!enabled || dragging) {
      // 끄는 중·꺼진 중에는 앞선 움직임의 멈춤 알림을 거둔다(끝나면 새로 예약된다)
      settleCleanup.current?.()
      settleCleanup.current = null
      return
    }
    if (before.stop === stop && !before.dragging) return
    settleCleanup.current?.()
    const target = stop
    const sheet = sheetRef.current
    if (!sheet || prefersReducedMotion()) {
      settleCleanup.current = null
      live.current.onSettle(target)
      return
    }
    let done = false
    const finish = () => {
      if (done) return
      done = true
      cleanup()
      settleCleanup.current = null
      live.current.onSettle(target)
    }
    const onEnd = (e: TransitionEvent) => {
      if (e.target === sheet && e.propertyName === 'transform') finish()
    }
    const timer = window.setTimeout(finish, SHEET_SETTLE_FALLBACK_MS)
    sheet.addEventListener('transitionend', onEnd)
    const cleanup = () => {
      window.clearTimeout(timer)
      sheet.removeEventListener('transitionend', onEnd)
    }
    settleCleanup.current = () => {
      done = true
      cleanup()
    }
  }, [enabled, stop, dragging])
  useEffect(() => () => settleCleanup.current?.(), [])

  // ── 목록 상자: 올림이 아니면 스크롤 막기(overflow-y: hidden, clip 아님), 올림에서 내려가면 맨 위로 ──
  const prevStopForBody = useRef(stop)
  useLayoutEffect(() => {
    const body = bodyRef.current
    const was = prevStopForBody.current
    prevStopForBody.current = stop
    if (!body) return
    if (!enabled) {
      delete body.dataset.sheetBody
      return
    }
    body.dataset.sheetBody = stop === 'full' ? 'scroll' : 'locked'
    if (was === 'full' && stop !== 'full') body.scrollTop = 0
  }, [enabled, stop, bodyRef])
  useEffect(() => {
    const body = bodyRef.current
    return () => {
      if (body) delete body.dataset.sheetBody
    }
  }, [bodyRef])

  // ── 입력 포커스: 올림으로 올리고 320ms 뒤 칸을 가운데로 ──
  useEffect(() => {
    const sheet = sheetRef.current
    if (!enabled || !raiseOnInputFocus || !sheet) return
    const timers = new Set<number>()
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target
      if (!isTextEntry(target)) return
      const { stop: current, allowed: allowedNow, onRequestStop: request } = live.current
      if (current !== 'full' && allowedNow.includes('full')) request('full', 'focus')
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        // 그사이 포커스가 다른 곳으로 갔으면 앞 칸으로 스크롤하지 않는다
        if (target.isConnected && document.activeElement === target) target.scrollIntoView({ block: 'center' })
      }, SHEET_FOCUS_SCROLL_DELAY_MS)
      timers.add(timer)
    }
    sheet.addEventListener('focusin', onFocusIn)
    return () => {
      sheet.removeEventListener('focusin', onFocusIn)
      for (const t of timers) window.clearTimeout(t)
    }
  }, [enabled, raiseOnInputFocus])

  // ── 키보드 높이(visualViewport) ──
  const [kbInset, setKbInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!enabled || !keyboardInsetVar || !vv) return
    const update = () => setKbInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [enabled, keyboardInsetVar])

  // ── 문서가 밀려 올라가면 되돌린다(iOS가 입력 칸을 보이게 하려고 문서를 스크롤하는 경우, 스파이크 5절 9 / 폰 확인 P4) ──
  useEffect(() => {
    if (!enabled) return
    const onScroll = () => {
      if (window.scrollY !== 0) window.scrollTo(0, 0)
    }
    window.addEventListener('scroll', onScroll)
    return () => window.removeEventListener('scroll', onScroll)
  }, [enabled])

  const onHandleClick = () => {
    const next = nextStopOnTap(stop, allowed)
    if (next !== stop) onRequestStop(next, 'handle')
  }
  const onHandleKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const next = stepStop(stop, e.key === 'ArrowUp' ? 'up' : 'down', allowed)
    if (next !== stop) onRequestStop(next, 'key')
  }

  const y = dragY ?? stopTops[stop]
  const style = enabled
    ? ({
        top: `${stopTops.full}px`,
        '--sheet-y': `${y - stopTops.full}px`,
        ...(keyboardInsetVar ? { '--sheet-kb-inset': `${window.visualViewport ? kbInset : 0}px` } : null),
      } as CSSProperties)
    : undefined

  return (
    <div
      ref={sheetRef}
      className={enabled ? 'sheet sheet--on' : 'sheet sheet--off'}
      data-sheet-stop={enabled ? stop : undefined}
      data-dragging={enabled && dragging ? '' : undefined}
      style={style}
    >
      <div ref={headBoxRef} className="sheet__head">
        {enabled && canMove && (
          <div className="sheet__handle-row">
            <button
              type="button"
              className="sheet__handle"
              aria-label={handleLabel}
              onClick={onHandleClick}
              onKeyDown={onHandleKeyDown}
            >
              <span className="sheet__handle-bar" aria-hidden="true" />
            </button>
          </div>
        )}
        {head}
      </div>
      <div className="sheet__content">{children}</div>
    </div>
  )
}
