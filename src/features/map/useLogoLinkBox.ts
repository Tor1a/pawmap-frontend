import { type RefObject, useEffect, useState } from 'react'
import { MAP_LOGO_LINK_BOX, logoBoxFromRect, type BottomLeftBox } from './mapFocus'

/** SDK가 그리는 카카오 로고 이미지(QA·F1b가 쓴 alt). 감싼 링크가 있으면 링크를 잰다 */
const LOGO_SELECTOR = 'img[alt^="Kakao 맵"]'

const sameBox = (a: BottomLeftBox, b: BottomLeftBox) => a.left === b.left && a.right === b.right && a.bottom === b.bottom && a.top === b.top

/**
 * 잠금 막이 비울 로고 링크 상자(QA BUG-1, dev-lead D-1b). SDK는 틀 폭에 따라 로고 위치를 바꾸므로(330 미만이면 왼쪽 끝) 실제 위치를 잰다.
 * - 잠금이 켜진 동안만 잰다: 켜진 직후 rAF 한 번 뒤, 잠금 중 틀 크기가 바뀌면(회전) ResizeObserver 뒤 rAF 한 번 뒤.
 *   SDK가 relayout 뒤 로고를 다시 놓으므로 한 프레임 뒤에 읽는다.
 * - 읽기만 한다(querySelector·getBoundingClientRect). SDK 호출·SDK 이벤트·반복 타이머는 쓰지 않는다.
 * - 로고가 없거나 값이 이상하면(logoBoxFromRect가 null) MAP_LOGO_LINK_BOX. 잠금이 꺼져 있으면 늘 그 값이고 다시 켜면 새로 잰다.
 */
export function useLogoLinkBox(frameRef: RefObject<HTMLElement | null>, locked: boolean): BottomLeftBox {
  const [box, setBox] = useState(MAP_LOGO_LINK_BOX)
  const [wasLocked, setWasLocked] = useState(locked)
  if (wasLocked !== locked) {
    setWasLocked(locked)
    if (!locked) setBox(MAP_LOGO_LINK_BOX)
  }

  useEffect(() => {
    const frame = frameRef.current
    if (!locked || !frame) return
    let raf = 0
    const measure = () => {
      raf = 0
      const logo = frame.querySelector<HTMLElement>(LOGO_SELECTOR)
      const target = logo?.closest('a') ?? logo
      const next = (target && logoBoxFromRect(target.getBoundingClientRect(), frame.getBoundingClientRect())) || MAP_LOGO_LINK_BOX
      setBox((prev) => (sameBox(prev, next) ? prev : next))
    }
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure)
    }
    schedule()
    const observer = new ResizeObserver(schedule)
    observer.observe(frame)
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
    }
  }, [frameRef, locked])

  return locked ? box : MAP_LOGO_LINK_BOX
}
