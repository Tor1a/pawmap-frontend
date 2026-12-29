// jsdom에는 matchMedia가 없다. setup.ts가 기본으로 데스크톱(어떤 조건도 맞지 않음)을 깔고,
// 모바일을 흉내 낼 테스트는 setViewportMatches로 맞는 조건을 바꾼다(바꾸면 구독자에게 알린다).

type Listener = () => void
const listeners = new Map<string, Set<Listener>>()
let matches: (query: string) => boolean = () => false

export function installMatchMedia() {
  window.matchMedia = (query: string) =>
    ({
      get matches() {
        return matches(query)
      },
      media: query,
      onchange: null,
      addEventListener: (_: string, listener: Listener) => {
        if (!listeners.has(query)) listeners.set(query, new Set())
        listeners.get(query)!.add(listener)
      },
      removeEventListener: (_: string, listener: Listener) => listeners.get(query)?.delete(listener),
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList
}

export function setViewportMatches(next: (query: string) => boolean) {
  matches = next
  for (const set of listeners.values()) for (const listener of set) listener()
}

export function resetMatchMedia() {
  matches = () => false
  listeners.clear()
}

/** 모바일 폭(720px 이하)으로 바꾼다. */
export const setMobileViewport = (mobile = true) => setViewportMatches((query) => mobile && query === '(max-width: 720px)')

