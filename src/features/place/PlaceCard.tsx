import { memo } from 'react'
import type { Place } from '../../shared/api'
import { USER_SUBMITTED_BADGE } from './copy'
import { FeeValue, SizeValue } from './FactValue'
import { categoryLabel, DEDICATED_BADGE, MFDS_BADGE, PET_TYPE_LABEL, SIZE_PREFIX } from './labels'
import { isMfdsRegistered } from './placeFacts'
import './place.css'

type Props = {
  place: Place
  selected: boolean
  onSelect: (id: number) => void
}

/**
 * 목록 카드. 선택이 바뀌어도 바뀐 카드만 다시 그리도록 memo로 감싼다(A3).
 * place는 같은 조회 결과면 같은 객체이고, onSelect는 PlaceList가 참조를 고정해 넘긴다.
 */
export const PlaceCard = memo(function PlaceCard({ place, selected, onSelect }: Props) {
  return (
    <button
      type="button"
      className="place-card"
      // 모바일에서 상세를 닫은 뒤 연 카드로 포커스를 돌릴 때 찾는다(useSelectionScroll).
      data-place-id={place.id}
      aria-current={selected || undefined}
      onClick={() => onSelect(place.id)}
    >
      <span className="place-card__name">{place.name}</span>
      <span className="place-card__category">
        {categoryLabel(place.category)}
        {place.userSubmitted && <span className="user-badge">{USER_SUBMITTED_BADGE}</span>}
        {place.petDedicated && <span className="dedicated-badge">{DEDICATED_BADGE}</span>}
        {isMfdsRegistered(place) && <span className="mfds-badge">{MFDS_BADGE}</span>}
      </span>
      {place.address && <span className="place-card__address">{place.address}</span>}
      {/* 요금 값은 "요금"을 품고 있어 앞 글자를 붙이지 않는다(명세 1.2, A-1). */}
      <span className="place-card__facts">
        <span className="place-card__size">
          <span className="place-card__prefix">{SIZE_PREFIX} </span>
          <SizeValue value={place.sizeAllowance} />
        </span>
        {' · '}
        <span className="place-card__fee">
          <FeeValue value={place.extraFeeStatus} />
        </span>
      </span>
      <span className="place-card__pets">
        {place.allowedPets.map((pet) => (
          <span key={pet} className="pet-badge">
            {PET_TYPE_LABEL[pet]}
          </span>
        ))}
      </span>
      {place.reviewSummary.reviewCount > 0 && (
        <span className="place-card__reviews">
          {`리뷰 ${place.reviewSummary.reviewCount} · 또 가고 싶어요 ${place.reviewSummary.revisitCount}`}
        </span>
      )}
    </button>
  )
})
