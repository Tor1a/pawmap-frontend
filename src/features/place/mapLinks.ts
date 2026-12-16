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
// 검색어: 정리한 이름(searchName) + 주소 앞 두 토큰(시·도 + 시·군·구)을 공백 하나로 잇는다.
// 예) 브릭야드 + "경기도 양평군 옥천면 상곡길 35-4" → "브릭야드 경기도 양평군". 주소가 없으면 이름만.
// 지역을 붙여 같은 이름의 다른 지점이 먼저 나오지 않게 하되, 상세 주소까지 넣으면 검색이 안 맞을 수 있어 두 토큰만 쓴다.
const KAKAO_MAP = 'https://map.kakao.com'
const KAKAO_LINK = `${KAKAO_MAP}/link`
const KAKAO_PLACE = 'https://place.map.kakao.com'
const NAVER_SEARCH = 'https://map.naver.com/p/search'

type LinkTarget = Pick<Place, 'name' | 'lat' | 'lng' | 'address' | 'kakaoPlaceId'>

// 검색어에 쓸 이름. 이름에 붙은 설명(괄호, "반려견전용층보유" 같은 끝 설명어)이 있으면 검색 결과가 0건이 되므로 지운다.
// 1) 괄호와 그 안 내용을 지운다. 단 괄호 안이 "…점"(지점명, 예: OO(강남역점))이면 괄호만 벗기고 내용은 남긴다.
//    겹친 괄호는 안쪽부터 바뀌지 않을 때까지 지우고, 짝 없는 괄호 문자는 지운다.
// 2) 맨 뒤 토큰부터 설명 토큰(보유·가능·환영·허용으로 끝남)이면 지우고, 아니면 멈춘다.
//    첫 토큰은 지우지 않는다. 3) 결과가 비면 원래 이름을 쓴다.
// "애견펜션"처럼 업종어가 이름 일부인 경우가 많아 업종어는 지우지 않는다.
// 안쪽에 어떤 종류의 괄호도 없는 괄호 한 쌍. 내용은 네 그룹 중 하나에 잡힌다.
// 내용에서 괄호 문자 8개를 모두 빼야 종류가 섞인 경우(OO카페(강남역점[반려견 동반]))에도 가장 안쪽부터 지운다.
const INNERMOST_BRACKETS =
  /\(([^()[\]（）【】]*)\)|\[([^()[\]（）【】]*)\]|（([^()[\]（）【】]*)）|【([^()[\]（）【】]*)】/g
const STRAY_BRACKETS = /[()[\]（）【】]/g
const BRANCH_NAME = /점$/
const DESCRIPTION_TOKEN = /(보유|가능|환영|허용)$/

const stripBrackets = (name: string) => {
  let current = name
  for (;;) {
    const next = current.replace(INNERMOST_BRACKETS, (_, a, b, c, d) => {
      const inner = String(a ?? b ?? c ?? d).trim()
      return BRANCH_NAME.test(inner) ? ` ${inner} ` : ' '
    })
    if (next === current) return next.replace(STRAY_BRACKETS, ' ')
    current = next
  }
}

const searchName = (name: string) => {
  const tokens = stripBrackets(name).trim().split(/\s+/).filter(Boolean)
  while (tokens.length > 1 && DESCRIPTION_TOKEN.test(tokens[tokens.length - 1])) tokens.pop()
  return tokens.join(' ') || name
}

const searchQuery = (place: Pick<Place, 'name' | 'address'>) => {
  const region = place.address?.trim().split(/\s+/).filter(Boolean).slice(0, 2) ?? []
  return [searchName(place.name), ...region].join(' ')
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
