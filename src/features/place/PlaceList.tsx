import type { Place } from '../../shared/api'
import { PlaceCard } from './PlaceCard'

type Props = {
  places: Place[] | undefined
  isPending: boolean
  isError: boolean
  onRetry: () => void
  selectedPlaceId: number | null
  onSelect: (id: number) => void
}

export function PlaceList({ places, isPending, isError, onRetry, selectedPlaceId, onSelect }: Props) {
  if (isPending) return <p className="list-message" role="status">주변 장소를 찾는 중…</p>
  if (isError)
    return (
      <div className="list-message" role="alert">
        장소를 불러오지 못했습니다.{' '}
        <button type="button" onClick={onRetry}>
          다시 시도
        </button>
      </div>
    )
  if (!places || places.length === 0)
    return <p className="list-message">이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.</p>

  return (
    <ul className="place-list" aria-label="장소 목록">
      {places.map((place) => (
        <li key={place.id}>
          <PlaceCard place={place} selected={place.id === selectedPlaceId} onSelect={onSelect} />
        </li>
      ))}
    </ul>
  )
}
