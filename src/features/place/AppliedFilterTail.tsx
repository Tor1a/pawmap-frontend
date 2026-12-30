import { appliedFilterNames } from './appliedFilters'
import type { PlaceFilters } from './usePlaceFilters'
import './place.css'

/**
 * 결과 줄 꼬리(D4). "{위치} · {N}곳" 바로 뒤 같은 줄에 켠 필터 이름을 칩 줄 순서로 잇는다. 누르는 것이 아니다.
 * 곳 수가 보일 때만 그린다: 그 판단은 부르는 쪽(결과 줄의 곳 수 갈래)이 한다.
 * 칩의 aria-pressed와 결과 알림이 이미 읽히므로 화면 낭독기에는 숨긴다. 켠 필터가 없으면 그리지 않는다.
 */
export function AppliedFilterTail({ filters }: { filters: PlaceFilters }) {
  const names = appliedFilterNames(filters)
  if (names.length === 0) return null
  return (
    <span className="applied-tail" aria-hidden="true">
      {names.join(' · ')}
    </span>
  )
}
