import { describe, expect, it } from 'vitest'
import { kakaoMapRouteUrl, kakaoMapViewUrl, naverMapViewUrl } from './mapLinks'

const PLACE = { name: '브릭야드', lat: 37.5, lng: 127.0 }
const ADDRESS = '경기도 양평군 옥천면 상곡길 35-4'
const QUERY = encodeURIComponent('브릭야드 경기도 양평군')

describe('mapLinks', () => {
  it('네이버 지도는 이름과 주소 앞 두 토큰(시·도 + 시·군·구)으로 검색한다', () => {
    expect(naverMapViewUrl({ ...PLACE, address: ADDRESS })).toBe(`https://map.naver.com/p/search/${QUERY}`)
  })

  it('주소가 없으면 이름만으로 검색한다', () => {
    expect(naverMapViewUrl(PLACE)).toBe(`https://map.naver.com/p/search/${encodeURIComponent('브릭야드')}`)
  })

  it('주소 토큰 사이 공백이 여러 개여도 한 칸으로 잇는다', () => {
    expect(naverMapViewUrl({ ...PLACE, address: '  경기도   양평군  옥천면 ' })).toBe(
      `https://map.naver.com/p/search/${QUERY}`,
    )
  })

  it('주소 토큰이 하나뿐이면 그 하나만 붙인다', () => {
    expect(naverMapViewUrl({ ...PLACE, address: '세종특별자치시' })).toBe(
      `https://map.naver.com/p/search/${encodeURIComponent('브릭야드 세종특별자치시')}`,
    )
  })

  it('카카오 장소 ID가 없으면 카카오맵 보기는 같은 검색어로 카카오맵을 검색한다', () => {
    expect(kakaoMapViewUrl({ ...PLACE, address: ADDRESS })).toBe(`https://map.kakao.com/?q=${QUERY}`)
  })

  it('카카오 장소 ID가 있으면 카카오맵 보기는 장소 상세, 길찾기는 그 장소로 연다', () => {
    const place = { ...PLACE, address: ADDRESS, kakaoPlaceId: '1843265871' }
    expect(kakaoMapViewUrl(place)).toBe('https://place.map.kakao.com/1843265871')
    expect(kakaoMapRouteUrl(place)).toBe('https://map.kakao.com/link/to/1843265871')
  })

  it('카카오 장소 ID가 없으면 길찾기는 이름(인코딩)과 좌표로 연다', () => {
    expect(kakaoMapRouteUrl({ ...PLACE, name: '카페, 숲길' })).toBe(
      'https://map.kakao.com/link/to/%EC%B9%B4%ED%8E%98%2C%20%EC%88%B2%EA%B8%B8,37.5,127',
    )
  })

  describe('검색어 이름 정리 (카카오 ID가 없을 때)', () => {
    const queryOf = (name: string) => decodeURIComponent(naverMapViewUrl({ name }).split('/').pop()!)

    it.each([
      ['해운대영무파라드호텔 반려견전용층보유', '해운대영무파라드호텔'],
      ['리멤버 애견동반펜션', '리멤버 애견동반펜션'],
      ['강화 어나더153 애견펜션', '강화 어나더153 애견펜션'],
      ['OO카페(반려견 동반)', 'OO카페'],
      ['동반가능', '동반가능'],
      // 괄호 안이 지점명(…점)이면 괄호만 벗기고 지점명은 남긴다
      ['OO(강남역점)', 'OO 강남역점'],
      ['OO카페【서면점】', 'OO카페 서면점'],
      // 겹친 괄호는 안쪽부터 모두 지우고, 짝 없는 괄호 문자는 지운다
      ['A(B(C)D)', 'A'],
      ['A카페(반려견(소형견) 동반)', 'A카페'],
      ['A카페 (반려견 동반', 'A카페 반려견 동반'],
      // 괄호 종류가 섞여도 가장 안쪽 설명부터 지워 지점명은 남긴다
      ['OO카페(강남역점[반려견 동반])', 'OO카페 강남역점'],
      ['OO카페[강남역점(반려견 동반)]', 'OO카페 강남역점'],
      // 괄호 종류별
      ['OO카페[반려견 동반]', 'OO카페'],
      ['OO카페（반려견 동반）', 'OO카페'],
      ['OO카페【반려견 동반】', 'OO카페'],
      ['(구)OO카페', 'OO카페'],
      ['OO(본점)카페', 'OO 본점 카페'],
      // 괄호만 있거나 지우면 비는 이름은 원래 이름
      ['(반려견 동반)', '(반려견 동반)'],
      ['[동반가능]', '[동반가능]'],
      // 설명 토큰이 여러 개면 맨 뒤부터 모두 지우되 첫 토큰은 남긴다
      ['호텔 반려견전용층보유 동반가능', '호텔'],
      ['동반가능 반려견동반환영', '동반가능'],
      ['호텔 입장허용 동반환영 이용가능', '호텔'],
      // 설명 토큰이 중간에 있으면 멈춘다
      ['호텔 동반가능 본관', '호텔 동반가능 본관'],
      ['호텔 본관 동반가능', '호텔 본관'],
      // 토큰이 한 개이면 접미어가 붙어 있어도 지우지 않는다
      ['펜션반려견동반가능', '펜션반려견동반가능'],
      // 설명어로 끝나지 않는 비슷한 말은 유지
      ['호텔 가능성', '호텔 가능성'],
      ['호텔 보유량', '호텔 보유량'],
      // 공백 정리
      ['  호텔   동반가능  ', '호텔'],
      ['', ''],
    ])('%s → %s', (name, expected) => {
      expect(queryOf(name)).toBe(expected)
    })

    it('정리한 이름에 지역을 붙이고, 카카오맵 보기도 같은 검색어를 쓴다', () => {
      const place = { ...PLACE, name: '해운대영무파라드호텔 반려견전용층보유', address: '부산광역시 해운대구 중동 1' }
      const query = encodeURIComponent('해운대영무파라드호텔 부산광역시 해운대구')
      expect(naverMapViewUrl(place)).toBe(`https://map.naver.com/p/search/${query}`)
      expect(kakaoMapViewUrl(place)).toBe(`https://map.kakao.com/?q=${query}`)
    })

    it('길찾기는 원래 이름을 그대로 쓴다', () => {
      expect(kakaoMapRouteUrl({ ...PLACE, name: '호텔 동반가능' })).toBe(
        `https://map.kakao.com/link/to/${encodeURIComponent('호텔 동반가능')},37.5,127`,
      )
    })
  })
})
