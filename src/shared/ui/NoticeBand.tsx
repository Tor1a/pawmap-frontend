import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react'
import { CloseIcon } from './CloseIcon'
import { NOTICE_CLOSE, NOTICE_KIND } from './copy'
import './ui.css'

export type NoticeTone = keyof typeof NOTICE_KIND

type Props = {
  tone: NoticeTone
  /** 문구(한두 문단) */
  children: ReactNode
  /** 문구 아래 동작 버튼 줄. 버튼은 review-button + review-button--touch로 넘긴다 */
  actions?: ReactNode
  /** 주면 ✕ 버튼을 그린다. 닫은 뒤 포커스를 어디로 돌릴지는 부르는 쪽이 정한다 */
  onClose?: () => void
  /** 나타날 때 띠로 포커스를 옮긴다 */
  focusOnMount?: boolean
  /** 이미 떠 있는 띠로 다시 포커스를 옮길 때 쓴다 */
  ref?: Ref<HTMLDivElement>
  /** 놓는 자리 수정자(예: notice-band--above, reviews__band) */
  className?: string
}

/**
 * 안내 띠. 성공·정보는 status, 오류는 alert로 읽힌다.
 * 시간이 지나도 사라지지 않는다. ✕를 누르거나 부르는 쪽이 다음 행동에서 내린다.
 */
export function NoticeBand({ tone, children, actions, onClose, focusOnMount = false, ref, className }: Props) {
  const bandRef = useRef<HTMLDivElement>(null)
  useImperativeHandle(ref, () => bandRef.current as HTMLDivElement, [])

  useEffect(() => {
    if (focusOnMount) bandRef.current?.focus()
  }, [focusOnMount])

  return (
    <div ref={bandRef} className={['notice-band', `notice-band--${tone}`, className].filter(Boolean).join(' ')} role={tone === 'error' ? 'alert' : 'status'} tabIndex={-1}>
      <span className="notice-band__kind">{NOTICE_KIND[tone]}</span>
      <div className="notice-band__body">
        {children}
        {actions && <div className="notice-band__actions">{actions}</div>}
      </div>
      {onClose && (
        <button type="button" className="notice-band__close" aria-label={NOTICE_CLOSE} onClick={onClose}>
          <CloseIcon />
        </button>
      )}
    </div>
  )
}
