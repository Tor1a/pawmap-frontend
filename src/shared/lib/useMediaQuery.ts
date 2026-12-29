import { useCallback, useSyncExternalStore } from 'react'

/** 모바일 화면(사이드바 전체가 스크롤됨). App.css의 `@media (max-width: 720px)`와 같은 조건이다. */
export const MOBILE_QUERY = '(max-width: 720px)'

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
