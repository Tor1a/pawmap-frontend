import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { Place } from '../../shared/api'

/**
 * 상세를 여닫을 때 위치를 저장·복원하는 바깥 스크롤 대상.
 * - 'sheet': 모바일(시트 본문 상자 .sidebar__body가 스크롤됨, PR-C 설계 v3 3.2)
 * - 'body': 높이 600 이하 데스크톱(사이드바 본문 전체가 스크롤됨, 명세 1.3-1 규칙 2)
 * - null: 그 밖의 데스크톱(상세 고정, 목록만 스크롤)
 * 두 경우 모두 같은 상자(.sidebar__body)다. 상세 닫기 때 위치 복원은 이 훅을 쓰는 부모의 레이아웃 effect에서 하므로
 * 시트(자식)가 올림에서 내려가며 맨 위로 되돌린 뒤에 온다(C1-0 v3 4.4).
 */
export type OuterScroll = 'sheet' | 'body' | null

/**
 * 장소를 골랐을 때 상세와 고른 카드가 보이도록 스크롤을 맞춘다.
 * - 바깥 스크롤 대상이 있으면(outer): 상세를 열면 열기 전 위치를 기억하고(scrollOnSelect, 화면이 바뀌기 전) 맨 위로 올린다.
 *   열린 동안은 맨 위가 이기고 카드 보이기를 멈춘다. 닫으면 기억한 위치로 돌아가 그 카드에 포커스한다
 *   (카드가 사라졌으면 목록 영역). 필터 초기화로 닫힐 때는 되돌리지 않고 맨 위에 둔다(명세 1.3, 1.3-1).
 * - 데스크톱은 고를 때마다 본문을 맨 위로 옮겨 상세를 보여준다(명세 1.3-1 규칙 4).
 * - 목록(listRef)만 스크롤되는 화면: 고른 카드가 가려졌을 때만 필요한 만큼 옮긴다.
 *
 * 어느 쪽이 스크롤되는지는 CSS가 정하며, 스크롤되지 않는 쪽의 scrollTop 변경은 무시된다.
 * API 명세가 목록의 순서를 보장하지 않으므로 고른 장소가 맨 앞에 온다고 가정하지 않는다.
 */
