import { useCallback, useEffect, useRef, useState } from 'react'
import { Circle, CustomOverlayMap, Map, MapMarker, useKakaoLoader } from 'react-kakao-maps-sdk'
import type { Place } from '../../shared/api'
import { viewRadius, type LatLng } from '../../shared/lib/geo'
import { CenterPin } from './CenterPin'
import { SELECTED_MARKER_IMAGE, SUBMISSION_PIN_IMAGE } from './markerImages'
import { useClusterLayer } from './useClusterLayer'
import { useMapStore } from './useMapStore'
import './map.css'

type Props = {
  places: Place[]
  selectedPlaceId: number | null
  onSelectPlace: (id: number) => void
  /** 선택한 장소가 places에 없을 때(필터·반경 밖) 지도를 옮길 좌표 */
  selectedPosition?: LatLng
  /** 있으면 지도 가운데에 고정 핀을 그린다(위치 고르기). 꼬리표 글자는 부르는 쪽이 정한다 */
  centerPin?: { label: string }
  /** 있으면 그 좌표에 고정 마커와 꼬리표를 그린다(확정한 위치). 지도와 함께 움직인다 */
  pinned?: { position: LatLng; label: string }
  /** 조회 범위 원. 반경이 상한에 걸렸을 때만 넘긴다(명세 1.5). */
  rangeCircle?: { center: LatLng; radius: number }
  /** 제보 중이면 묶음 동그라미를 눌러도 확대하지 않는다(F-6). 다시 묶지 않고 모양·제목만 바꾼다 */
  clustersInert?: boolean
}

// 조회 범위 원 색. src/index.css의 --forest와 같다(markerImages.ts와 같은 방식).
const RANGE_CIRCLE_COLOR = '#2e6a4c'

export function KakaoMap(props: Props) {
  const appKey = import.meta.env.VITE_KAKAO_MAP_APP_KEY
  const setMapStatus = useMapStore((s) => s.setMapStatus)

  useEffect(() => {
    if (!appKey) setMapStatus('error')
  }, [appKey, setMapStatus])

  if (!appKey) {
    return (
      <div className="map-message" role="status">
        카카오맵 앱 키가 없습니다. <code>.env/.env.development</code>에 <code>VITE_KAKAO_MAP_APP_KEY</code>를 설정하세요.
      </div>
    )
  }
  return <LoadedKakaoMap {...props} appKey={appKey} />
}

function LoadedKakaoMap({
  places,
  selectedPlaceId,
  onSelectPlace,
  selectedPosition,
  centerPin,
  pinned,
  rangeCircle,
  clustersInert = false,
  appKey,
}: Props & { appKey: string }) {
  const [loading, error] = useKakaoLoader({ appkey: appKey })
  const center = useMapStore((s) => s.center)
  const setView = useMapStore((s) => s.setView)
  const markExplored = useMapStore((s) => s.markExplored)
  const markDragged = useMapStore((s) => s.markDragged)
  const setMapStatus = useMapStore((s) => s.setMapStatus)
  // ref는 지도 생성 시점에 effect를 다시 실행시키지 못하므로 onCreate로 받은 지도를 state에 둔다.
  const [map, setMap] = useState<kakao.maps.Map | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  // 지도를 움직이는 동안 가운데 핀을 들어 올린다.
  const [moving, setMoving] = useState(false)

  useEffect(() => {
    setMapStatus(error ? 'error' : loading ? 'loading' : 'ready')
  }, [loading, error, setMapStatus])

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

  // 장소를 고르면 지도를 그 장소로 이동한다.
  // 목록에 없는 장소(필터·반경 밖)는 selectedPosition으로 옮긴다.
  // SDK 로딩 중에 고른 경우나 좌표를 나중에 알게 된 경우에도 지도와 좌표가 갖춰지는 시점에 한 번 이동한다.
  // 목록(places)이 갱신될 때는 이동하지 않는다.
  const selectedPlace = places.find((p) => p.id === selectedPlaceId)
  const targetLat = selectedPlace?.lat ?? selectedPosition?.lat
  const targetLng = selectedPlace?.lng ?? selectedPosition?.lng
  const movedFor = useRef<number | null>(null)
  useEffect(() => {
    if (selectedPlaceId === null) {
      movedFor.current = null
      return
    }
    if (!map || movedFor.current === selectedPlaceId || targetLat === undefined || targetLng === undefined) return
    movedFor.current = selectedPlaceId
    map.panTo(new kakao.maps.LatLng(targetLat, targetLng))
  }, [map, selectedPlaceId, targetLat, targetLng])

  // 지도 영역의 크기가 바뀌면(좁은 화면에서 위치 고르기 배치로 바뀔 때 등) 다시 그리되 중심은 그대로 둔다.
  useEffect(() => {
    const frame = frameRef.current
    if (!map || !frame) return
    const observer = new ResizeObserver(() => {
      const c = map.getCenter()
      map.relayout()
      map.setCenter(c)
    })
    observer.observe(frame)
    return () => observer.disconnect()
  }, [map])

  // 선택 장소를 뺀 장소를 묶어 동그라미(zIndex 0)와 낱개 핀(zIndex 1)으로 그린다. 선택 핀은 아래에서 따로 그린다(F-3).
  useClusterLayer({ map, places, selectedPlaceId, inert: clustersInert, onSelectPlace, frameRef })

  if (error) return <div className="map-message" role="alert">카카오맵을 불러오지 못했습니다.</div>
  if (loading) return <div className="map-message" role="status">지도를 불러오는 중…</div>

  return (
    <div ref={frameRef} className="map-frame">
      <Map
        center={center}
        level={5}
        className="map"
        onCreate={handleCreate}
        // onIdle은 지도 생성이나 코드로 옮긴 뒤에도 발생하므로, 탐색 여부는 사용자 조작으로만 판단한다.
        onDragStart={() => {
          markDragged()
          setMoving(true)
        }}
        onZoomStart={() => {
          markExplored()
          setMoving(true)
        }}
        onIdle={(m) => {
          applyView(m)
          setMoving(false)
        }}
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
        {selectedPlace && (
          // 선택 핀은 묶음 밖에서 동그라미·낱개 핀보다 위에 그린다(위아래: 원 -1 / 동그라미 0 / 낱개 1 / 선택 3 / 제보 4).
          <MapMarker
            key={`selected-${selectedPlace.id}`}
            position={{ lat: selectedPlace.lat, lng: selectedPlace.lng }}
            title={selectedPlace.name}
            zIndex={3}
            image={SELECTED_MARKER_IMAGE}
            onClick={() => onSelectPlace(selectedPlace.id)}
          />
        )}
        {pinned && (
          <>
            <MapMarker position={pinned.position} title={pinned.label} zIndex={4} image={SUBMISSION_PIN_IMAGE} />
            <CustomOverlayMap position={pinned.position} yAnchor={1} zIndex={4}>
              <div className="pinned-tag" aria-hidden="true">
                <span className="center-pin__tag">{pinned.label}</span>
              </div>
            </CustomOverlayMap>
          </>
        )}
      </Map>
      {centerPin && <CenterPin label={centerPin.label} lifted={moving} />}
    </div>
  )
}
