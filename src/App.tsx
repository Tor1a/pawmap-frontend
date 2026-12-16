import { useLayoutEffect, useRef, useState } from 'react'
import { AccountMenu } from './features/auth/AccountMenu'
import { startLogin } from './features/auth/loginUrl'
import { useRestoreSession } from './features/auth/useAuthActions'
import { LocationSearch } from './features/location-search/LocationSearch'
import { KakaoMap } from './features/map/KakaoMap'
import { useCurrentLocation } from './features/map/useCurrentLocation'
import { useMapStore } from './features/map/useMapStore'
import { PetTypeFilter } from './features/place/PetTypeFilter'
import { PlaceDetail } from './features/place/PlaceDetail'
import { PlaceFilterBar } from './features/place/PlaceFilterBar'
import { ReviewSection } from './features/review/ReviewSection'
import { PlaceList } from './features/place/PlaceList'
import { usePlaceFilters } from './features/place/usePlaceFilters'
import { usePlaces } from './features/place/usePlaces'
import { nextFilterChange, useFilterAnnouncement, type FilterChangeSignal } from './features/place/useFilterAnnouncement'
import { useSelectionScroll } from './features/place/useSelectionScroll'
import type { LocationCandidate } from './shared/api'
import { MAX_RADIUS_M } from './shared/lib/geo'
import { useIsBodyScrollDesktop, useIsMobile, useIsShortDesktop } from './shared/lib/useMediaQuery'
import './App.css'

const LOCATION_HINT = {
  pending: '현재 위치를 확인하는 중…',
  granted: '현재 위치 주변',
  fallback: '현재 위치를 쓸 수 없어 서울시청 주변을 보여줘요',
  skipped: '지도에서 보고 있는 위치 주변',
} as const

// 문구 R-01(docs/design/explore-filters.md 1.5). 거리는 상한 값에서 만든다.
const RADIUS_CLAMPED_HINT = `지도 중심에서 ${MAX_RADIUS_M / 1000}km 안의 장소만 보여요. 원 밖은 지도를 옮기면 보이고, 확대하면 화면 전체가 범위 안에 들어와요.`

