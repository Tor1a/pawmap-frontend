import type { MouseEvent, ReactNode, Ref } from 'react'
import { BackIcon } from './shared/ui/BackIcon'
import { CloseIcon } from './shared/ui/CloseIcon'
import { AccountMenu } from './features/auth/AccountMenu'
import type { Provider } from './features/auth/loginUrl'
import type { LocationStatus } from './features/map/useCurrentLocation'
import { useMapStore } from './features/map/useMapStore'
import { PetTypeFilter } from './features/place/PetTypeFilter'
import { PlaceFilterBar } from './features/place/PlaceFilterBar'
import type { PlaceFilters, PlaceFilterToggle } from './features/place/usePlaceFilters'
import { SubmissionEntry } from './features/submission/SubmissionEntry'
import type { PetType, SessionStatus } from './shared/api'
import type { MapStatus } from './shared/lib/mapStatus'
import { locationHint, RADIUS_CLAMPED_HINT } from './SidebarHeader'
import type { SheetMode } from './useSheetLayout'

type Props = {
  mode: SheetMode
  locationStatus: LocationStatus
  /** [내 위치] 성공 뒤 결과 줄 {위치}를 "현재 위치 주변"으로(PR-C 설계 v3 5절) */
  located: boolean
  /** 결과 줄의 장소 수. 아직 모르면(불러오는 중·오류) 수 없이 {위치}만 */
  count: number | undefined
  filterBar: {
    filters: PlaceFilters
    activeCount: number
    onSetPetType: (next: PetType | undefined) => void
    onToggleCategory: (category: NonNullable<PlaceFilters['category']>) => void
    onToggle: (key: PlaceFilterToggle) => void
    onReset: () => void
    firstCategoryRef?: Ref<HTMLButtonElement>
  }
  entry: { session: SessionStatus; mapStatus: MapStatus; active: boolean; onStart: () => void }
  /** 진입점 버튼. S-02 띠를 닫으면 여기로 포커스를 돌려준다 */
  entryRef?: Ref<HTMLButtonElement>
  onLogin: (provider: Provider) => void
  /** 임시 줄 안 누름을 먼저 받는다(내림에서 [로그인]을 누르면 중간으로, C1-0 v3 R-8) */
  onTempLineClickCapture?: (e: MouseEvent<HTMLDivElement>) => void
  /** 결과 줄 아래 [내 위치] 실패 안내(S-5b). R-01 다음에 놓인다 */
  locateNotice?: ReactNode
  /** 상세 머리 줄 [← 목록으로]·[✕]. 둘 다 상세를 닫는다(명세 3.1) */
  onCloseDetail: () => void
  /** 상세 머리 줄 [✕]. 이름이 없는 상세의 포커스 대체 자리라 조립 화면이 ref를 단다(C1-0 v3 F-1) */
  detailCloseRef?: Ref<HTMLButtonElement>
}

/**
 * 모바일 시트 머리(C1-0 v3 R-7). 화면 종류에 따라 셋 중 하나를 그린다.
 * - 목록: C1 임시 줄(브랜드·장소 제보·로그인) + 필터 2줄 + 결과 줄 + R-01 + S-5b
 * - 상세: 머리 줄 [← 목록으로] … [✕ 상세 닫기]. 상세 본문(.place-detail)의 감싸개가 아니다(성능 선택자, C1-0 v3 6절)
 * - 제보 근처 확인·양식(S-04~), 비로그인 위치 고르기: 임시 줄(로그인)만. 진입점은 제보 중이라 두지 않는다
 * - 위치 고르기(로그인): 비운다. 아래 막대가 머리 구실을 한다(F-2)
 * 임시 줄은 C1b에서 메뉴 서랍으로 옮겨 없어진다. 데스크톱은 SidebarHeader를 쓴다.
 */
export function SheetHead({
  mode,
  locationStatus,
  located,
  count,
  filterBar,
  entry,
  entryRef,
  onLogin,
  onTempLineClickCapture,
  locateNotice,
  onCloseDetail,
  detailCloseRef,
}: Props) {
  const searchLabel = useMapStore((s) => s.searchLabel)
  const explored = useMapStore((s) => s.explored)
  const radiusClamped = useMapStore((s) => s.radiusClamped)

  if (mode === 'pick') return null
  if (mode === 'detail') {
    return (
      <div className="sheet-head sheet-head--detail">
        <button type="button" className="sheet-head__back" onClick={onCloseDetail}>
          <BackIcon />
          목록으로
        </button>
        <button ref={detailCloseRef} type="button" className="sheet-head__close" aria-label="상세 닫기" onClick={onCloseDetail}>
          <CloseIcon />
        </button>
      </div>
    )
  }

  const list = mode === 'list'
  const tempLine = (
    <div className="sheet-head__brand" onClickCapture={onTempLineClickCapture}>
      <svg className="brand__mark" viewBox="0 0 24 24" aria-hidden="true">
        <ellipse cx="12" cy="15.5" rx="5" ry="4.2" />
        <circle cx="6.4" cy="10.2" r="2.1" />
        <circle cx="10" cy="7" r="2.1" />
        <circle cx="14" cy="7" r="2.1" />
        <circle cx="17.6" cy="10.2" r="2.1" />
      </svg>
      <h1 className="brand__name">멍냥지도</h1>
      {list && <SubmissionEntry {...entry} ref={entryRef} />}
      <AccountMenu onLogin={onLogin} />
    </div>
  )
  if (!list) return <div className="sheet-head">{tempLine}</div>

  const hint = locationHint({ locationStatus, explored, searchLabel, located })
  // 위치를 확인하는 동안은 줄 전체가 그 안내다(명세 2.3)
  const result = locationStatus === 'pending' && !located && !searchLabel ? hint : count === undefined ? hint : `${hint} · ${count}곳`

  return (
    <div className="sheet-head">
      {tempLine}
      <PlaceFilterBar
        filters={filterBar.filters}
        activeCount={filterBar.activeCount}
        onToggleCategory={filterBar.onToggleCategory}
        onToggle={filterBar.onToggle}
        onReset={filterBar.onReset}
        firstCategoryRef={filterBar.firstCategoryRef}
        disabled={entry.active}
      >
        <PetTypeFilter value={filterBar.filters.petType} onChange={filterBar.onSetPetType} disabled={entry.active} />
      </PlaceFilterBar>
      <p className="sheet-head__result">{result}</p>
      {radiusClamped && (
        <p className="sheet-head__hint" role="status">
          {RADIUS_CLAMPED_HINT}
        </p>
      )}
      {locateNotice}
    </div>
  )
}
