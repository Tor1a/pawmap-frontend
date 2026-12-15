import { useEffect, useId, useRef } from 'react'
import { CONFIRM_DISCARD } from './copy'

type Props = {
  onDiscard: () => void
  onKeep: () => void
}

/**
 * 중단 확인(S-14). 입력한 내용이 있을 때 그만두기·마커·근처 항목을 누르면 단계 머리 아래에 뜬다.
 * 나타나면 "계속 쓰기"로 포커스를 옮기고, Esc는 "계속 쓰기"와 같다.
 */
export function ConfirmBox({ onDiscard, onKeep }: Props) {
  const questionId = useId()
  const keepRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    keepRef.current?.focus()
  }, [])

  return (
    <div
      className="confirm-box"
      role="group"
      aria-labelledby={questionId}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onKeep()
      }}
    >
      <p id={questionId} className="confirm-box__question">
        {CONFIRM_DISCARD.question}
      </p>
      <div className="confirm-box__actions">
        <button type="button" className="review-button review-button--touch" onClick={onDiscard}>
          {CONFIRM_DISCARD.discard}
        </button>
        <button ref={keepRef} type="button" className="review-button review-button--primary review-button--touch" onClick={onKeep}>
          {CONFIRM_DISCARD.keep}
        </button>
      </div>
    </div>
  )
}