// 지도(features/map)와 장소(features/place)를 조립하는 화면.
// 두 기능은 서로를 import하지 않고, 이 컴포넌트가 props로 연결한다.
function App() {
  useRestoreSession()
  const locationStatus = useCurrentLocation()
  const center = useMapStore((s) => s.center)
  const radius = useMapStore((s) => s.radius)
  const radiusClamped = useMapStore((s) => s.radiusClamped)
  const markExplored = useMapStore((s) => s.markExplored)
  const focusLocation = useMapStore((s) => s.focusLocation)
  const searchLabel = useMapStore((s) => s.searchLabel)
  const explored = useMapStore((s) => s.explored)
  const jumpId = useMapStore((s) => s.jumpId)
  const [selectedPlaceId, setSelectedPlaceId] = useState<number | null>(null)
  const firstCategoryRef = useRef<HTMLButtonElement>(null)
  // 필터를 바꾼 신호(결과 알림용). 조회 결과는 아래 usePlaces 뒤에 읽는다.
  const [filterChange, setFilterChange] = useState<FilterChangeSignal | null>(null)
  // 상세에 표시된 장소가 새 필터에 맞지 않을 수 있으므로 어떤 필터든 바뀌면 선택을 해제한다.
  const { filters, activeCount, setPetType, toggleCategory, toggle, reset } = usePlaceFilters((kind) => {
    setSelectedPlaceId(null)
    setFilterChange((prev) => nextFilterChange(prev, kind))
  })

  // 지도를 직접 옮긴 뒤에는 현재 위치가 아니라 보고 있는 곳이 기준이다.
  const hintStatus = explored && (locationStatus === 'granted' || locationStatus === 'fallback') ? 'skipped' : locationStatus

  const places = usePlaces({ center, radius, jumpId, filters })
  const isMobile = useIsMobile()
  const isShortDesktop = useIsShortDesktop()
  const isBodyScrollDesktop = useIsBodyScrollDesktop()
  // 상세를 여닫을 때 위치를 저장·복원하는 바깥 스크롤: 모바일은 사이드바, 높이 600 이하 데스크톱은 본문.
  const outerScroll = isMobile ? 'sidebar' : isBodyScrollDesktop ? 'body' : null
  const { sidebarRef, bodyRef, listRef, scrollOnSelect, scrollOnReset } = useSelectionScroll(selectedPlaceId, places.data, outerScroll)
  // 모바일과 높이 700 이하 데스크톱에서 상세가 열린 동안은 브랜드 줄만 남기고 머리를 접는다(명세 1.3, 1.3-1 규칙 1).
  const headCollapsed = selectedPlaceId !== null && (isMobile || isShortDesktop)
  const filterAnnouncement = useFilterAnnouncement({
    change: filterChange,
    filtersActive: activeCount > 0,
    count: places.data?.length,
    settled: !places.isFetching && !places.isPlaceholderData,
    isError: places.isError,
  })

  // 다시 시도 버튼은 조회 중 문단으로 바뀌며 사라지므로 포커스를 목록 영역으로 옮긴다.
  const retryPlaces = () => {
    void places.refetch()
    listRef.current?.focus()
  }

  // 초기화 버튼은 사라지므로 포커스를 첫 업종 칩으로 옮긴다(필터 줄·0곳 안내 두 곳 모두).
  // 모바일에서는 접힌 머리가 다시 펴진 뒤라야 칩에 포커스할 수 있으므로 그린 뒤에 옮긴다.
  const focusFirstChip = useRef(false)
  const resetFilters = () => {
    reset()
    scrollOnReset()
    focusFirstChip.current = true
  }
  useLayoutEffect(() => {
    if (!focusFirstChip.current) return
    focusFirstChip.current = false
    firstCategoryRef.current?.focus()
  })

  const selectPlace = (id: number) => {
    markExplored()
    setSelectedPlaceId(id)
    scrollOnSelect(id)
  }

  const selectLocation = (c: LocationCandidate) => {
    focusLocation({ lat: c.lat, lng: c.lng }, c.name)
    setSelectedPlaceId(null)
  }

  return (
    <div className="layout">
      <aside ref={sidebarRef} className="sidebar">
        <header className={headCollapsed ? 'sidebar__header sidebar__header--collapsed' : 'sidebar__header'}>
          <div className="brand">
            <svg className="brand__mark" viewBox="0 0 24 24" aria-hidden="true">
              <ellipse cx="12" cy="15.5" rx="5" ry="4.2" />
              <circle cx="6.4" cy="10.2" r="2.1" />
              <circle cx="10" cy="7" r="2.1" />
              <circle cx="14" cy="7" r="2.1" />
              <circle cx="17.6" cy="10.2" r="2.1" />
            </svg>
            <h1 className="brand__name">멍냥지도</h1>
            <AccountMenu onLogin={(provider) => startLogin(provider)} />
          </div>
          <div className="sidebar__tools" hidden={headCollapsed}>
            <p className="sidebar__hint">{searchLabel ? `${searchLabel} 주변` : LOCATION_HINT[hintStatus]}</p>
            {radiusClamped && (
              <p className="sidebar__hint" role="status">
                {RADIUS_CLAMPED_HINT}
              </p>
            )}
            <LocationSearch onSelect={selectLocation} />
            <PlaceFilterBar
              filters={filters}
              activeCount={activeCount}
              onToggleCategory={toggleCategory}
              onToggle={toggle}
              onReset={resetFilters}
              firstCategoryRef={firstCategoryRef}
            >
              <PetTypeFilter value={filters.petType} onChange={setPetType} />
            </PlaceFilterBar>
          </div>
        </header>
        <div ref={bodyRef} className="sidebar__body" data-testid="panel-scroll">
          {selectedPlaceId !== null && (
            <PlaceDetail
              // 장소가 바뀌면 상세 상자를 새로 만들어 이전 장소의 스크롤 위치가 남지 않게 한다(요약이 첫 화면에 보이게).
              key={selectedPlaceId}
              placeId={selectedPlaceId}
              onClose={() => setSelectedPlaceId(null)}
            >
              <ReviewSection key={selectedPlaceId} placeId={selectedPlaceId} />
            </PlaceDetail>
          )}
          <div ref={listRef} className="sidebar__list" data-testid="list-scroll" tabIndex={-1}>
            <PlaceList
              places={places.data}
              isPending={places.isPending}
              isError={places.isError}
              onRetry={retryPlaces}
              selectedPlaceId={selectedPlaceId}
              onSelect={selectPlace}
              filtersActive={activeCount > 0}
              onResetFilters={resetFilters}
              clampedKm={radiusClamped ? MAX_RADIUS_M / 1000 : undefined}
            />
          </div>
        </div>
        {/* 머리를 접을 때 함께 숨지 않도록 머리 밖에 둔다(C-5). */}
        <p className="visually-hidden" role="status" aria-live="polite" data-testid="filter-announcement">
          {filterAnnouncement}
        </p>
      </aside>
      <main className="map-area">
        {/* 조회가 실패하면 남아 있는 이전 결과를 지금 결과처럼 그리지 않는다. */}
        <KakaoMap
          places={places.isError ? [] : (places.data ?? [])}
          selectedPlaceId={selectedPlaceId}
          onSelectPlace={selectPlace}
          rangeCircle={radiusClamped ? { center, radius: MAX_RADIUS_M } : undefined}
        />
      </main>
    </div>
  )
}

export default App
