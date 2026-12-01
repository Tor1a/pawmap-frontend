import { useState } from 'react'
import { KakaoMap } from './features/map/KakaoMap'
import { useCurrentLocation } from './features/map/useCurrentLocation'
import { useMapStore } from './features/map/useMapStore'
import { PetTypeFilter } from './features/place/PetTypeFilter'
import { PlaceDetail } from './features/place/PlaceDetail'
import { PlaceList } from './features/place/PlaceList'
import { usePlaces } from './features/place/usePlaces'
import { useSelectionScroll } from './features/place/useSelectionScroll'
import type { PetType } from './shared/api'
import './App.css'

const LOCATION_HINT = {
  pending: '현재 위치를 확인하는 중…',
  granted: '현재 위치 주변',
  fallback: '현재 위치를 쓸 수 없어 서울시청 주변을 보여줘요',
  skipped: '지도에서 보고 있는 위치 주변',
} as const

// 지도(features/map)와 장소(features/place)를 조립하는 화면.
// 두 기능은 서로를 import하지 않고, 이 컴포넌트가 props로 연결한다.
function App() {
  const locationStatus = useCurrentLocation()
  const center = useMapStore((s) => s.center)
  const markExplored = useMapStore((s) => s.markExplored)
  const [petType, setPetType] = useState<PetType | undefined>(undefined)
  const [selectedPlaceId, setSelectedPlaceId] = useState<number | null>(null)

  const places = usePlaces({ center, petType })
  const { bodyRef, listRef, scrollOnSelect } = useSelectionScroll(selectedPlaceId, places.data)

  const selectPlace = (id: number) => {
    markExplored()
    setSelectedPlaceId(id)
    scrollOnSelect(id)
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
          <h1>내 주변 반려동물 동반 장소</h1>
          <p className="sidebar__hint">{LOCATION_HINT[locationStatus]}</p>
          <PetTypeFilter value={petType} onChange={changePetType} />
        </header>
        <div ref={bodyRef} className="sidebar__body" data-testid="panel-scroll">
          {selectedPlaceId !== null && (
            <PlaceDetail placeId={selectedPlaceId} onClose={() => setSelectedPlaceId(null)} />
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
