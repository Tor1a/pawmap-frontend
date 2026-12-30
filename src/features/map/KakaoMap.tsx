import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Circle, CustomOverlayMap, Map, MapMarker, useKakaoLoader } from 'react-kakao-maps-sdk'
import type { Place } from '../../shared/api'
import { roundCoord, viewRadius, type LatLng } from '../../shared/lib/geo'
import { CenterPin } from './CenterPin'
import { useLogoLinkBox } from './useLogoLinkBox'
import {
  SELECTED_PIN_HEAD_PX,
  centerPointToFocus,
  focusCenterPoint,
  isInFocus,
  lockRects,
  queryPoints,
  topAnchoredCenterPoint,
  type FocusArea,
  type ScreenPoint,
} from './mapFocus'
import { SELECTED_MARKER_IMAGE, SUBMISSION_PIN_IMAGE } from './markerImages'
import { useClusterLayer } from './useClusterLayer'
import { useMapStore, type MapMover, type MoveResult } from './useMapStore'
import { useMapZoomer } from './useMapZoomer'
import './map.css'

/**
 * 지도 틀의 쓰임(모바일 시트와 함께 쓸 때). 없으면 지금(데스크톱) 동작 그대로다.
 * 값은 부르는 쪽(시트 단계·틀 높이를 아는 쪽)이 렌더마다 넘긴다.
 */
export type MapViewport = {
  /** 틀 크기가 바뀔 때 그림을 어디에 고정할지. 'top' = 위쪽 기준(모바일 시트). 'center' = 지금처럼 같은 지리 중심 유지 */
  anchor: 'center' | 'top'
  /**
   * 조회용 가상 틀 높이(px, 틀 위쪽부터). 모바일은 시트 부모 높이.
   * 키보드·툴바로 줄어드는 변화가 이 값을 바꾸지 않게 넘긴다. 이 값이 바뀌면 조회 키가 바뀌어 목록이 다시 조회된다.
   */
  queryHeight?: number
  /**
   * 초점 영역(틀 위쪽 기준 px). 틀 밖(아래)까지 갈 수 있다. 없으면 틀 전체.
   * 처리기 이동(현재 위치·지명 검색·제보 되돌리기)은 queryHeight가 있을 때만 이 영역 가운데로 간다. 없으면 틀 가운데로 간다.
   * 선택 장소·가운데 핀·보이는 중심은 queryHeight와 상관없이 이 영역을 따른다. 그래서 둘은 함께 넘긴다.
   */
  focusArea?: FocusArea
  /** 선택 장소가 초점 영역 안이면 옮기지 않는다. 기본 false(늘 가운데로) */
  panOnlyIfOutside?: boolean
  /** 있으면 로고 링크 상자를 뺀 틀 전체를 투명한 막으로 덮어 지도 조작을 막는다(올림 단계 28px 띠) */
  lock?: { onPointerDown?: (e: ReactPointerEvent) => void }
}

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
  /** 지도 틀의 쓰임. 없으면 지금 동작 그대로다 */
  viewport?: MapViewport
}

// 조회 범위 원 색. src/index.css의 --forest와 같다(markerImages.ts와 같은 방식).
const RANGE_CIRCLE_COLOR = '#0E7A4F' // --color-primary-strong
/** 우리 코드가 건 이동(panTo·처리기)의 "이동 중" 표시와 이동 목표를 버리는 시간. SDK가 idle을 내지 않는 경우에 대비한다 */
const CODE_MOVE_TIMEOUT_MS = 1000
/** 크기 변화 뒤 idle 건너뛰기를 푸는 시간 */
const RESIZE_SKIP_MS = 400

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

function LoadedKakaoMap({ appKey, ...props }: Props & { appKey: string }) {
  const [loading, error] = useKakaoLoader({ appkey: appKey })
  const setMapStatus = useMapStore((s) => s.setMapStatus)

  useEffect(() => {
    setMapStatus(error ? 'error' : loading ? 'loading' : 'ready')
  }, [loading, error, setMapStatus])

  if (error) return <div className="map-message" role="alert">지도를 불러오지 못했어요.</div>
  if (loading) return <div className="map-message" role="status">지도를 불러오는 중…</div>
  // 지도는 SDK를 다 불러온 뒤에만 그린다. 그래야 첫 중심이 로딩 중에 들어온 요청(현재 위치 등)을 담는다.
  return <MapCanvas {...props} />
}

