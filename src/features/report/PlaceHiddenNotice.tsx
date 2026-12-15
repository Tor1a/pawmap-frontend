import { useEffect, useRef } from 'react'
import { REPORTED_PLACE_HIDDEN } from './copy'

/**
 * C-09: 접수한 장소가 다시 불러와 404면 상세 상자 내용을 대신한다(R-06).
 * 사라지는 접수 띠 C-08의 결과 안내 역할을 이어받아, 나타날 때 한 번 포커스를 받고
 * 좁은 화면에서도 전체가 보이도록 필요한 만큼만 스크롤한다(2.3절 포커스 규칙, 디자인 ⑪).
 * 다시 그려질 때는 포커스를 다시 가져가지 않는다(마운트 때 한 번).
 */
export function PlaceHiddenNotice() {
  const ref = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    // 스크롤은 아래 nearest가 맡는다. 브라우저 기본 포커스 스크롤은 필요 이상으로 움직일 수 있다.
    ref.current?.focus({ preventScroll: true })
    ref.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])

  return (
    <p ref={ref} role="status" tabIndex={-1}>
      {REPORTED_PLACE_HIDDEN}
    </p>
  )
}
