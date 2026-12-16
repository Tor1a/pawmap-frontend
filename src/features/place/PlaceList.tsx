import type { Place } from '../../shared/api'
import { FILTER_LABEL, LIST_MESSAGE } from './labels'
import { PlaceCard } from './PlaceCard'

type Props = {
  /** 화면 필터로 이미 거른 목록 */
  places: Place[] | undefined
  isPending: boolean
  isError: boolean
  onRetry: () => void
  selectedPlaceId: number | null
  onSelect: (id: number) => void
  /** 켜진 필터(반려동물 종류 포함)가 하나라도 있는지 */
  filtersActive: boolean
  onResetFilters: () => void
  /** 조회 반경이 상한에 걸렸으면 그 거리(km). 지도 기능을 import하지 않도록 App이 넘긴다. */
  clampedKm?: number
}

export function PlaceList({
  places,
  isPending,
  isError,
  onRetry,
  selectedPlaceId,
  onSelect,
  filtersActive,
  onResetFilters,
  clampedKm,
}: Props) {
  if (isPending)
    return (
      <p className="list-message" role="status">
        {filtersActive ? LIST_MESSAGE.loadingFiltered : LIST_MESSAGE.loading}
      </p>
    )
  if (isError)
    return (
      <div className="list-message" role="alert">
        <p className="list-message__title">{LIST_MESSAGE.error}</p>
        <p className="list-message__hint">{filtersActive ? LIST_MESSAGE.errorFilteredHint : LIST_MESSAGE.errorHint}</p>
        <button type="button" className="list-message__action" onClick={onRetry}>
          {LIST_MESSAGE.retry}
        </button>
      </div>
    )
  if (!places || places.length === 0) {
    if (!filtersActive) return <p className="list-message">{LIST_MESSAGE.empty}</p>
    // 필터 결과 0곳은 오류가 아니므로 role="alert"를 쓰지 않는다(AC-0-1).
    return (
      <div className="list-message">
        <p className="list-message__title">{LIST_MESSAGE.emptyFiltered}</p>
        <p className="list-message__hint">
          {clampedKm === undefined ? LIST_MESSAGE.emptyFilteredHint : LIST_MESSAGE.emptyFilteredClampedHint(clampedKm)}
        </p>
        <button type="button" className="list-message__action" onClick={onResetFilters}>
          {FILTER_LABEL.reset}
        </button>
      </div>
    )
  }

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
