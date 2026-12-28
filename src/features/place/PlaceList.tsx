import { useCallback, useLayoutEffect, useRef, type ReactNode } from 'react'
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
  /** 빈 목록 안내 아래에 놓을 것(예: 장소 제보 보조 진입점). 필터 유무와 관계없이 빈 목록의 마지막 줄에 그린다 */
  emptyAction?: ReactNode
  /** 장소가 있을 때 목록 바로 뒤(<ul> 밖)에 놓을 것(예: 목록 끝 장소 제보 진입점, C1b). 카드 선택자에 섞이지 않게 목록 밖에 둔다 */
  listEnd?: ReactNode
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
  emptyAction,
  listEnd,
}: Props) {
  // 부모가 렌더마다 새 onSelect를 넘겨도 카드(memo)가 다시 그려지지 않게 참조를 고정한다(A3).
  // 누를 때는 ref로 최신 onSelect를 부른다.
  const onSelectRef = useRef(onSelect)
  useLayoutEffect(() => {
    onSelectRef.current = onSelect
  })
  const selectStable = useCallback((id: number) => onSelectRef.current(id), [])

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
    if (!filtersActive) {
      if (!emptyAction) return <p className="list-message">{LIST_MESSAGE.empty}</p>
      return (
        <div className="list-message">
          <p className="list-message__text">{LIST_MESSAGE.empty}</p>
          {emptyAction}
        </div>
      )
    }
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
        {emptyAction}
      </div>
    )
  }

  const list = (
    <ul className="place-list" aria-label="장소 목록">
      {places.map((place) => (
        <li key={place.id}>
          <PlaceCard place={place} selected={place.id === selectedPlaceId} onSelect={selectStable} />
        </li>
      ))}
    </ul>
  )
  if (!listEnd) return list
  return (
    <>
      {list}
      {listEnd}
    </>
  )
}
