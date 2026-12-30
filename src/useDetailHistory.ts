import { useEffect, useEffectEvent, useRef } from 'react'

// 브라우저 뒤로 = 상세 닫기(명세 3.1 r4). 상세가 열린 동안 방문 기록에 표식이 붙은 칸 하나를 둔다.
// 주소는 바꾸지 않는다(pushState의 URL 인자 없음). 그래서 로그인 returnTo·콜백 replaceState와 부딪치지 않는다.
const MARK_KEY = 'pawmapDetail'

// 문서 토큰. 새로고침·로그인 왕복으로 문서가 새로 열리면 바뀌어, 이전 문서가 남긴 칸을 남의 칸으로 알아본다.
// 모듈 수준에 두는 값은 이것뿐이다. 기다림·뒤로 표시는 훅 인스턴스(ref)에 둔다.
// randomUUID는 보안 맥락(HTTPS·localhost)에서만 있다. http 사설 IP로 열면 없으므로 getRandomValues로 대신 만든다
// (모듈을 불러오다 앱 전체가 멈추지 않게).
const makeDocToken = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
}
const DOC_TOKEN = makeDocToken()

const isRecord = (state: unknown): state is Record<string, unknown> => typeof state === 'object' && state !== null

/** 기록 state에 상세 표식이 있는지(토큰과 상관없이). 테스트에서도 쓴다. */
export const hasDetailMark = (state: unknown): boolean => isRecord(state) && MARK_KEY in state

const isOwnMark = (state: unknown): boolean => isRecord(state) && state[MARK_KEY] === DOC_TOKEN

// 다른 키는 그대로 두고 표식만 붙이거나 뗀다. 떼고 남는 키가 없으면 null로 둔다.
const withMark = (state: unknown) => ({ ...(isRecord(state) ? state : {}), [MARK_KEY]: DOC_TOKEN })
const withoutMark = (state: unknown) => {
  if (!isRecord(state)) return state
  const rest = { ...state }
  delete rest[MARK_KEY]
  return Object.keys(rest).length > 0 ? rest : null
}

/**
 * open(상세 열림)과 방문 기록을 맞춘다.
 * - 열리면 표식 칸 하나를 넣는다. 열린 채 장소만 바뀌면 더 넣지 않는다.
 * - 뒤로로 표식 칸을 벗어나면 onBack(= [✕]와 같은 닫기)을 부른다.
 * - 다른 길로 닫히면 표식 칸을 history.back()으로 지운다. 지금 칸이 내 표식일 때만 부른다(사이트를 떠나지 않게).
 * - 앞으로 가기로 표식 칸에 와도 상세를 열지 않고 표식만 뗀다.
 */
export function useDetailHistory(open: boolean, onBack: () => void) {
  // 우리가 부른 history.back()의 popstate를 기다리는 중. 이 동안에는 칸을 넣지 않는다(넣으면 이동이 엇갈린다).
  const removing = useRef(false)
  // 사용자의 뒤로로 닫힘. 칸은 이미 빠졌으므로 다음 맞추기에서 지우지 않는다. 다음 effect에서 무조건 끈다.
  const closedByBack = useRef(false)
  const mountChecked = useRef(false)

  const sync = useEffectEvent(() => {
    if (removing.current) return
    const mine = isOwnMark(window.history.state)
    if (open) {
      if (!mine) window.history.pushState(withMark(window.history.state), '')
    } else if (mine) {
      removing.current = true
      window.history.back()
    }
  })

  // 마운트 때 상세는 늘 닫혀 있다. 지금 칸에 남은 표식(새로고침, 옛 문서 칸)은 토큰과 상관없이 뗀다.
  // StrictMode에서 effect가 두 번 돌아도 한 번만 한다(두 번째에 방금 넣은 내 칸을 떼지 않게).
  useEffect(() => {
    if (mountChecked.current) return
    mountChecked.current = true
    if (hasDetailMark(window.history.state)) window.history.replaceState(withoutMark(window.history.state), '')
  }, [])

  useEffect(() => {
    const byBack = closedByBack.current
    closedByBack.current = false
    if (byBack && !open) return
    sync()
  }, [open])

  const handlePopState = useEffectEvent(() => {
    if (removing.current) {
      removing.current = false
      sync()
      return
    }
    const mine = isOwnMark(window.history.state)
    if (open && !mine) {
      closedByBack.current = true
      onBack()
    } else if (!open && mine) {
      window.history.replaceState(withoutMark(window.history.state), '')
    }
  })

  // 문서가 얼기 직전에 back()을 불러 popstate를 못 받은 경우의 안전장치. 보통은 할 일이 없다.
  const handlePageShow = useEffectEvent((e: PageTransitionEvent) => {
    if (!e.persisted) return
    removing.current = false
    sync()
  })

  useEffect(() => {
    const onPop = () => handlePopState()
    const onShow = (e: PageTransitionEvent) => handlePageShow(e)
    window.addEventListener('popstate', onPop)
    window.addEventListener('pageshow', onShow)
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('pageshow', onShow)
    }
  }, [])
}
