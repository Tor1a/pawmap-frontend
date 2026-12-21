import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { Place } from '../../shared/api'
import { clusterPlaces, type ClusterItem, type ClusterView } from './clusterPlaces'
import {
  CLUSTER_COUNT_ATTR,
  CLUSTER_GRID_PX,
  CLUSTERED_PLACES_ATTR,
  clusterSize,
  clusterText,
  clusterTitle,
  pxScale,
} from './clusterOptions'
import { DEFAULT_MARKER_IMAGE } from './markerImages'

type Options = {
  map: kakao.maps.Map | null
  places: Place[]
  selectedPlaceId: number | null
  /** 제보 중이면 동그라미를 눌러도 아무 일이 없다(F-6) */
  inert: boolean
  onSelectPlace: (id: number) => void
  /** 데이터 속성을 적을 지도 틀 */
  frameRef: RefObject<HTMLDivElement | null>
}

/**
 * 장소 핀을 직접 묶어 지도에 그린다(설계안 v2 3.2절, C4).
 * SDK 객체와 캐시는 지도 하나마다 만드는 ClusterLayer가 갖고, 이 훅은 React 값이 바뀔 때 알려 주기만 한다.
 * - 다시 묶는 때: places·선택이 바뀔 때(같은 값으로 다시 렌더되면 묶지 않음), 지도 zoom_changed·idle.
 * - 제보 중 전환은 다시 묶지 않고 붙어 있는 동그라미의 모양·제목만 바꾼다.
 * - 지도가 바뀌거나 언마운트되면 동그라미·마커·지도 이벤트·캐시를 모두 정리한다.
 */
export function useClusterLayer({ map, places, selectedPlaceId, inert, onSelectPlace, frameRef }: Options) {
  // 마커에 건 클릭 리스너를 렌더마다 다시 걸지 않도록 최신 onSelectPlace는 ref로 읽는다.
  const onSelectRef = useRef(onSelectPlace)
  useLayoutEffect(() => {
    onSelectRef.current = onSelectPlace
  })

  const layerRef = useRef<ClusterLayer | null>(null)

  // 아래 effect들보다 먼저 선언해, 지도가 바뀔 때 정리가 새 지도에 그리기보다 앞서게 한다.
  useLayoutEffect(() => {
    if (!map) return
    const layer = new ClusterLayer(map, frameRef, (id) => onSelectRef.current(id))
    layerRef.current = layer
    return () => {
      layer.destroy()
      layerRef.current = null
    }
  }, [map, frameRef])

  useLayoutEffect(() => {
    layerRef.current?.setInert(inert)
  }, [map, inert])

  useLayoutEffect(() => {
    layerRef.current?.update(places, selectedPlaceId)
  }, [map, places, selectedPlaceId])
}

type CachedMarker = { marker: kakao.maps.Marker; lat: number; lng: number; name: string; onClick: () => void; shown: boolean }
type ClusterOverlay = { overlay: kakao.maps.CustomOverlay; el: HTMLDivElement; count: number }

const INERT_CLASS = 'cluster-marker--inert'
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** 지도 하나에 붙는 묶기 층. React 밖의 SDK 객체 수명을 갖는다. */
class ClusterLayer {
  private readonly map: kakao.maps.Map
  private readonly frameRef: RefObject<HTMLDivElement | null>
  private readonly onSelect: (id: number) => void
  private readonly onMapChange = () => this.redraw(false)

  private places: Place[] | null = null
  private selectedId: number | null = null
  private inert = false
  /** 좌표 캐시(장소마다 toCoords 한 번). places에서 빠진 id는 그때 지운다 */
  private readonly coords = new Map<number, ClusterItem>()
  private readonly names = new Map<number, string>()
  private items: ClusterItem[] = []
  /** 낱개 마커 캐시. 처음 낱개가 될 때 만들고, 묶음에 들어가면 떼기만 한다 */
  private readonly markers = new Map<number, CachedMarker>()
  private overlays: ClusterOverlay[] = []
  private drawn: { level: number; view: ClusterView } | null = null
  private markerImage: kakao.maps.MarkerImage | null = null
  private checkedLevel: number | null = null
  private warned = false

  constructor(map: kakao.maps.Map, frameRef: RefObject<HTMLDivElement | null>, onSelect: (id: number) => void) {
    this.map = map
    this.frameRef = frameRef
    this.onSelect = onSelect
    kakao.maps.event.addListener(map, 'zoom_changed', this.onMapChange)
    kakao.maps.event.addListener(map, 'idle', this.onMapChange)
  }

