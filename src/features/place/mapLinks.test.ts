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
})