/**
 * 건너뛰기·다시 걸기를 판단하는 표시 세 개(설계 v3 2.3절 규칙 2 표). 화면에 그리지 않으므로 상태가 아니다.
 * - moving: 'user'(끌기·확대)는 idle에서만 지운다. 'code'(우리 panTo·처리기)는 idle 또는 1000ms 뒤 지운다.
 * - resizing: 크기 변화 뒤 idle의 조회 갱신을 건너뛴다(보조 장치). 400ms 뒤 푼다.
 * - panTarget: 우리가 건 panTo의 목표. 크기 변화가 애니메이션을 끊었을 때 다시 건다.
 */
class MoveFlags {
  moving: 'user' | 'code' | null = null
  /** 이동 처리기 실행 중. SDK는 setCenter 안에서 idle을 동기로 내므로(첫날 실측) 그 idle은 처리기 결과에 맡기고 건너뛴다 */
  inMover = false
  /** 처리기 실행 중에 idle이 왔는지. 왔으면 이동이 끝난 것이므로 처리기가 끝날 때 "이동 중"을 지운다 */
  idleInMover = false
  /**
   * 크기 변화 처리(위쪽 기준)의 relayout·setCenter 중. 그 안에서 동기로 온 idle은 이동이 끝난 신호가 아니므로
   * 무시한다(이동 중·panTarget을 지우거나 조회값을 바꾸지 않는다). 보이는 중심은 크기 변화 처리가 끝에 다시 쓴다.
   */
  inResize = false
  resizing = false
  panTarget: LatLng | null = null
  movingTimer: ReturnType<typeof setTimeout> | undefined
  resizingTimer: ReturnType<typeof setTimeout> | undefined
  panTargetTimer: ReturnType<typeof setTimeout> | undefined

  /** 처리기 시작. 끝나면 endMover()를 부른다 */
  beginMover() {
    this.inMover = true
    this.idleInMover = false
  }

  /** 처리기 끝. 처리기 안에서 idle이 왔으면 이동이 끝난 것으로 표시를 지우고 true */
  endMover() {
    this.inMover = false
    if (this.idleInMover) this.idle()
    return this.idleInMover
  }

  /** idle이 처리기 안에서 왔으면 표시만 남기고 true(그 idle은 건너뛴다) */
  idleDuringMover() {
    if (this.inMover) this.idleInMover = true
    return this.inMover
  }

  /** fn(크기 변화의 relayout·setCenter) 안에서 동기로 온 idle을 무시한다 */
  quietResize(fn: () => void) {
    this.inResize = true
    try {
      fn()
    } finally {
      this.inResize = false
    }
  }

  startUserMove() {
    this.moving = 'user'
    clearTimeout(this.movingTimer)
    this.stopResizing()
    this.clearPanTarget()
  }

  startCodeMove() {
    this.moving = 'code'
    clearTimeout(this.movingTimer)
    this.movingTimer = setTimeout(() => {
      if (this.moving === 'code') this.moving = null
    }, CODE_MOVE_TIMEOUT_MS)
  }

  startResizing() {
    this.resizing = true
    clearTimeout(this.resizingTimer)
    this.resizingTimer = setTimeout(() => {
      this.resizing = false
    }, RESIZE_SKIP_MS)
  }

  stopResizing() {
    this.resizing = false
    clearTimeout(this.resizingTimer)
  }

  setPanTarget(target: LatLng) {
    this.panTarget = target
    clearTimeout(this.panTargetTimer)
    this.panTargetTimer = setTimeout(() => {
      this.panTarget = null
    }, CODE_MOVE_TIMEOUT_MS)
  }

  clearPanTarget() {
    this.panTarget = null
    clearTimeout(this.panTargetTimer)
  }

  /** 지도 이동이 끝났다(idle). 크기 변화 건너뛰기는 시간으로만 푼다 */
  idle() {
    this.moving = null
    clearTimeout(this.movingTimer)
    this.clearPanTarget()
  }

  dispose() {
    clearTimeout(this.movingTimer)
    clearTimeout(this.resizingTimer)
    clearTimeout(this.panTargetTimer)
  }
}

