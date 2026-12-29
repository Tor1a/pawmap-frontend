import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { Place } from '../../shared/api'

/**
 * 상세를 여닫을 때 위치를 저장·복원하는 바깥 스크롤 대상.
 * - 'sheet': 모바일(시트 본문 상자 .sidebar__body가 스크롤됨, PR-C 설계 v3 3.2)
 * - 'list': 데스크톱(목록 상자 .sidebar__list가 스크롤됨). 상세가 열린 동안 목록은 숨기만 하고 위치는 건드리지 않는다(명세 3.2)
 * 상세 닫기 때 위치 복원은 이 훅을 쓰는 부모의 레이아웃 effect에서 하므로
 * 시트(자식)가 올림에서 내려가며 맨 위로 되돌린 뒤에 온다(C1-0 v3 4.4). 데스크톱은 목록 숨김 속성을 뗀 커밋이다(부기 4).
 */
export type OuterScroll = 'sheet' | 'list'

/** 요소가 스크롤 상자의 보이는 영역을 조금이라도 벗어났는지 */
function outsideOf(element: Element, box: Element) {
  const inner = element.getBoundingClientRect()
  const outer = box.getBoundingClientRect()
  return inner.top < outer.top || inner.bottom > outer.bottom
}

/**
 * 장소를 골랐을 때 상세가 보이도록 스크롤을 맞추고, 닫을 때 목록 위치와 카드 포커스를 되돌린다.
 * - 상세를 열면 열기 전 바깥 스크롤 위치를 기억한다(scrollOnSelect, 화면이 바뀌기 전). 모바일은 시트 본문을 맨 위로 올리고,
 *   데스크톱은 목록을 그대로 둔다(숨은 동안 위치를 바꾸지 않음).
 *   닫으면 기억한 위치로 돌아가 그 카드에 포커스한다(카드가 사라졌으면 목록 영역).
 *   기억한 대상과 닫을 때 대상이 다르면(폭 전환) 위치는 맨 위로 두고 카드 포커스는 한다.
 *   필터 초기화로 닫힐 때는 되돌리지 않고 맨 위에 둔다(명세 1.3, 1.3-1).
 * - 고를 때마다 본문(.sidebar__body)을 맨 위로 옮겨 상세를 보여준다(명세 1.3-1 규칙 4).
 *
 * API 명세가 목록의 순서를 보장하지 않으므로 고른 장소가 맨 앞에 온다고 가정하지 않는다.
 */
export function useSelectionScroll(selectedPlaceId: number | null, places: Place[] | undefined, outer: OuterScroll) {
  const sidebarRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  // 상세를 열기 전 바깥 스크롤 위치와 그 대상
  const savedScrollTop = useRef(0)
  const savedOuter = useRef<OuterScroll>(outer)
  const previousSelected = useRef(selectedPlaceId)
  // 이번 렌더가 필터 초기화로 생긴 것인지(위치를 되돌리지 않는다)
  const resetting = useRef(false)

  const outerElement = useCallback((): HTMLElement | null => (outer === 'sheet' ? bodyRef.current : listRef.current), [outer])

  // 바깥 스크롤: 상세가 열리고 닫힐 때 위치. 선택이 그대로면(창 크기만 바뀜) 건드리지 않는다.
  useLayoutEffect(() => {
    const previous = previousSelected.current
    previousSelected.current = selectedPlaceId
    const target = outerElement()
    if (!target || previous === selectedPlaceId) return
    if (selectedPlaceId !== null) {
      // 열기 전 위치는 scrollOnSelect가 화면이 바뀌기 전에 저장했다. 데스크톱 목록은 숨기만 하고 그대로 둔다.
      if (outer === 'sheet') target.scrollTop = 0
      return
    }
    if (resetting.current) {
      target.scrollTop = 0
      return
    }
    target.scrollTop = savedOuter.current === outer ? savedScrollTop.current : 0
    const list = listRef.current
    const card = list?.querySelector<HTMLElement>(`[data-place-id="${previous}"]`)
    if (outer === 'sheet') {
      ;(card ?? list)?.focus()
      return
    }
    // 데스크톱(X-1): 되돌린 위치를 포커스가 다시 밀지 않게 하고, 포커스 받은 카드가 목록 상자에 다 보이지 않으면 보이는 만큼만 민다
    // (상세 중 마커로 먼 장소를 고르거나 재조회로 순서가 바뀐 뒤 닫은 경우). "보인다"는 카드 밖 4px 포커스 링까지라(G-XF 2.2)
    // 링 자리를 품은 li로 판정·스크롤한다. 카드가 사라져 목록 상자로 포커스하면 더 밀지 않는다
    ;(card ?? list)?.focus({ preventScroll: true })
    const ringBox = card?.closest('li') ?? card
    if (ringBox && outsideOf(ringBox, target)) ringBox.scrollIntoView?.({ block: 'nearest' })
  }, [outerElement, outer, selectedPlaceId])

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

  /** 장소를 고를 때마다 호출한다. 이미 고른 장소를 다시 골라 상태가 바뀌지 않는 경우도 처리한다. */
  const scrollOnSelect = () => {
    // 상세를 처음 열 때는 머리가 접히고 상세가 들어가기 전에, 본문을 0으로 만들기 전에 위치를 저장한다(S-4).
    // 그 뒤에 읽으면 0이나 줄어든 최대 스크롤로 깎인 값이 저장된다.
    if (selectedPlaceId === null) {
      savedScrollTop.current = outerElement()?.scrollTop ?? 0
      savedOuter.current = outer
    }
    if (bodyRef.current) bodyRef.current.scrollTop = 0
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
