import { useEffect, useState } from 'react'
import { Map, MapMarker, useKakaoLoader } from 'react-kakao-maps-sdk'
import type { Place } from '../../shared/api'
import { useMapStore } from './useMapStore'

const SELECTED_MARKER_IMAGE = {
  src: 'https://t1.daumcdn.net/localimg/localimages/07/mapapidoc/markerStar.png',
  size: { width: 24, height: 35 },
}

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
  const setCenter = useMapStore((s) => s.setCenter)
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
        setCenter({ lat: c.getLat(), lng: c.getLng() })
      }}
    >
      {places.map((place) => {
        const selected = place.id === selectedPlaceId
        return (
          <MapMarker
            // react-kakao-maps-sdk는 image가 undefined로 바뀌면 setImage를 생략해 기본 마커로 돌아가지 않는다.
            // 선택 상태가 바뀌면 key를 바꿔 마커를 새로 만든다.
            key={`${place.id}-${selected ? 'selected' : 'default'}`}
            position={{ lat: place.lat, lng: place.lng }}
            title={place.name}
            zIndex={selected ? 1 : 0}
            image={selected ? SELECTED_MARKER_IMAGE : undefined}
            onClick={() => onSelectPlace(place.id)}
          />
        )
      })}
    </Map>
  )
}