  /** places나 선택이 바뀌었을 때 부른다. 둘 다 그대로면(빈 목록이 새 배열로 온 경우 포함) 다시 묶지 않는다. */
  update(places: Place[], selectedId: number | null) {
    const samePlaces = places === this.places || (places.length === 0 && this.places?.length === 0)
    if (samePlaces && selectedId === this.selectedId) return
    this.selectedId = selectedId
    if (!samePlaces) this.syncPlaces(places)
    this.places = places
    this.redraw(true)
  }

  /** 제보 중 전환. 다시 묶지 않고 붙어 있는 동그라미의 클래스·제목만 바꾼다. 새로 만드는 동그라미도 이 값을 따른다 */
  setInert(inert: boolean) {
    if (inert === this.inert) return
    this.inert = inert
    for (const o of this.overlays) decorate(o.el, o.count, inert)
  }

  destroy() {
    kakao.maps.event.removeListener(this.map, 'zoom_changed', this.onMapChange)
    kakao.maps.event.removeListener(this.map, 'idle', this.onMapChange)
    for (const o of this.overlays) o.overlay.setMap(null)
    this.overlays = []
    for (const cached of this.markers.values()) removeMarker(cached)
    this.markers.clear()
    this.coords.clear()
    this.names.clear()
    this.items = []
  }

  /** 좌표·마커 캐시를 places에 맞춘다. 빠진 장소는 지우고, 좌표·이름이 바뀐 장소의 마커는 다시 만든다. */
  private syncPlaces(next: Place[]) {
    const seen = new Set<number>()
    const items: ClusterItem[] = []
    for (const p of next) {
      seen.add(p.id)
      let item = this.coords.get(p.id)
      if (!item || item.lat !== p.lat || item.lng !== p.lng) {
        const c = new kakao.maps.LatLng(p.lat, p.lng).toCoords()
        item = { id: p.id, x: c.getX(), y: c.getY(), lat: p.lat, lng: p.lng }
        this.coords.set(p.id, item)
      }
      items.push(item)
      this.names.set(p.id, p.name)
      const cached = this.markers.get(p.id)
      if (cached && (cached.lat !== p.lat || cached.lng !== p.lng || cached.name !== p.name)) {
        removeMarker(cached)
        this.markers.delete(p.id)
      }
    }
    for (const id of this.coords.keys()) if (!seen.has(id)) this.coords.delete(id)
    for (const id of this.names.keys()) if (!seen.has(id)) this.names.delete(id)
    for (const [id, cached] of this.markers) {
      if (seen.has(id)) continue
      removeMarker(cached)
      this.markers.delete(id)
    }
    this.items = items
  }

  /** 지금 레벨·범위로 다시 묶어 그린다. force가 아니면(지도 이벤트) 직전과 레벨·범위가 같을 때 건너뛴다. */
  private redraw(force: boolean) {
    const map = this.map
    const level = map.getLevel()
    const bounds = map.getBounds()
    const sw = bounds.getSouthWest().toCoords()
    const ne = bounds.getNorthEast().toCoords()
    const view: ClusterView = { minX: sw.getX(), maxX: ne.getX(), minY: sw.getY(), maxY: ne.getY() }
    const last = this.drawn
    if (!force && last && last.level === level && sameView(last.view, view)) return
    this.drawn = { level, view }

    if (import.meta.env.DEV && this.checkedLevel !== level) {
      this.checkedLevel = level
      if (!this.warned && projectionDrifts(map, level)) {
        this.warned = true
        console.warn(`[cluster] 레벨 ${level}에서 투영 상수와 SDK 투영이 60px 거리에서 1px 넘게 다릅니다. clusterOptions.ts의 pxScale을 확인하세요.`)
      }
    }

    const { clusters, singles } = clusterPlaces({ items: this.items, level, view, excludeId: this.selectedId })

    // 동그라미는 다시 묶을 때마다 지우고 새로 만든다(설계안 v2 3.2절).
    for (const o of this.overlays) o.overlay.setMap(null)
    let clusteredPlaces = 0
    this.overlays = clusters.map((c) => {
      const count = c.ids.length
      clusteredPlaces += count
      const position = new kakao.maps.LatLng(c.lat, c.lng)
      const el = document.createElement('div')
      el.setAttribute('aria-hidden', 'true')
      el.textContent = clusterText(count)
      decorate(el, count, this.inert)
      el.addEventListener('click', () => this.zoomInto(position))
      // clickable: false — 동그라미 위에서 시작한 끌기도 지도를 움직인다(AC-6-3). 누름은 DIV가 직접 받는다.
      const overlay = new kakao.maps.CustomOverlay({ position, content: el, xAnchor: 0.5, yAnchor: 0.5, zIndex: 0, clickable: false })
      overlay.setMap(map)
      return { overlay, el, count }
    })

    const singleIds = new Set(singles)
    for (const [id, cached] of this.markers) {
      if (cached.shown && !singleIds.has(id)) {
        cached.marker.setMap(null)
        cached.shown = false
      }
    }
    for (const id of singles) {
      const cached = this.markers.get(id) ?? this.createMarker(id)
      if (!cached.shown) {
        cached.marker.setMap(map)
        cached.shown = true
      }
    }

    const frame = this.frameRef.current
    frame?.setAttribute(CLUSTER_COUNT_ATTR, String(clusters.length))
    frame?.setAttribute(CLUSTERED_PLACES_ATTR, String(clusteredPlaces))
  }

