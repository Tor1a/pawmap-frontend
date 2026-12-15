import type { Place } from '../../shared/api'
import { USER_SUBMITTED_BADGE } from './copy'
import { categoryLabel, PET_TYPE_LABEL } from './labels'
import './place.css'

type Props = {
  place: Place
  selected: boolean
  onSelect: (id: number) => void
}

export function PlaceCard({ place, selected, onSelect }: Props) {
  return (
    <button type="button" className="place-card" aria-current={selected || undefined} onClick={() => onSelect(place.id)}>
      <span className="place-card__name">{place.name}</span>
      <span className="place-card__category">
        {categoryLabel(place.category)}
        {place.userSubmitted && <span className="user-badge">{USER_SUBMITTED_BADGE}</span>}
        {place.petDedicated && <span className="dedicated-badge">반려동물 전용</span>}
      </span>
      {place.address && <span className="place-card__address">{place.address}</span>}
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
}
