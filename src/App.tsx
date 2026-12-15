import { useState } from 'react'
import { AccountMenu } from './features/auth/AccountMenu'
import { startLogin } from './features/auth/loginUrl'
import { useRestoreSession } from './features/auth/useAuthActions'
import { LocationSearch } from './features/location-search/LocationSearch'
import { KakaoMap } from './features/map/KakaoMap'
import { useCurrentLocation } from './features/map/useCurrentLocation'
import { useMapStore } from './features/map/useMapStore'
import { PetTypeFilter } from './features/place/PetTypeFilter'
import { PlaceDetail } from './features/place/PlaceDetail'
import { ReviewSection } from './features/review/ReviewSection'
import { PlaceList } from './features/place/PlaceList'
import { usePlaces } from './features/place/usePlaces'
import { useSelectionScroll } from './features/place/useSelectionScroll'
import type { LocationCandidate, PetType } from './shared/api'
import './App.css'

const LOCATION_HINT = {
  pending: '현재 위치를 확인하는 중…',
  granted: '현재 위치 주변',
  fallback: '현재 위치를 쓸 수 없어 서울시청 주변을 보여줘요',
  skipped: '지도에서 보고 있는 위치 주변',
} as const

// 디자인팀 검토 전 임시 문구.
const RADIUS_CLAMPED_HINT = '지도 중심에서 50km 안의 장소만 보여줘요. 지도를 확대해 보세요.'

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
  const [petType, setPetType] = useState<PetType | undefined>(undefined)
  const [selectedPlaceId, setSelectedPlaceId] = useState<number | null>(null)

  // 지도를 직접 옮긴 뒤에는 현재 위치가 아니라 보고 있는 곳이 기준이다.
  const hintStatus = explored && (locationStatus === 'granted' || locationStatus === 'fallback') ? 'skipped' : locationStatus

  const places = usePlaces({ center, radius, petType, jumpId })
  const { bodyRef, listRef, scrollOnSelect } = useSelectionScroll(selectedPlaceId, places.data)

  const selectPlace = (id: number) => {
    markExplored()
    setSelectedPlaceId(id)
    scrollOnSelect(id)
  }

  const selectLocation = (c: LocationCandidate) => {
    focusLocation({ lat: c.lat, lng: c.lng }, c.name)
    setSelectedPlaceId(null)
  }

  // 상세에 표시된 장소가 새 필터에 맞지 않을 수 있으므로 선택을 해제한다.
  const changePetType = (next: PetType | undefined) => {
    if (next === petType) return
    setPetType(next)
    setSelectedPlaceId(null)
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <header className="sidebar__header">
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
          <p className="sidebar__hint">{searchLabel ? `${searchLabel} 주변` : LOCATION_HINT[hintStatus]}</p>
          {radiusClamped && <p className="sidebar__hint">{RADIUS_CLAMPED_HINT}</p>}
          <LocationSearch onSelect={selectLocation} />
          <PetTypeFilter value={petType} onChange={changePetType} />
        </header>
        <div ref={bodyRef} className="sidebar__body" data-testid="panel-scroll">
          {selectedPlaceId !== null && (
            <PlaceDetail placeId={selectedPlaceId} onClose={() => setSelectedPlaceId(null)}>
              <ReviewSection key={selectedPlaceId} placeId={selectedPlaceId} />
            </PlaceDetail>
          )}
          <div ref={listRef} className="sidebar__list" data-testid="list-scroll">
            <PlaceList
              places={places.data}
              isPending={places.isPending}
              isError={places.isError}
              onRetry={() => void places.refetch()}
              selectedPlaceId={selectedPlaceId}
              onSelect={selectPlace}
            />
          </div>
        </div>
      </aside>
      <main className="map-area">
        <KakaoMap places={places.data ?? []} selectedPlaceId={selectedPlaceId} onSelectPlace={selectPlace} />
      </main>
    </div>
  )
}

export default App
