export type LatLng = { lat: number; lng: number }

/** 서울시청. 현재 위치를 쓸 수 없을 때의 기본 지도 중심. */
export const DEFAULT_CENTER: LatLng = { lat: 37.5665, lng: 126.978 }

/** 기본 검색 반경 (미터). openapi.yaml의 radius 기본값과 같다. */
export const DEFAULT_RADIUS_M = 3000

/** 지도 화면으로 정하는 반경의 최소값. 확대해도 목록이 기본 반경보다 줄지 않게 한다. */
export const MIN_RADIUS_M = DEFAULT_RADIUS_M

/** 지도 화면으로 정하는 반경의 최대값(50km). 핀·목록을 한 번에 너무 많이 그리지 않게 한다. */
export const MAX_RADIUS_M = 50_000

const EARTH_RADIUS_M = 6_371_000

/** 두 좌표 사이의 거리(미터, haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

/** 지도를 조금 움직일 때마다 재요청하지 않도록 좌표를 약 10m 단위로 반올림한다. */
export function roundCoord(value: number): number {
  return Math.round(value * 10_000) / 10_000
}

/**
 * 지도 화면을 덮는 조회 반경. 중심에서 화면 북동쪽 모서리까지의 거리(화면 대각선의 절반)를 쓴다.
 * 창 크기가 조금 바뀔 때마다 재요청하지 않도록 1km 단위로 올리고, MIN~MAX 사이로 자른다.
 * clamped: 화면이 상한보다 넓어 일부만 조회하는지.
 */
export function viewRadius(center: LatLng, northEast: LatLng): { radius: number; clamped: boolean } {
  const raw = distanceMeters(center, northEast)
  const rounded = Math.ceil(raw / 1000) * 1000
  return {
    radius: Math.min(MAX_RADIUS_M, Math.max(MIN_RADIUS_M, rounded)),
    clamped: raw > MAX_RADIUS_M,
  }
}
