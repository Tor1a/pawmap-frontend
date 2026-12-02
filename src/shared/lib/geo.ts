export type LatLng = { lat: number; lng: number }

/** 서울시청. 현재 위치를 쓸 수 없을 때의 기본 지도 중심. */
export const DEFAULT_CENTER: LatLng = { lat: 37.5665, lng: 126.978 }

/** 기본 검색 반경 (미터). openapi.yaml의 radius 기본값과 같다. */
export const DEFAULT_RADIUS_M = 3000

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
