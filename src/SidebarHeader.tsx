import { AccountMenu } from './features/auth/AccountMenu'
import type { Provider } from './features/auth/loginUrl'
import { LocationSearch } from './features/location-search/LocationSearch'
import type { LocationStatus } from './features/map/useCurrentLocation'
import type { Ref } from 'react'
import { useMapStore } from './features/map/useMapStore'
import { AppliedFilterTail } from './features/place/AppliedFilterTail'
import { PetTypeFilter } from './features/place/PetTypeFilter'
import { PlaceFilterBar } from './features/place/PlaceFilterBar'
import type { PlaceFilters, PlaceFilterToggle } from './features/place/usePlaceFilters'
import { SEARCH_DISABLED } from './features/submission/copy'
import { SubmissionEntry } from './features/submission/SubmissionEntry'
import type { LocationCandidate, PetType, SessionStatus } from './shared/api'
import { MAX_RADIUS_M } from './shared/lib/geo'
import type { MapStatus } from './shared/lib/mapStatus'
import { BackIcon } from './shared/ui/BackIcon'
import { CloseIcon } from './shared/ui/CloseIcon'

const LOCATION_HINT = {
  pending: '현재 위치를 확인하는 중…',
  granted: '현재 위치 주변',
  fallback: '현재 위치를 쓸 수 없어 서울시청 주변을 보여줘요',
  skipped: '지도에서 보고 있는 위치 주변',
} as const

// 문구 R-01(docs/design/explore-filters.md 1.5). 거리는 상한 값에서 만든다.
export const RADIUS_CLAMPED_HINT = `지도 중심에서 ${MAX_RADIUS_M / 1000}km 안의 장소만 보여요. 원 밖은 지도를 옮기면 보이고, 확대하면 화면 전체가 범위 안에 들어와요.`

/**
 * 지금 보고 있는 곳을 말하는 위치 힌트(데스크톱 머리 힌트, 모바일 결과 줄의 {위치}, 명세 2.3).
 * - located: [내 위치]가 성공한 뒤(모바일만). 검색·탐색보다 먼저 "현재 위치 주변"(PR-C 설계 v3 5절)
 * - 지명 검색으로 옮겼으면 "{지명} 주변"
 * - 지도를 직접 옮긴 뒤에는 현재 위치가 아니라 보고 있는 곳이 기준이다
 */
// 시트 머리(SheetHead) 결과 줄과 함께 쓰는 계산이라 이 파일에 둔다(PR-C 설계 v3 3.2, 새 파일을 만들지 않음).
// eslint-disable-next-line react/only-export-components
export function locationHint({
  locationStatus,
  explored,
  searchLabel,
  located,
}: {
  locationStatus: LocationStatus
  explored: boolean
  searchLabel: string | null
  located: boolean
}): string {
  if (located) return LOCATION_HINT.granted
  if (searchLabel) return `${searchLabel} 주변`
  const hintStatus = explored && (locationStatus === 'granted' || locationStatus === 'fallback') ? 'skipped' : locationStatus
  return LOCATION_HINT[hintStatus]
}

type Props = {
  locationStatus: LocationStatus
  /** [내 위치] 성공 표시. 데스크톱에는 늘 거짓을 넘긴다(isMobile && located, C1-0 v3 9.1 (3)) */
  located?: boolean
  /** 결과 줄의 장소 수. 아직 모르면(불러오는 중·오류) 수 없이 {위치}만(모바일 결과 줄과 같음) */
  count?: number
  /** 결과 줄. 제보를 연 버튼이 사라졌을 때의 포커스 대체 자리다(G-1 1) */
  resultRef?: Ref<HTMLParagraphElement>
  onSelectLocation: (candidate: LocationCandidate) => void
  /** 탐색 필터(업종·조건·반려동물 종류)와 초기화 */
  filterBar: {
    filters: PlaceFilters
    activeCount: number
    onSetPetType: (next: PetType | undefined) => void
    onToggleCategory: (category: NonNullable<PlaceFilters['category']>) => void
    onToggle: (key: PlaceFilterToggle) => void
    onReset: () => void
    /** 초기화 뒤 포커스를 옮길 첫 업종 칩 */
    firstCategoryRef?: Ref<HTMLButtonElement>
  }
  /** 상세가 열린 동안 브랜드 줄과 상세 머리 줄만 남기고 머리를 접는다(명세 3.2) */
  collapsed: boolean
  /** 제보 진입점과 제보 중 검색·필터 비활성 */
  submission: {
    entry: { session: SessionStatus; mapStatus: MapStatus; active: boolean; onStart: () => void }
    searchDisabled: boolean
    filterDisabled: boolean
  }
  /** 머리 진입점 버튼. S-02 띠를 닫으면 여기로 포커스를 돌려준다 */
  entryRef?: Ref<HTMLButtonElement>
  /** 머리 '로그인'에서 제공자를 골랐을 때. 조립 쪽이 초안 저장과 로그인 시작을 잇는다(설계안 1.4절) */
  onLogin: (provider: Provider) => void
  /** 상세 머리 줄 [← 목록으로]·[✕]. 둘 다 상세를 닫는다(명세 3.2, 모바일 SheetHead와 같음) */
  onCloseDetail: () => void
  /** 상세 머리 줄 [✕]. 이름이 없는 상세의 포커스 대체 자리라 조립 화면이 ref를 단다(C1-0 v3 F-1) */
  detailCloseRef?: Ref<HTMLButtonElement>
  /**
   * 반경 상한 안내(R-01)를 role 없이 그린다(글은 그대로 보임). [지도 넓게 보기]를 기다리는 동안 안내가 나타나면 참이다.
   * 넓힌 뒤 알림(W) 하나만 읽히게 한다(디자인팀장 결정 (다)). 기본은 지금처럼 status
   */
  clampHintQuiet?: boolean
}