  /** 동그라미 누름: 누른 자리를 고정한 채 한 단계 확대한다. 감속 모드면 애니메이션 없이. 제보 중이면 아무것도 안 한다 */
  private zoomInto(anchor: kakao.maps.LatLng) {
    if (this.inert) return
    const animate = !window.matchMedia(REDUCED_MOTION_QUERY).matches
    this.map.setLevel(this.map.getLevel() - 1, { anchor, animate })
  }

  private createMarker(id: number): CachedMarker {
    const item = this.coords.get(id)!
    const name = this.names.get(id) ?? ''
    this.markerImage ??= new kakao.maps.MarkerImage(
      DEFAULT_MARKER_IMAGE.src,
      new kakao.maps.Size(DEFAULT_MARKER_IMAGE.size.width, DEFAULT_MARKER_IMAGE.size.height),
      { offset: new kakao.maps.Point(DEFAULT_MARKER_IMAGE.options.offset.x, DEFAULT_MARKER_IMAGE.options.offset.y) },
    )
    const marker = new kakao.maps.Marker({
      position: new kakao.maps.LatLng(item.lat, item.lng),
      title: name,
      zIndex: 1,
      image: this.markerImage,
    })
    const onClick = () => this.onSelect(id)
    kakao.maps.event.addListener(marker, 'click', onClick)
    const cached: CachedMarker = { marker, lat: item.lat, lng: item.lng, name, onClick, shown: false }
    this.markers.set(id, cached)
    return cached
  }
}

function removeMarker(cached: CachedMarker) {
  kakao.maps.event.removeListener(cached.marker, 'click', cached.onClick)
  if (cached.shown) cached.marker.setMap(null)
  cached.shown = false
}

/** 동그라미 DIV의 크기 클래스·제보 중 표시·제목을 정한다. */
function decorate(el: HTMLDivElement, count: number, inert: boolean) {
  el.className = `cluster-marker cluster-marker--${clusterSize(count)}${inert ? ` ${INERT_CLASS}` : ''}`
  el.title = clusterTitle(count, inert)
}

function sameView(a: ClusterView, b: ClusterView) {
  return a.minX === b.minX && a.maxX === b.maxX && a.minY === b.minY && a.maxY === b.maxY
}

/**
 * 개발 모드 대조(C1): 지도 가운데에서 가로로 60px 떨어진 두 점을 SDK로 투영해, 상수로 계산한 거리와 1px 넘게 다르면 true.
 * import.meta.env.DEV 안에서만 부르므로 프로덕션 번들에는 들어가지 않는다.
 */
function projectionDrifts(map: kakao.maps.Map, level: number): boolean {
  const projection = map.getProjection()
  const center = map.getCenter().toCoords()
  const offset = CLUSTER_GRID_PX * pxScale(level)
  const a = projection.containerPointFromCoords(center.toLatLng())
  const b = projection.containerPointFromCoords(new kakao.maps.Coords(center.getX() + offset, center.getY()).toLatLng())
  return Math.abs(Math.hypot(b.x - a.x, b.y - a.y) - CLUSTER_GRID_PX) > 1
}