export function useSelectionScroll(selectedPlaceId: number | null, places: Place[] | undefined, outer: OuterScroll) {
  const sidebarRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // 상세를 열기 전 바깥 스크롤 위치
  const savedScrollTop = useRef(0)
  const previousSelected = useRef(selectedPlaceId)
  // 이번 렌더가 필터 초기화로 생긴 것인지(위치를 되돌리지 않는다)
  const resetting = useRef(false)

  const outerElement = useCallback((): HTMLElement | null => (outer === null ? null : bodyRef.current), [outer])

  const revealSelectedCard = useCallback(() => {
    // 바깥 스크롤이 있는 화면에서 상세가 열린 동안은 맨 위가 이긴다.
    if (outer !== null && selectedPlaceId !== null) return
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
  }, [outer, selectedPlaceId])

  // 바깥 스크롤: 상세가 열리고 닫힐 때 위치. 선택이 그대로면(창 크기만 바뀜) 건드리지 않는다.
  useLayoutEffect(() => {
    const previous = previousSelected.current
    previousSelected.current = selectedPlaceId
    const target = outerElement()
    if (!target || previous === selectedPlaceId) return
    if (selectedPlaceId !== null) {
      // 열기 전 위치는 scrollOnSelect가 화면이 바뀌기 전에 저장했다.
      target.scrollTop = 0
      return
    }
    if (resetting.current) {
      target.scrollTop = 0
      return
    }
    target.scrollTop = savedScrollTop.current
    const list = listRef.current
    const card = list?.querySelector<HTMLElement>(`[data-place-id="${previous}"]`)
    ;(card ?? list)?.focus()
  }, [outerElement, selectedPlaceId])

  // 선택이 바뀌거나, 재조회로 목록의 내용·순서가 바뀌었을 때
  useLayoutEffect(revealSelectedCard, [revealSelectedCard, places])

  // 내림에서 핀을 눌렀을 때 그 카드를 목록 맨 위로(명세 4절). 시트가 중간으로 올라가는 렌더 뒤에 맞춘다.
  // 맞춘 뒤에도 사용자가 본문을 만질 때까지 고정을 유지해, 핀 이동 뒤 재조회로 순서가 바뀌면(places 변화) 다시 맞춘다(QA BUG-2).
  // 상세가 열리거나, 시트 화면이 아니거나, 그 카드가 사라지거나 더 이상 고른 카드(aria-current)가 아니면 푼다.
  // 부모 레이아웃 effect라 PR-A 자식 effect의 scrollTop = 0보다 뒤에 온다(C1-0 v3 4.4)
  const topPin = useRef<number | null>(null)
  const topPinFresh = useRef(false)
  const topPinPlaces = useRef(places)
  useLayoutEffect(() => {
    const id = topPin.current
    if (id === null) return
    const body = bodyRef.current
    const card = listRef.current?.querySelector(`[data-place-id="${id}"]`)
    if (outer !== 'sheet' || selectedPlaceId !== null || !body || !card || card.getAttribute('aria-current') !== 'true') {
      topPin.current = null
      return
    }
    if (!topPinFresh.current && topPinPlaces.current === places) return
    topPinFresh.current = false
    topPinPlaces.current = places
    body.scrollTop += card.getBoundingClientRect().top - body.getBoundingClientRect().top
  })
  // 사용자가 본문을 만지면(누름·휠·키) 고정을 푼다
  useEffect(() => {
    const body = bodyRef.current
    if (!body || outer !== 'sheet') return
    const release = () => {
      topPin.current = null
    }
    const options = { capture: true, passive: true }
    for (const type of ['pointerdown', 'wheel', 'keydown']) body.addEventListener(type, release, options)
    return () => {
      for (const type of ['pointerdown', 'wheel', 'keydown']) body.removeEventListener(type, release, options)
    }
  }, [outer])

  // 초기화 표시는 그 렌더에만 쓴다.
  useLayoutEffect(() => {
    resetting.current = false
  })

  // 상세가 열리거나 로드돼 목록 높이가 달라졌을 때
  useEffect(() => {
    if (!listRef.current) return
    const observer = new ResizeObserver(revealSelectedCard)
    observer.observe(listRef.current)
    return () => observer.disconnect()
  }, [revealSelectedCard])

  /** 장소를 고를 때마다 호출한다. 이미 고른 장소를 다시 골라 상태가 바뀌지 않는 경우도 처리한다. */
  const scrollOnSelect = (id: number) => {
    const target = outerElement()
    // 상세를 처음 열 때는 머리가 접히고 상세가 들어가기 전에, 본문을 0으로 만들기 전에 위치를 저장한다(S-4).
    // 그 뒤에 읽으면 0이나 줄어든 최대 스크롤로 깎인 값이 저장된다. 바깥 스크롤이 없으면 0을 둔다.
    if (selectedPlaceId === null) savedScrollTop.current = target ? target.scrollTop : 0
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    // 상세가 이미 열려 있으면 위치는 이미 기억했으므로 바로 맨 위로 올린다.
    if (selectedPlaceId !== null && target) target.scrollTop = 0
    if (id === selectedPlaceId) revealSelectedCard()
  }

  /** 필터 초기화 때 부른다. 바깥 스크롤을 맨 위로 올리고, 함께 닫히는 상세의 위치 되돌리기를 건너뛴다. */
  const scrollOnReset = () => {
    resetting.current = true
    const target = outerElement()
    if (target) target.scrollTop = 0
  }

  /** 상세를 열지 않고 카드만 고를 때(모바일 내림 핀). 다음 렌더 뒤 그 카드를 본문 맨 위로 올리고, 풀릴 때까지 지킨다 */
  const revealAtTop = (id: number) => {
    topPin.current = id
    topPinFresh.current = true
  }

  return { sidebarRef, bodyRef, listRef, scrollOnSelect, scrollOnReset, revealAtTop }
}
