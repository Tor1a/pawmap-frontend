import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { Place } from '../../shared/api'

/**
 * 장소를 골랐을 때 상세와 고른 카드가 보이도록 스크롤을 맞춘다.
 * - 본문(bodyRef)이 스크롤되는 화면(모바일): 고를 때 맨 위로 옮겨 상세를 보여준다.
 * - 목록(listRef)만 스크롤되는 화면(PC): 고른 카드가 가려졌을 때만 필요한 만큼 옮긴다.
 *
 * 어느 쪽이 스크롤되는지는 CSS가 정하며, 스크롤되지 않는 쪽의 scrollTop 변경은 무시된다.
 * API 명세가 목록의 순서를 보장하지 않으므로 고른 장소가 맨 앞에 온다고 가정하지 않는다.
 */
export function useSelectionScroll(selectedPlaceId: number | null, places: Place[] | undefined) {
  const bodyRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const revealSelectedCard = useCallback(() => {
    const list = listRef.current
    const card = list?.querySelector('[aria-current="true"]')
    if (!list || !card) return
    const listRect = list.getBoundingClientRect()
    const cardRect = card.getBoundingClientRect()
    if (cardRect.top < listRect.top) {
      list.scrollTop -= listRect.top - cardRect.top
    } else if (cardRect.bottom > listRect.bottom) {
      // 카드가 목록보다 높으면 카드 윗부분을 우선 보여준다.
      list.scrollTop += Math.min(cardRect.bottom - listRect.bottom, cardRect.top - listRect.top)
    }
  }, [])

  // 선택이 바뀌거나, 재조회로 목록의 내용·순서가 바뀌었을 때
  useLayoutEffect(revealSelectedCard, [revealSelectedCard, selectedPlaceId, places])

  // 상세가 열리거나 로드돼 목록 높이가 달라졌을 때
  useEffect(() => {
    if (!listRef.current) return
    const observer = new ResizeObserver(revealSelectedCard)
    observer.observe(listRef.current)
    return () => observer.disconnect()
  }, [revealSelectedCard])

  /** 장소를 고를 때마다 호출한다. 이미 고른 장소를 다시 골라 상태가 바뀌지 않는 경우도 처리한다. */
  const scrollOnSelect = (id: number) => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    if (id === selectedPlaceId) revealSelectedCard()
  }

  return { bodyRef, listRef, scrollOnSelect }
}
