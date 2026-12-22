import type { ReactNode } from 'react'
import { PICK_CONFIRM, PICK_GUIDE, PICK_HINT } from './copy'

type Props = {
  /** 비로그인이면 보조 안내 대신 단계 맨 위 띠가 보인다 */
  showHint: boolean
  onConfirm: () => void
  /** 안내와 버튼 줄 사이에 둘 한 줄(모바일 [내 위치] 실패 안내 S-5b). 없으면 아무것도 그리지 않는다 */
  pickNotice?: ReactNode
}

/** S-03 위치 고르기 본문. 핀은 지도 가운데에 고정돼 있어 "이 위치로 정하기"는 늘 누를 수 있다. */
export function PickStep({ showHint, onConfirm, pickNotice }: Props) {
  return (
    <>
      <p className="submission-step__text submission-pick__guide">{PICK_GUIDE}</p>
      {showHint && <p className="submission-step__status submission-pick__hint">{PICK_HINT}</p>}
      {pickNotice}
      <div className="submission-step__actions submission-pick__actions">
        <button type="button" className="review-button review-button--primary review-button--touch" onClick={onConfirm}>
          {PICK_CONFIRM}
        </button>
      </div>
    </>
  )
}