const toLatLng = (c: { getLat(): number; getLng(): number }): LatLng => ({ lat: c.getLat(), lng: c.getLng() })
const kakaoLatLng = (p: LatLng) => new kakao.maps.LatLng(p.lat, p.lng)
const project = (m: kakao.maps.Map, p: LatLng): ScreenPoint => {
  const point = m.getProjection().containerPointFromCoords(kakaoLatLng(p))
  return { x: point.x, y: point.y }
}
const unproject = (m: kakao.maps.Map, p: ScreenPoint) => m.getProjection().coordsFromContainerPoint(new kakao.maps.Point(p.x, p.y))
/** 화면점이 틀 가운데에서 1px 이상 떨어졌는지(= 지도를 실제로 옮기는지) */
const movesFromCenter = (p: ScreenPoint, frameW: number, frameH: number) =>
  Math.abs(p.x - frameW / 2) >= 1 || Math.abs(p.y - frameH / 2) >= 1

type QueryView = { center: LatLng; radius: number; radiusClamped: boolean }

/**
 * 조회 중심·반경. queryHeight가 없으면 보이는 틀 그대로(getCenter·getBounds),
 * 있으면 가상 틀(위쪽 = 틀 위쪽, 높이 = queryHeight)을 투영으로 계산한다. 틀 높이가 바뀌어도 값이 같다.
 */
function readQuery(m: kakao.maps.Map, viewport: MapViewport | undefined, frameW: number): QueryView {
  let center: LatLng
  let northEast: LatLng
  if (viewport?.queryHeight) {
    const q = queryPoints(frameW, viewport.queryHeight)
    center = toLatLng(unproject(m, q.center))
    northEast = toLatLng(unproject(m, q.northEast))
  } else {
    center = toLatLng(m.getCenter())
    northEast = toLatLng(m.getBounds().getNorthEast())
  }
  const { radius, clamped } = viewRadius(center, northEast)
  return { center, radius, radiusClamped: clamped }
}

/** 보이는 중심: 초점 영역 가운데의 지리 좌표. 영역이 없으면 지도 중심 */
function readFocusCenter(m: kakao.maps.Map, viewport: MapViewport | undefined, frameW: number): LatLng {
  if (!viewport?.focusArea) return toLatLng(m.getCenter())
  return toLatLng(unproject(m, focusCenterPoint(frameW, viewport.focusArea)))
}

/** 조회 키(usePlaces 쿼리 키의 중심·반경)가 같은지 */
function sameQuery(a: QueryView, b: QueryView) {
  return (
    roundCoord(a.center.lat) === roundCoord(b.center.lat) &&
    roundCoord(a.center.lng) === roundCoord(b.center.lng) &&
    a.radius === b.radius &&
    a.radiusClamped === b.radiusClamped
  )
}

