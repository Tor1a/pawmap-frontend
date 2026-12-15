import type { ReactNode } from 'react'
import type { Place } from '../../shared/api'
import { PlaceCard } from './PlaceCard'

type Props = {
  places: Place[] | undefined
  isPending: boolean
  isError: boolean
  onRetry: () => void
  selectedPlaceId: number | null
  onSelect: (id: number) => void
  /** 빈 목록 안내 아래 둘째 줄에 놓을 것(예: 장소 제보 보조 진입점). 없으면 안내 한 줄만 그린다 */
  emptyAction?: ReactNode
}

export function PlaceList({ places, isPending, isError, onRetry, selectedPlaceId, onSelect, emptyAction }: Props) {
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
  if (!places || places.length === 0) {
    const message = '이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.'
    if (!emptyAction) return <p className="list-message">{message}</p>
    return (
      <div className="list-message">
        <p className="list-message__text">{message}</p>
        {emptyAction}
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
