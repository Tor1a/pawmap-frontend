import { describe, expect, it } from 'vitest'
import type { Place } from '../generated/pawmap'

const BASE = 'http://localhost/api/places'

async function getPlaces(query: string): Promise<Place[]> {
  const res = await fetch(`${BASE}?${query}`)
  expect(res.status).toBe(200)
  return res.json()
}

describe('목업 핸들러 GET /api/places', () => {
  it('기본 반경(3km) 안의 장소만 가까운 순으로 돌려준다', async () => {
    const places = await getPlaces('lat=37.5665&lng=126.978')
    const ids = places.map((p) => p.id)
    expect(ids).toHaveLength(9)
    expect(ids).not.toContain(10) // 용산 (~4.8km)
    expect(ids).not.toContain(11) // 성수 (~7km)
    expect(ids[0]).toBe(1)
  })

  it('radius 파라미터를 반영한다', async () => {
    const places = await getPlaces('lat=37.5665&lng=126.978&radius=10000')
    expect(places).toHaveLength(12)
  })

  it('petType으로 필터링한다', async () => {
    const cats = await getPlaces('lat=37.5665&lng=126.978&petType=CAT')
    expect(cats.every((p) => p.allowedPets.includes('CAT'))).toBe(true)
    expect(cats.map((p) => p.id).sort((a, b) => a - b)).toEqual([1, 4, 6, 7, 9])
  })

  it('lat/lng가 없거나 petType이 잘못되면 400', async () => {
    expect((await fetch(`${BASE}?lat=37.5`)).status).toBe(400)
    expect((await fetch(`${BASE}?lat=37.5&lng=127&petType=BIRD`)).status).toBe(400)
  })
})

describe('목업 핸들러 GET /api/places/{id}', () => {
  it('장소를 돌려준다', async () => {
    const res = await fetch(`${BASE}/4`)
    expect(res.status).toBe(200)
    expect(((await res.json()) as Place).name).toBe('고양이 서재 카페')
  })

  it('없는 id는 404', async () => {
    expect((await fetch(`${BASE}/999`)).status).toBe(404)
  })
})
