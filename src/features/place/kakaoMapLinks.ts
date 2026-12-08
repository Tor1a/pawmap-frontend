import type { Place } from '../../shared/api'

// 카카오맵 URL 링크 형식: /link/map/이름,위도,경도 (지도 보기), /link/to/이름,위도,경도 (길찾기)
// 이름에 쉼표가 있으면 좌표 구분자와 헷갈리므로 이름은 인코딩한다.
const BASE = 'https://map.kakao.com/link'

const target = (place: Pick<Place, 'name' | 'lat' | 'lng'>) =>
  `${encodeURIComponent(place.name)},${place.lat},${place.lng}`

export const kakaoMapViewUrl = (place: Pick<Place, 'name' | 'lat' | 'lng'>) => `${BASE}/map/${target(place)}`

export const kakaoMapRouteUrl = (place: Pick<Place, 'name' | 'lat' | 'lng'>) => `${BASE}/to/${target(place)}`
