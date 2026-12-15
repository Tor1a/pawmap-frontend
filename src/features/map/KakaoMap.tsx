import { useEffect, useState } from 'react'
import { Map, MapMarker, useKakaoLoader } from 'react-kakao-maps-sdk'
import type { Place } from '../../shared/api'
import { viewRadius } from '../../shared/lib/geo'
import { DEFAULT_MARKER_IMAGE, SELECTED_MARKER_IMAGE } from './markerImages'
import { useMapStore } from './useMapStore'

type Props = {
  places: Place[]
  selectedPlaceId: number | null
  onSelectPlace: (id: number) => void
}

export function KakaoMap(props: Props) {
  const appKey = import.meta.env.VITE_KAKAO_MAP_APP_KEY
  if (!appKey) {
    return (
      <div className="map-message" role="status">
        카카오맵 앱 키가 없습니다. <code>.env/.env.development</code>에 <code>VITE_KAKAO_MAP_APP_KEY</code>를 설정하세요.
      </div>
    )
  }
  return <LoadedKakaoMap {...props} appKey={appKey} />
}

function LoadedKakaoMap({ places, selectedPlaceId, onSelectPlace, appKey }: Props & { appKey: string }) {
  const [loading, error] = useKakaoLoader({ appkey: appKey })
  const center = useMapStore((s) => s.center)
  const setView = useMapStore((s) => s.setView)
  const markExplored = useMapStore((s) => s.markExplored)
  const markDragged = useMapStore((s) => s.markDragged)
  // ref는 지도 생성 시점에 effect를 다시 실행시키지 못하므로 onCreate로 받은 지도를 state에 둔다.
  const [map, setMap] = useState<kakao.maps.Map | null>(null)

  // 목록에서 장소를 고르면 지도를 그 장소로 이동한다.
  // SDK 로딩 중에 고른 경우에도 지도가 생성되는 시점(map 변경)에 이동한다.
  // 목록(places)이 갱신될 때는 이동하지 않는다.
  const selectedPlace = places.find((p) => p.id === selectedPlaceId)
  const selectedLat = selectedPlace?.lat
  const selectedLng = selectedPlace?.lng
  useEffect(() => {
    if (map && selectedLat !== undefined && selectedLng !== undefined) {
      map.panTo(new kakao.maps.LatLng(selectedLat, selectedLng))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selectedPlaceId])

  if (error) return <div className="map-message" role="alert">카카오맵을 불러오지 못했습니다.</div>
  if (loading) return <div className="map-message" role="status">지도를 불러오는 중…</div>

  return (
    <Map
      center={center}
      level={5}
      className="map"
      onCreate={setMap}
      // onIdle은 지도 생성이나 코드로 옮긴 뒤에도 발생하므로, 탐색 여부는 사용자 조작으로만 판단한다.
      onDragStart={markDragged}
      onZoomStart={markExplored}
      onIdle={(m) => {
        const c = m.getCenter()
        const ne = m.getBounds().getNorthEast()
        const center = { lat: c.getLat(), lng: c.getLng() }
        const { radius, clamped } = viewRadius(center, { lat: ne.getLat(), lng: ne.getLng() })
        // 중심과 반경을 한 번에 바꿔 요청이 한 번만 나가게 한다.
        setView({ center, radius, radiusClamped: clamped })
      }}
    >
      {places.map((place) => {
        const selected = place.id === selectedPlaceId
        return (
          <MapMarker
            // 선택 상태가 바뀌면 key를 바꿔 마커를 새로 만들어 이미지 전환을 확실히 반영한다.
            key={`${place.id}-${selected ? 'selected' : 'default'}`}
            position={{ lat: place.lat, lng: place.lng }}
            title={place.name}
            zIndex={selected ? 1 : 0}
            image={selected ? SELECTED_MARKER_IMAGE : DEFAULT_MARKER_IMAGE}
            onClick={() => onSelectPlace(place.id)}
          />
        )
      })}
    </Map>
  )
}
