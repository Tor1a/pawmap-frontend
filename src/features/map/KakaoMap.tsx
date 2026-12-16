import { useCallback, useEffect, useState } from 'react'
import { Circle, Map, MapMarker, useKakaoLoader } from 'react-kakao-maps-sdk'
import type { Place } from '../../shared/api'
import { viewRadius, type LatLng } from '../../shared/lib/geo'
import { DEFAULT_MARKER_IMAGE, SELECTED_MARKER_IMAGE } from './markerImages'
import { useMapStore } from './useMapStore'

type Props = {
  places: Place[]
  selectedPlaceId: number | null
  onSelectPlace: (id: number) => void
  /** 조회 범위 원. 반경이 상한에 걸렸을 때만 넘긴다(명세 1.5). */
  rangeCircle?: { center: LatLng; radius: number }
}

// 조회 범위 원 색. src/index.css의 --forest와 같다(markerImages.ts와 같은 방식).
const RANGE_CIRCLE_COLOR = '#2e6a4c'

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

function LoadedKakaoMap({ places, selectedPlaceId, onSelectPlace, rangeCircle, appKey }: Props & { appKey: string }) {
  const [loading, error] = useKakaoLoader({ appkey: appKey })
  const center = useMapStore((s) => s.center)
  const setView = useMapStore((s) => s.setView)
  const markExplored = useMapStore((s) => s.markExplored)
  const markDragged = useMapStore((s) => s.markDragged)
  // ref는 지도 생성 시점에 effect를 다시 실행시키지 못하므로 onCreate로 받은 지도를 state에 둔다.
  const [map, setMap] = useState<kakao.maps.Map | null>(null)

  // 지금 보이는 범위로 중심과 반경을 정한다. 한 번에 바꿔 요청이 한 번만 나가게 한다.
  const applyView = useCallback(
    (m: kakao.maps.Map) => {
      const c = m.getCenter()
      const ne = m.getBounds().getNorthEast()
      const center = { lat: c.getLat(), lng: c.getLng() }
      const { radius, clamped } = viewRadius(center, { lat: ne.getLat(), lng: ne.getLng() })
      setView({ center, radius, radiusClamped: clamped })
    },
    [setView],
  )

  // SDK는 onCreate가 바뀌면 다시 부르므로 참조를 고정한다.
  const handleCreate = useCallback(
    (m: kakao.maps.Map) => {
      setMap(m)
      // BUG-R1: 첫 진입에서 첫 onIdle이 오지 않아 반경이 기본값에 머문다. 만들 때 보이는 범위로 한 번 정한다.
      applyView(m)
    },
    [applyView],
  )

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
      onCreate={handleCreate}
      // onIdle은 지도 생성이나 코드로 옮긴 뒤에도 발생하므로, 탐색 여부는 사용자 조작으로만 판단한다.
      onDragStart={markDragged}
      onZoomStart={markExplored}
      onIdle={applyView}
    >
      {rangeCircle && (
        // 핀보다 아래에 그리고 클릭 처리를 두지 않는다.
        <Circle
          center={rangeCircle.center}
          radius={rangeCircle.radius}
          strokeColor={RANGE_CIRCLE_COLOR}
          strokeWeight={2}
          strokeOpacity={1}
          strokeStyle="solid"
          fillColor={RANGE_CIRCLE_COLOR}
          fillOpacity={0.06}
          zIndex={-1}
        />
      )}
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
