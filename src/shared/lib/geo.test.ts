import { describe, expect, it } from 'vitest'
import { distanceMeters, MAX_RADIUS_M, MIN_RADIUS_M, roundCoord, viewRadius } from './geo'

describe('geo', () => {
  it('서울시청 ↔ 광화문은 약 700m', () => {
    const d = distanceMeters({ lat: 37.5665, lng: 126.978 }, { lat: 37.5725, lng: 126.9768 })
    expect(d).toBeGreaterThan(600)
    expect(d).toBeLessThan(800)
  })

  it('좌표를 소수점 4자리로 반올림한다', () => {
    expect(roundCoord(37.566512345)).toBe(37.5665)
  })

  describe('viewRadius (지도 중심 → 화면 북동쪽 모서리 거리)', () => {
    const center = { lat: 37.5665, lng: 126.978 }
    /** center에서 정북으로 meters만큼 떨어진 점. */
    const north = (meters: number) => ({ lat: center.lat + meters / 111_195, lng: center.lng })

    it('3km보다 가까우면 최소 반경 3000을 쓴다', () => {
      expect(viewRadius(center, north(1200))).toEqual({ radius: MIN_RADIUS_M, clamped: false })
    })

    it('1km 단위로 올린다', () => {
      expect(viewRadius(center, north(12_345))).toEqual({ radius: 13_000, clamped: false })
    })

    it('50km 안이면 상한에 걸리지 않는다', () => {
      expect(viewRadius(center, north(49_990))).toEqual({ radius: MAX_RADIUS_M, clamped: false })
    })

    it('50km를 넘으면 50000으로 자르고 상한에 걸렸다고 알린다', () => {
      expect(viewRadius(center, north(80_000))).toEqual({ radius: MAX_RADIUS_M, clamped: true })
    })

    it.each([
      [2_999, 3000],
      [3_001, 4000],
      [4_999, 5000],
      [5_001, 6000],
    ])('원값 %sm는 3~50km 사이에서 1km 단위로 올려 %s가 된다', (raw, expected) => {
      expect(viewRadius(center, north(raw))).toEqual({ radius: expected, clamped: false })
    })

    it('중심과 모서리가 같은 점이어도 최소 반경 3000이다', () => {
      expect(viewRadius(center, center)).toEqual({ radius: MIN_RADIUS_M, clamped: false })
    })

    it('50km 바로 안(49_999m)은 clamped가 아니고 바로 밖(50_001m)은 clamped이며 반경은 같다', () => {
      expect(viewRadius(center, north(49_999))).toEqual({ radius: MAX_RADIUS_M, clamped: false })
      expect(viewRadius(center, north(50_001))).toEqual({ radius: MAX_RADIUS_M, clamped: true })
    })

    it('50km 안에서 올림한 값이 상한을 넘지 않는다(49_001m → 50000)', () => {
      expect(viewRadius(center, north(49_001))).toEqual({ radius: 50_000, clamped: false })
    })

    it('동쪽으로 벌어진 모서리도 같은 거리로 센다', () => {
      const east = { lat: center.lat, lng: center.lng + 0.2 } // 위도 37.57도에서 약 17.7km
      const d = distanceMeters(center, east)
      expect(viewRadius(center, east)).toEqual({ radius: Math.ceil(d / 1000) * 1000, clamped: false })
    })
  })
})
