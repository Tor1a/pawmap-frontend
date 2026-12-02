import { describe, expect, it } from 'vitest'
import { distanceMeters, roundCoord } from './geo'

describe('geo', () => {
  it('서울시청 ↔ 광화문은 약 700m', () => {
    const d = distanceMeters({ lat: 37.5665, lng: 126.978 }, { lat: 37.5725, lng: 126.9768 })
    expect(d).toBeGreaterThan(600)
    expect(d).toBeLessThan(800)
  })

  it('좌표를 소수점 4자리로 반올림한다', () => {
    expect(roundCoord(37.566512345)).toBe(37.5665)
  })
})
