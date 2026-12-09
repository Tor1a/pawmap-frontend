import type { Place } from '../../shared/api'

// 장소를 외부 지도(카카오맵·네이버 지도)로 여는 링크.
//
// 카카오맵
// - 보기: 카카오 장소 ID(kakaoPlaceId)가 있으면 place.map.kakao.com/{ID} (영업시간·리뷰·사진이 있는 장소 상세).
//   없으면(카카오에서 못 찾았거나 아직 확인 전) map.kakao.com/?q={검색어} 로 검색한다.
//   좌표 핀 링크(/link/map/이름,위도,경도)는 장소 정보 없이 핀만 찍어서 쓰지 않는다.
// - 길찾기: ID가 있으면 /link/to/{ID}, 없으면 /link/to/이름,위도,경도.
//   이름에 쉼표가 있으면 좌표 구분자와 헷갈리므로 이름은 인코딩한다.
//
// 네이버 지도
// - 보기: map.naver.com/p/search/{검색어} (네이버 장소 ID가 없으므로 항상 검색).
//
// 검색어: 이름 + 주소 앞 두 토큰(시·도 + 시·군·구)을 공백 하나로 잇는다.
// 예) 브릭야드 + "경기도 양평군 옥천면 상곡길 35-4" → "브릭야드 경기도 양평군". 주소가 없으면 이름만.
// 지역을 붙여 같은 이름의 다른 지점이 먼저 나오지 않게 하되, 상세 주소까지 넣으면 검색이 안 맞을 수 있어 두 토큰만 쓴다.
const KAKAO_MAP = 'https://map.kakao.com'
const KAKAO_LINK = `${KAKAO_MAP}/link`
const KAKAO_PLACE = 'https://place.map.kakao.com'
const NAVER_SEARCH = 'https://map.naver.com/p/search'

type LinkTarget = Pick<Place, 'name' | 'lat' | 'lng' | 'address' | 'kakaoPlaceId'>

const searchQuery = (place: Pick<Place, 'name' | 'address'>) => {
  const region = place.address?.trim().split(/\s+/).filter(Boolean).slice(0, 2) ?? []
  return [place.name, ...region].join(' ')
}

const byCoordinates = (place: LinkTarget) => `${encodeURIComponent(place.name)},${place.lat},${place.lng}`

export const kakaoMapViewUrl = (place: LinkTarget) =>
  place.kakaoPlaceId
    ? `${KAKAO_PLACE}/${encodeURIComponent(place.kakaoPlaceId)}`
    : `${KAKAO_MAP}/?q=${encodeURIComponent(searchQuery(place))}`

export const kakaoMapRouteUrl = (place: LinkTarget) =>
  `${KAKAO_LINK}/to/${place.kakaoPlaceId ? encodeURIComponent(place.kakaoPlaceId) : byCoordinates(place)}`

export const naverMapViewUrl = (place: Pick<Place, 'name' | 'address'>) =>
  `${NAVER_SEARCH}/${encodeURIComponent(searchQuery(place))}`
