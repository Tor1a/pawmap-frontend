import { useCallback, useSyncExternalStore } from 'react'

/** 모바일 화면(사이드바 전체가 스크롤됨). App.css의 `@media (max-width: 720px)`와 같은 조건이다. */
export const MOBILE_QUERY = '(max-width: 720px)'

/**
 * 짧은 데스크톱 창(폭 720 초과, 높이 700 이하). 상세가 열린 동안 머리를 접는다(명세 1.3-1 규칙 1).
 * App.css의 `@media (width > 720px) and (max-height: 700px)`와 같은 문자열이다.
 */
export const SHORT_DESKTOP_QUERY = '(width > 720px) and (max-height: 700px)'

/**
 * 아주 짧은 데스크톱 창(폭 720 초과, 높이 600 이하). 사이드바 본문 전체가 스크롤된다(C-4, 명세 1.3-1 규칙 2).
 * App.css의 `@media (width > 720px) and (max-height: 600px)`와 같은 문자열이다.
 */
export const BODY_SCROLL_DESKTOP_QUERY = '(width > 720px) and (max-height: 600px)'

/** CSS 미디어 조건이 지금 맞는지. 창 크기가 바뀌면 다시 그린다. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', onChange)
      return () => list.removeEventListener('change', onChange)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

export const useIsMobile = () => useMediaQuery(MOBILE_QUERY)
export const useIsShortDesktop = () => useMediaQuery(SHORT_DESKTOP_QUERY)
export const useIsBodyScrollDesktop = () => useMediaQuery(BODY_SCROLL_DESKTOP_QUERY)
