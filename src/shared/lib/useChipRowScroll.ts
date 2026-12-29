import { useEffect, type RefObject } from 'react'
import { useIsMobile } from './useMediaQuery'

/** 줄 단위 휠(Firefox `deltaMode` 1) 한 줄을 픽셀로 바꾼 값. 픽셀 휠 한 칸과 비슷한 거리가 되게 한다 */
const LINE_PX = 16

/** 칩 포커스 링이 칩 밖으로 나오는 폭(오프셋 2 + 두께 2). 줄의 안쪽 여백(App.css `.filter-bar__scroll`, `--space-1`)과 같다 */
const RING_PX = 4

/** 휠 값을 픽셀로. 쪽 단위(`deltaMode` 2)는 줄 너비 한 장이다 */
function wheelPixels(event: WheelEvent, row: HTMLElement) {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return event.deltaY * LINE_PX
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) return event.deltaY * row.clientWidth
  return event.deltaY
}

/** 포커스 받은 요소가 링까지 줄의 보이는 영역에 다 들어오도록 그 줄의 scrollLeft만 최소로 옮긴다. 이미 다 보이면 그대로 */
function revealInRow(row: HTMLElement, element: HTMLElement) {
  const max = row.scrollWidth - row.clientWidth
  if (max <= 0) return
  const view = row.getBoundingClientRect()
  const box = element.getBoundingClientRect()
  const left = box.left - RING_PX - view.left
  const right = box.right + RING_PX - (view.left + row.clientWidth)
  // 줄보다 넓으면 왼쪽(시작)을 맞춘다
  const delta = left < 0 ? left : right > 0 ? Math.min(right, left) : 0
  if (delta === 0) return
  row.scrollLeft = Math.min(max, Math.max(0, row.scrollLeft + delta))
}

/**
 * 데스크톱(폭 721 이상) 칩 가로 줄(G-1 3).
 * - 세로 휠을 그 줄의 가로 스크롤로 바꾼다. 줄이 넘치고 실제로 움직일 때만 기본 동작(바깥 세로 스크롤)을 막고,
 *   끝에 닿았으면 넘긴다. 가로 휠·Shift+휠·Ctrl+휠(확대)·터치는 건드리지 않는다. 부드러운 움직임은 넣지 않는다.
 * - 마우스로 칩을 누르면 줄의 가로 위치를 그대로 둔다(누를 때 위치를 기억해 포커스 직후 되돌림).
 * - 누름이 아닌 포커스(키보드 Tab·Shift+Tab, [필터 초기화] 뒤 코드 포커스)는 칩과 링이 다 보이도록 그 줄만 민다(BUG-W2-1:
 *   Chromium은 일부라도 보이는 요소를 포커스로 밀지 않는다). scrollIntoView는 바깥 본문까지 밀 수 있어 쓰지 않는다.
 *   터치·펜 누름으로 온 포커스는 건드리지 않는다.
 * 모바일 폭에서는 리스너를 달지 않는다.
 */
export function useChipRowScroll(rowRef: RefObject<HTMLElement | null>) {
  const isMobile = useIsMobile()

  useEffect(() => {
    const row = rowRef.current
    if (isMobile || !row) return

    const onWheel = (event: WheelEvent) => {
      if (event.shiftKey || event.ctrlKey) return
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const max = row.scrollWidth - row.clientWidth
      if (max <= 0) return
      const from = row.scrollLeft
      const to = Math.min(max, Math.max(0, from + wheelPixels(event, row)))
      if (to === from) return
      row.scrollLeft = to
      event.preventDefault()
    }

    // 마우스 누름 → (브라우저가 포커스하며 줄을 밂) → focusin에서 되돌림. 포커스가 오지 않으면 손을 뗄 때 잊는다.
    // pressing: 줄 안 누름이 진행 중(누름 → 그 누름의 click까지). 터치는 손을 뗀 뒤에 포커스가 오므로 pointerup으로 끝내지 않는다.
    // click이 오지 않는 누름(끌어서 밖에서 뗌, 스크롤 제스처)이 남지 않게 다음 click·키 입력이면 어디서든 끝낸다
    let kept: number | null = null
    let pressing = false
    const onPointerDown = (event: PointerEvent) => {
      pressing = true
      kept = event.pointerType === 'mouse' ? row.scrollLeft : null
    }
    const onFocusIn = (event: FocusEvent) => {
      if (kept !== null) {
        row.scrollLeft = kept
        kept = null
        return
      }
      if (pressing || !(event.target instanceof HTMLElement)) return
      revealInRow(row, event.target)
    }
    const forget = () => {
      kept = null
    }
    const endPress = () => {
      pressing = false
      kept = null
    }

    // 네이티브 리스너: 휠의 preventDefault가 먹으려면 passive가 아니어야 한다
    row.addEventListener('wheel', onWheel, { passive: false })
    row.addEventListener('pointerdown', onPointerDown)
    row.addEventListener('focusin', onFocusIn)
    row.addEventListener('pointerup', forget)
    row.addEventListener('pointercancel', forget)
    // 캡처 단계라 누름을 끝내는 click·키 입력이 그 뒤의 포커스 이동보다 먼저 닿는다
    window.addEventListener('click', endPress, true)
    window.addEventListener('keydown', endPress, true)
    return () => {
      window.removeEventListener('click', endPress, true)
      window.removeEventListener('keydown', endPress, true)
      row.removeEventListener('wheel', onWheel)
      row.removeEventListener('pointerdown', onPointerDown)
      row.removeEventListener('focusin', onFocusIn)
      row.removeEventListener('pointerup', forget)
      row.removeEventListener('pointercancel', forget)
    }
  }, [isMobile, rowRef])
}
