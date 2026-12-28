import { useEffect, useId, useRef, useState } from 'react'
import { useLoginStartOptions } from '../lib/loginStart'
import './ui.css'

type Look = 'touch' | 'primary' | 'header'

type Props = {
  /** 바로 옆 안내 문장 id. aria-describedby로 묶는다. 옆 문장이 없으면 생략 */
  describedBy?: string
  /** touch = 띠·안내 옆(44px), primary = 주 버튼, header = 브랜드 줄(account__ 클래스 유지) */
  look?: Look
  /** 펼친 직후 부른다 */
  onExpand?: () => void
}

const CLASSES: Record<Look, { button: string; providers: string; provider: (key: string) => string }> = {
  touch: {
    button: 'review-button review-button--touch',
    providers: 'login-start__providers',
    provider: () => 'review-button review-button--touch',
  },
  primary: {
    button: 'review-button review-button--primary review-button--touch',
    providers: 'login-start__providers',
    provider: () => 'review-button review-button--touch',
  },
  header: {
    button: 'account__button',
    providers: 'account__providers',
    provider: (key) => `account__provider account__provider--${key}`,
  },
}

/** overflow-y가 auto·scroll·hidden인 가장 가까운 조상. 코드 스크롤은 hidden 상자도 받는다. */
function scrollParentOf(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/auto|scroll|hidden/.test(getComputedStyle(node).overflowY)) return node
  }
  return null
}

/**
 * [로그인]: 누르면 바로 뒤에 제공자 줄을 펼친다(다시 누르면 접음). 띠를 닫거나 요청을 보내지 않는다.
 * 제공자를 고르면 그 옵션의 start()만 부른다. 옵션은 LoginStartContext에서 받는다.
 */
export function LoginStart({ describedBy, look = 'touch', onExpand }: Props) {
  const options = useLoginStartOptions()
  const [open, setOpen] = useState(false)
  const groupId = useId()
  const groupRef = useRef<HTMLDivElement>(null)
  const classes = CLASSES[look]

  // 펼친 줄이 보이는 영역 밖이면 필요한 만큼만 스크롤한다(설계안 L-5).
  // 머리 모양은 제공자 줄이 떠 있는 상자라(account__providers) 스크롤하지 않는다.
  useEffect(() => {
    const group = groupRef.current
    if (!open || look === 'header' || !group) return
    group.scrollIntoView?.({ block: 'nearest' })
    // L-5a: 모바일 시트 중간 단계는 본문 상자가 화면 아래로 이어져 nearest가 움직이지 않는다.
    // 화면 아래끝(안전 영역 위)을 넘친 만큼 가장 가까운 스크롤 조상을 올린다. 펼칠 때 한 번만 한다.
    const margin = parseFloat(getComputedStyle(group).scrollMarginBottom) || 0
    const over = group.getBoundingClientRect().bottom + margin - window.innerHeight
    const scroller = over > 0 ? scrollParentOf(group) : null
    if (scroller) scroller.scrollTop += over
  }, [open, look])

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next) onExpand?.()
  }

  return (
    <>
      <button
        type="button"
        className={classes.button}
        aria-expanded={open}
        aria-controls={open ? groupId : undefined}
        aria-describedby={describedBy}
        onClick={toggle}
      >
        로그인
      </button>
      {open && (
        <div ref={groupRef} id={groupId} className={classes.providers} role="group" aria-label="로그인 방법">
          {options.map((option) => (
            <button
              key={option.key}
              type="button"
              className={classes.provider(option.key)}
              disabled={option.disabledReason !== undefined}
              title={option.disabledReason}
              onClick={option.start}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </>
  )
}