function MapCanvas({
  places,
  selectedPlaceId,
  onSelectPlace,
  selectedPosition,
  centerPin,
  pinned,
  rangeCircle,
  clustersInert = false,
  viewport,
}: Props) {
  // viewport는 렌더마다 새 객체일 수 있으므로 콜백은 이 ref로 최신값을 읽는다.
  // 다른 effect보다 먼저 선언해 같은 커밋의 다른 레이아웃 effect가 새 값을 읽게 한다.
  const viewportRef = useRef(viewport)
  useLayoutEffect(() => {
    viewportRef.current = viewport
  })

  const setView = useMapStore((s) => s.setView)
  const setFocusCenter = useMapStore((s) => s.setFocusCenter)
  const registerMover = useMapStore((s) => s.registerMover)
  const markExplored = useMapStore((s) => s.markExplored)
  const markDragged = useMapStore((s) => s.markDragged)
  // 래퍼 <Map>은 center prop이 바뀌면 지도를 그 값으로 옮긴다. 처음 값으로 고정하고, 이동은 처리기로만 한다.
  const [initialCenter] = useState(() => useMapStore.getState().focusCenter)
  // ref는 지도 생성 시점에 effect를 다시 실행시키지 못하므로 onCreate로 받은 지도를 state에 둔다.
  const [map, setMap] = useState<kakao.maps.Map | null>(null)
  // 처리기·크기 변화 콜백이 읽는 지도. handleCreate가 채운다(처리기는 등록 시점에 map 상태가 아직 null이다).
  const mapRef = useRef<kakao.maps.Map | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  // 마지막으로 relayout한 틀 크기. 위쪽 기준 고정에서 크기가 그대로면 아무것도 하지 않는다.
  const prevSize = useRef<{ w: number; h: number } | null>(null)
  const [flags] = useState(() => new MoveFlags())
  // 지도를 움직이는 동안 가운데 핀을 들어 올린다(끌기·확대만. 우리 이동은 들지 않는다).
  const [moving, setMoving] = useState(false)

  /**
   * 처리기 본체. target을 초점 영역 가운데로 옮기고 조회값을 돌려준다. 플래그 처리(동기 idle 가드 등)는 늘 같다.
   * - viewport의 queryHeight가 있으면(시트와 함께) keyFrom과 상관없이 옮긴 뒤의 지도에서 idle과 같은 계산으로 읽는다.
   *   그래서 이동 뒤 idle은 키가 같아 요청이 늘지 않는다.
   * - queryHeight가 없으면 keyFrom으로 조회 중심의 출처를 고른다. 'map'(첫 이동)은 develop applyView처럼 지도에서 읽는다(BUG-R1).
   *   'target'(나머지 이동)은 develop setCenter·focusLocation처럼 target 그대로 쓰고 반경만 지도에서 읽는다(C0-5 D-1:
   *   옮긴 뒤 다시 읽은 중심은 축소 상태에서 1px 어긋나 요청 중심이 develop과 달라졌다).
   * 지도 객체는 mapRef로 읽는다(L-B). 참조를 고정해 mover·handleCreate가 다시 만들어지지 않게 한다.
   */
  const moveMap = useCallback(
    (target: LatLng, keyFrom: 'target' | 'map'): MoveResult => {
      const m = mapRef.current!
      const vp = viewportRef.current
      const w = frameRef.current?.clientWidth ?? 0
      const h = frameRef.current?.clientHeight ?? 0
      flags.stopResizing()
      flags.clearPanTarget()
      flags.beginMover()
      try {
        if (!vp?.queryHeight) {
          // 데스크톱: 중심을 옮기고 반경은 보이는 범위로 정한다. 투영을 쓰지 않는다.
          // 조회 중심: 첫 이동('map')은 지도에서 읽고(BUG-R1), 나머지('target')는 target 그대로다(C0-5 D-1).
          // 보이는 중심: focusArea가 없으면 조회 중심과 같다. 있으면 target이 틀 가운데에 놓이므로 영역 가운데를 지도에서 읽는다.
          const before = m.getCenter()
          if (before.getLat() !== target.lat || before.getLng() !== target.lng) flags.startCodeMove()
          m.setCenter(kakaoLatLng(target))
          const query = readQuery(m, vp, w)
          if (keyFrom === 'map') return { ...query, focusCenter: readFocusCenter(m, vp, w) }
          return { ...query, center: target, focusCenter: vp?.focusArea ? readFocusCenter(m, vp, w) : target }
        }
        // 시트와 함께(두 단계): target을 가운데로 옮긴 뒤 그 투영으로 초점 영역 가운데에 맞춘다.
        // 이동 전 투영 하나로 미리 계산하는 방식은 SDK 투영이 정수 px로 반올림돼 레벨 7 이상에서 조회 키가 이동 뒤 idle과
        // 달랐다(첫날 실측). 조회값은 옮긴 뒤의 지도에서 idle과 같은 계산으로 읽어 키가 늘 같다.
        const area = vp.focusArea ?? { top: 0, bottom: h }
        if (movesFromCenter(centerPointToFocus(project(m, target), w, h, area), w, h)) flags.startCodeMove()
        m.setCenter(kakaoLatLng(target))
        const to = centerPointToFocus(project(m, target), w, h, area)
        if (movesFromCenter(to, w, h)) m.setCenter(unproject(m, to))
        return { ...readQuery(m, vp, w), focusCenter: target }
      } finally {
        // 처리기 안에서 idle이 왔으면 이동이 끝났다. 끄는 도중 들어온 이동이면 든 가운데 핀도 내린다(develop과 같음).
        if (flags.endMover()) setMoving(false)
      }
    },
    [flags],
  )

  /** 이동 처리기. 스토어 setCenter·focusLocation이 부른다(지명 검색·현재 위치·제보 되돌리기). 조회 중심은 target 그대로다 */
  const mover = useCallback<MapMover>((target) => moveMap(target, 'target'), [moveMap])

  // 키보드 조작의 잠금 전 값. 잠금을 풀 때 이 값으로 되돌린다(래퍼는 undefined면 설정을 건너뛴다).
  const [keyboardDefault, setKeyboardDefault] = useState<boolean>()

  // 지도를 만들면 처리기를 같은 흐름에서 등록한다. 생성과 등록 사이에 외부 이동 요청이 끼어들 틈이 없다.
  // 첫 이동은 여기서 하지 않는다: 래퍼가 같은 커밋에서 중심을 첫 center prop으로 되돌리기 때문이다(아래 첫 이동 effect).
  // SDK는 onCreate가 바뀌면 다시 부르므로 의존 값은 모두 고정된 참조다.
  const handleCreate = useCallback(
    (m: kakao.maps.Map) => {
      mapRef.current = m
      setMap(m)
      const frame = frameRef.current
      prevSize.current = frame ? { w: frame.clientWidth, h: frame.clientHeight } : null
      setKeyboardDefault(m.getKeyboardShortcuts?.() ?? false)
      registerMover(mover)
    },
    [mover, registerMover],
  )

  // 언마운트(로딩 실패 포함)하면 자기 처리기일 때만 해제한다.
  useLayoutEffect(() => {
    if (!map) return
    if (useMapStore.getState().mover !== mover) registerMover(mover)
    return () => {
      if (useMapStore.getState().mover === mover) registerMover(null)
    }
  }, [map, mover, registerMover])
  useEffect(() => () => flags.dispose(), [flags])

  // 첫 이동: 지도를 만든 다음 커밋에서 보이는 중심(로딩 중 들어온 요청 포함)으로 처리기 본체를 한 번 부른다.
  // 처리기가 조회값을 정하므로 첫 idle이 오지 않아도 반경이 기본값에 머물지 않는다(BUG-R1).
  // 첫 이동도 처리기 플래그를 지난다(setCenter 안의 동기 idle 가드). 조회 중심은 develop applyView처럼 지도에서 읽는다.
  useLayoutEffect(() => {
    if (!map) return
    setView(moveMap(useMapStore.getState().focusCenter, 'map'))
  }, [map, moveMap, setView])

  // 초점 영역이 바뀌면 보이는 중심을 다시 계산한다. 지도는 움직이지 않는다.
  const areaTop = viewport?.focusArea?.top
  const areaBottom = viewport?.focusArea?.bottom
  useLayoutEffect(() => {
    const m = mapRef.current
    const frame = frameRef.current
    if (!m || !frame) return
    setFocusCenter(readFocusCenter(m, viewportRef.current, frame.clientWidth))
  }, [areaTop, areaBottom, setFocusCenter])

  // 지도 이동이 끝나면 조회 키가 바뀐 때만 조회값을 바꾼다. 보이는 중심은 늘 다시 계산한다.
  const handleIdle = (m: kakao.maps.Map) => {
    // 처리기의 setCenter 안에서 동기로 온 idle: 조회값·보이는 중심은 처리기가 한 번에 정한다(요청 1건).
    if (flags.inResize || flags.idleDuringMover()) return
    flags.idle()
    setMoving(false)
    const vp = viewportRef.current
    const w = frameRef.current?.clientWidth ?? 0
    const focusCenter = readFocusCenter(m, vp, w)
    if (flags.resizing) {
      setFocusCenter(focusCenter)
      return
    }
    const view = readQuery(m, vp, w)
    if (sameQuery(view, useMapStore.getState())) setFocusCenter(focusCenter)
    else setView({ ...view, focusCenter })
  }

  // 장소를 고르면 지도를 그 장소로 이동한다(초점 영역이 있으면 그 가운데로).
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
      flags.clearPanTarget()
      return
    }
    // 선택이 바뀌었으면 이전 장소의 이동 목표부터 지운다(영역 안이라 옮기지 않거나 좌표를 기다리는 경우에도).
    if (movedFor.current !== selectedPlaceId) flags.clearPanTarget()
    if (!map || movedFor.current === selectedPlaceId || targetLat === undefined || targetLng === undefined) return
    movedFor.current = selectedPlaceId
    const target = { lat: targetLat, lng: targetLng }
    const vp = viewportRef.current
    const frame = frameRef.current
    if (!vp || !frame) {
      map.panTo(kakaoLatLng(target))
      return
    }
    const w = frame.clientWidth
    const h = frame.clientHeight
    const area = vp.focusArea ?? { top: 0, bottom: h }
    const point = project(map, target)
    if (vp.panOnlyIfOutside && isInFocus(point, w, area, SELECTED_PIN_HEAD_PX)) return
    // 초점 영역이 없으면(데스크톱) 틀 밖일 때만 develop과 같은 좌표로 옮긴다. 코드 이동 표시는 켜지 않는다(D-2, C2)
    if (!vp.focusArea) {
      map.panTo(kakaoLatLng(target))
      return
    }
    const to = centerPointToFocus(point, w, h, area)
    if (!movesFromCenter(to, w, h)) return
    flags.stopResizing()
    flags.startCodeMove()
    flags.setPanTarget(target)
    map.panTo(unproject(map, to))
  }, [map, selectedPlaceId, targetLat, targetLng, flags])

  // 지도 영역의 크기가 바뀌면 다시 그린다.
  // - 위쪽 기준(시트): 바뀌기 전 투영으로 새 중심을 구해 위쪽 끝을 제자리에 둔다. 콜백 안에서 동기로 끝내 튀는 프레임이 없다.
  // - 그 밖(지금): 중심을 그대로 둔다(좁은 화면에서 위치 고르기 배치로 바뀔 때 등).
  useEffect(() => {
    const frame = frameRef.current
    if (!map || !frame) return
    const observer = new ResizeObserver(() => {
      const vp = viewportRef.current
      const w = frame.clientWidth
      const h = frame.clientHeight
      if (vp?.anchor !== 'top') {
        const c = map.getCenter()
        map.relayout()
        map.setCenter(c)
        prevSize.current = { w, h }
        setFocusCenter(vp?.focusArea ? readFocusCenter(map, vp, w) : toLatLng(c))
        return
      }
      const prev = prevSize.current
      if (prev && prev.w === w && prev.h === h) return
      const next = unproject(map, topAnchoredCenterPoint(prev?.w ?? w, h))
      // SDK는 setCenter 안에서 idle을 동기로 낸다. 그 idle이 이동 중·panTarget을 지우면 아래 판단이 틀어지므로 무시한다.
      flags.quietResize(() => {
        map.relayout()
        map.setCenter(next)
      })
      prevSize.current = { w, h }
      // 폭이 바뀌면(화면 회전) 가상 틀도 바뀌어 조회 키가 달라질 수 있다. 위 동기 idle은 무시했고 뒤 idle도 건너뛰므로
      // 여기서 한 번 비교해 반영한다. 높이만 바뀌면 가상 틀은 그대로라 키가 같다(queryHeight 변화는 PR-C가 막는다, 설계 v3 L-6).
      if (vp.queryHeight && prev && prev.w !== w) {
        const view = readQuery(map, vp, w)
        if (!sameQuery(view, useMapStore.getState())) setView(view)
      }
      // 크기 변화로 생긴 idle은 조회 갱신을 건너뛴다(보조 장치. 주 장치는 조회 키 비교). 이동 중이면 그 idle은 진짜 이동이다.
      if (vp.queryHeight && !flags.moving) flags.startResizing()
      // 위 setCenter가 진행 중인 panTo를 끊었을 수 있으므로 새 틀·초점 기준으로 한 번 다시 건다.
      if (flags.panTarget) {
        const area = vp.focusArea ?? { top: 0, bottom: h }
        const to = centerPointToFocus(project(map, flags.panTarget), w, h, area)
        if (movesFromCenter(to, w, h)) map.panTo(unproject(map, to))
        else flags.clearPanTarget()
      }
      setFocusCenter(readFocusCenter(map, vp, w))
    })
    observer.observe(frame)
    return () => observer.disconnect()
  }, [map, flags, setFocusCenter, setView])

  // 조회 높이(queryHeight)만 바뀌면(화면 회전에서 탐침이 늦게 갱신됨, lvh 대체 경로) 조회 키를 한 번 비교해 다르면 다시 정한다
  // (PR-C 설계 v3 4.4 "화면 회전", 결재 D-1). 지도를 움직이지 않고 조회값만 읽는다.
  // 이동 중이면 중간 좌표로 읽지 않고, 이동이 끝난 뒤 한 번 비교한다(D-1a, C1-X 4). idle이 오면 idle이 최신 높이로 비교하고
  // (이 타이머의 비교는 키가 같아 아무 일도 없다), 코드 이동이 idle 없이 타임아웃으로 끝나도 놓치지 않게 같은 시간 뒤 다시 본다.
  // 그때도 코드 이동 중이면 한 번 더 기다리고, 사용자 이동(끌기·확대)이면 그 idle에 맡긴다.
  // 숫자 → 없음(모바일 → 데스크톱)은 데스크톱 쪽 idle·폭 변화 처리가 맡으므로 하지 않는다. 데스크톱은 늘 없음이라 아무 일도 없다.
  const queryHeight = viewport?.queryHeight
  const lastQueryHeight = useRef(queryHeight)
  useLayoutEffect(() => {
    const previous = lastQueryHeight.current
    lastQueryHeight.current = queryHeight
    const frame = frameRef.current
    if (!map || !frame || queryHeight === undefined || queryHeight === previous) return
    const compare = () => {
      const view = readQuery(map, viewportRef.current, frame.clientWidth)
      if (!sameQuery(view, useMapStore.getState())) setView(view)
    }
    if (!flags.moving) {
      compare()
      return
    }
    let timer = 0
    const later = () => {
      timer = window.setTimeout(() => (flags.moving === 'code' ? later() : flags.moving ? undefined : compare()), CODE_MOVE_TIMEOUT_MS)
    }
    later()
    return () => window.clearTimeout(timer)
  }, [map, queryHeight, flags, setView])

  // 선택 장소를 뺀 장소를 묶어 동그라미(zIndex 0)와 낱개 핀(zIndex 1)으로 그린다. 선택 핀은 아래에서 따로 그린다(F-3).
  useClusterLayer({ map, places, selectedPlaceId, inert: clustersInert, onSelectPlace, frameRef })

  // 잠금 중에는 키보드 지도 조작(화살표·+/−)도 끈다. 풀면 잠금 전 값으로 되돌린다. 한 번도 잠그지 않았으면 넘기지 않는다(지금과 같음).
  const lock = viewport?.lock
  // 막이 비울 로고 링크 상자는 잠글 때 실제 로고를 재서 정한다. 재지 못하면 고정값(QA BUG-1).
  const logoBox = useLogoLinkBox(frameRef, lock !== undefined)
  useMapZoomer(map)
  const [everLocked, setEverLocked] = useState(false)
  if (lock && !everLocked) setEverLocked(true)
  const keyboardShortcuts = lock ? false : everLocked ? keyboardDefault : undefined

  const focusArea = viewport?.focusArea

  return (
    <div ref={frameRef} className={lock ? 'map-frame map-frame--locked' : 'map-frame'}>
      <Map
        center={initialCenter}
        level={5}
        className="map"
        keyboardShortcuts={keyboardShortcuts}
        onCreate={handleCreate}
        // onIdle은 지도 생성이나 코드로 옮긴 뒤에도 발생하므로, 탐색 여부는 사용자 조작으로만 판단한다.
        onDragStart={() => {
          markDragged()
          flags.startUserMove()
          setMoving(true)
        }}
        onZoomStart={() => {
          markExplored()
          flags.startUserMove()
          setMoving(true)
        }}
        onIdle={handleIdle}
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
      {centerPin && (
        <CenterPin label={centerPin.label} lifted={moving} tipY={focusArea ? focusCenterPoint(0, focusArea).y : undefined} />
      )}
      {lock &&
        lockRects(logoBox).map((rect, i) => (
          // 투명한 막. 보조기기·포커스에서 빼고, 터치 끌기·핀치가 지도로 가지 않게 한다(map.css).
          <div key={i} className="map-lock" aria-hidden="true" style={rect} onPointerDown={lock.onPointerDown} data-testid="map-lock" />
        ))}
    </div>
  )
}