// 사이드바 머리: 브랜드·로그인, 지명 검색, 탐색 필터, 장소 제보 진입점, 결과 줄·반경 상한 안내를 조립한다(G-1 4 순서).
// 상세가 열린 동안(collapsed)은 브랜드 줄 바로 아래에 상세 머리 줄을 그리고 나머지를 숨긴다. 본문 스크롤 밖이다(명세 3.2).
export function SidebarHeader({
  locationStatus,
  located = false,
  count,
  resultRef,
  onSelectLocation,
  filterBar,
  collapsed,
  submission,
  entryRef,
  onLogin,
  onCloseDetail,
  detailCloseRef,
  clampHintQuiet = false,
}: Props) {
  const searchLabel = useMapStore((s) => s.searchLabel)
  const explored = useMapStore((s) => s.explored)
  const radiusClamped = useMapStore((s) => s.radiusClamped)
  const hint = locationHint({ locationStatus, explored, searchLabel, located })
  // 모바일 결과 줄(SheetHead)과 같은 식이다(G-1 4). 위치를 확인하는 동안은 줄 전체가 그 안내다(명세 2.3)
  // 곳 수 갈래에서만 켠 필터 꼬리(D4)를 붙인다(모바일 결과 줄과 같은 규칙)
  const result =
    locationStatus === 'pending' && !located && !searchLabel ? (
      hint
    ) : count === undefined ? (
      hint
    ) : (
      <>
        <span className="sidebar__count">{`${hint} · ${count}곳`}</span>
        <AppliedFilterTail filters={filterBar.filters} />
      </>
    )

  return (
    <header className={collapsed ? 'sidebar__header sidebar__header--collapsed' : 'sidebar__header'}>
      <div className="brand">
        <svg className="brand__mark" viewBox="0 0 24 24" aria-hidden="true">
          <ellipse cx="12" cy="15.5" rx="5" ry="4.2" />
          <circle cx="6.4" cy="10.2" r="2.1" />
          <circle cx="10" cy="7" r="2.1" />
          <circle cx="14" cy="7" r="2.1" />
          <circle cx="17.6" cy="10.2" r="2.1" />
        </svg>
        <h1 className="brand__name">멍냥지도</h1>
        <AccountMenu onLogin={onLogin} />
      </div>
      {collapsed && (
        <div className="sidebar__detail-head">
          <button type="button" className="sidebar__back" onClick={onCloseDetail}>
            <BackIcon />
            목록으로
          </button>
          <button ref={detailCloseRef} type="button" className="sidebar__close" aria-label="상세 닫기" onClick={onCloseDetail}>
            <CloseIcon />
          </button>
        </div>
      )}
      <div className="sidebar__tools" hidden={collapsed}>
        <LocationSearch onSelect={onSelectLocation} disabled={submission.searchDisabled} disabledPlaceholder={SEARCH_DISABLED} />
        <PlaceFilterBar
          filters={filterBar.filters}
          activeCount={filterBar.activeCount}
          onToggleCategory={filterBar.onToggleCategory}
          onToggle={filterBar.onToggle}
          onReset={filterBar.onReset}
          firstCategoryRef={filterBar.firstCategoryRef}
          disabled={submission.filterDisabled}
        >
          <PetTypeFilter value={filterBar.filters.petType} onChange={filterBar.onSetPetType} disabled={submission.filterDisabled} />
        </PlaceFilterBar>
        {/* 반려동물 필터가 탐색 필터 줄 안으로 옮겨 가서 진입점은 그 아래 줄 오른쪽에 홀로 놓인다. */}
        <SubmissionEntry {...submission.entry} ref={entryRef} />
        {/* 결과 줄 → R-01 → (위치 안내 줄). 옛 검색 위 {위치} 줄을 대신한다(G-1 4). 곳 수 뒤에 켠 필터 꼬리(D4) */}
        <p ref={resultRef} className="sidebar__result" tabIndex={-1}>
          {result}
        </p>
        {radiusClamped && (
          <p className="sidebar__hint" role={clampHintQuiet ? undefined : 'status'}>
            {RADIUS_CLAMPED_HINT}
          </p>
        )}
      </div>
    </header>
  )
}
