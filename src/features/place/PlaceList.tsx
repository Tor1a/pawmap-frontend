import { useCallback, useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Place } from '../../shared/api'
import type { RelaxKey, RelaxOption } from './appliedFilters'
import { EmptyResult } from './EmptyResult'
import { LIST_MESSAGE } from './labels'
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
  /**
   * 필터를 켠 0곳의 원인과 행동(D5·D10). 조립 화면이 거른 목록이 0곳일 때 계산해 넘긴다. 여기서는 다시 계산하지 않는다.
   * 없으면 원인 묶음 없는 S-3이다. 필터가 꺼진 0곳은 이 값과 상관없이 S-2다
   */
  emptyResult?: {
    options: RelaxOption[]
    nearbyEmpty: boolean
    onRelax: (key: RelaxKey) => void
    /** 넓힐 수 있을 때만(지도 준비됨 + 상한 아님) */
    onWiden?: () => void
    headResetUsable?: boolean
    countPending?: boolean
  }
}

const noop = () => {}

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
  emptyResult,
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
  if (!places || places.length === 0)
    return (
      <EmptyResult
        options={filtersActive ? (emptyResult?.options ?? []) : []}
        nearbyEmpty={!filtersActive || (emptyResult?.nearbyEmpty ?? false)}
        onRelax={emptyResult?.onRelax ?? noop}
        onResetFilters={onResetFilters}
        onWiden={emptyResult?.onWiden}
        clampedKm={clampedKm}
        headResetUsable={emptyResult?.headResetUsable}
        countPending={emptyResult?.countPending}
        emptyAction={emptyAction}
      />
    )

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
