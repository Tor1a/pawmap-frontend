import { describe, expect, it } from 'vitest'
import type { LocationCandidate, Place, ProblemDetail } from '../generated/pawmap'
import { TEST_PLACES, PLACE_DEFAULTS } from '../../../test/fixtures/places'
import { LOCATION_CANDIDATES } from '../../../test/fixtures/locations'

const BASE = 'http://localhost/api/places'

async function getPlaces(query: string): Promise<Place[]> {
  const res = await fetch(`${BASE}?${query}`)
  expect(res.status).toBe(200)
  return res.json()
}

async function expectProblem(res: Response, status: number) {
  expect(res.status).toBe(status)
  expect(res.headers.get('content-type')).toContain('application/problem+json')
  expect((await res.json()) as ProblemDetail).toMatchObject({ status, title: expect.any(String) })
}

describe('목업 핸들러 GET /api/places', () => {
  it('기본 반경(3km) 안의 장소만 가까운 순으로 돌려준다', async () => {
    const places = await getPlaces('lat=37.5665&lng=126.978')
    const ids = places.map((p) => p.id)
    expect(ids).toHaveLength(9)
    expect(ids).not.toContain(10) // 테스트 장소 10 (~4.8km)
    expect(ids).not.toContain(11) // 테스트 장소 11 (~7km)
    expect(ids[0]).toBe(1)
  })

  it('radius 파라미터를 반영한다', async () => {
    const places = await getPlaces('lat=37.5665&lng=126.978&radius=10000')
    expect(places).toHaveLength(12)
  })

  it('거리가 같으면 데이터 순서와 관계없이 id순으로 돌려준다', async () => {
    const tied: Omit<Place, 'id' | 'name'> = { category: 'CAFE', lat: 10, lng: 10, allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, petPolicies: [] }
    const originalLength = TEST_PLACES.length
    TEST_PLACES.push({ ...tied, id: 102, name: 'B' }, { ...tied, id: 101, name: 'A' })
    try {
      const places = await getPlaces('lat=10&lng=10')
      expect(places.map((p) => p.id)).toEqual([101, 102])
    } finally {
      TEST_PLACES.length = originalLength
    }
  })

  it('petType으로 필터링한다', async () => {
    const cats = await getPlaces('lat=37.5665&lng=126.978&petType=CAT')
    expect(cats.every((p) => p.allowedPets.includes('CAT'))).toBe(true)
    expect(cats.map((p) => p.id).sort((a, b) => a - b)).toEqual([1, 4, 6, 7, 9])
  })

  it.each([
    'lat=37.5',
    'lng=127',
    'lat=&lng=127',
    'lat=abc&lng=127',
    'lat=90.1&lng=127',
    'lat=-90.1&lng=127',
    'lat=37.5&lng=180.1',
    'lat=37.5&lng=-180.1',
    'lat=37.5&lng=127&radius=0',
    'lat=37.5&lng=127&radius=-1',
    'lat=37.5&lng=127&radius=1.5',
    'lat=37.5&lng=127&radius=abc',
    'lat=37.5&lng=127&radius=',
    'lat=37.5&lng=127&radius=1.0',
    'lat=37.5&lng=127&radius=1e3',
    'lat=37.5&lng=127&radius=0x10',
    'lat=37.5&lng=127&radius=%201000',
    'lat=37.5&lng=127&radius=2147483648',
    'lat=37.5&lng=127&petType=BIRD',
  ])('명세에 맞지 않는 요청은 400 ProblemDetail: %s', async (query) => {
    await expectProblem(await fetch(`${BASE}?${query}`), 400)
  })

  it.each([
    'lat=90&lng=180',
    'lat=-90&lng=-180',
    'lat=37.5&lng=127&radius=1',
    'lat=37.5&lng=127&radius=2147483647',
    // 백엔드의 Integer.parseInt가 허용하는 형식
    'lat=37.5&lng=127&radius=0100',
    'lat=37.5&lng=127&radius=%2B100',
  ])('허용되는 경계값과 형식은 200: %s', async (query) => {
    await getPlaces(query)
  })
})

describe('목업 핸들러 GET /api/places/{id}', () => {
  it('장소를 돌려준다', async () => {
    const res = await fetch(`${BASE}/4`)
    expect(res.status).toBe(200)
    expect(((await res.json()) as Place).name).toBe('테스트 장소 04')
  })

  it.each(['999', '9223372036854775807'])('없는 id는 404 ProblemDetail: %s', async (id) => {
    await expectProblem(await fetch(`${BASE}/${id}`), 404)
  })

  it.each(['abc', '1.5', '9223372036854775808'])('int64가 아닌 id는 400 ProblemDetail: %s', async (id) => {
    await expectProblem(await fetch(`${BASE}/${id}`), 400)
  })
})

describe('목업 핸들러 GET /api/locations/search', () => {
  const SEARCH = 'http://localhost/api/locations/search'

  it('지명_검색은_검색어가_포함된_후보를_준다', async () => {
    const res = await fetch(`${SEARCH}?q=${encodeURIComponent('명동')}`)
    expect(res.status).toBe(200)
    const candidates = (await res.json()) as LocationCandidate[]
    expect(candidates).toHaveLength(3)
    expect(candidates).toEqual(LOCATION_CANDIDATES)
    expect(candidates.find((c) => c.kind === 'REGION')).not.toHaveProperty('address')
  })

  it('q가_비면_400_ProblemDetail', async () => {
    await expectProblem(await fetch(`${SEARCH}?q=%20%20`), 400)
    await expectProblem(await fetch(SEARCH), 400)
    await expectProblem(await fetch(`${SEARCH}?q=${'가'.repeat(51)}`), 400)
  })

  it('일치하는_후보가_없으면_빈_배열', async () => {
    const res = await fetch(`${SEARCH}?q=${encodeURIComponent('없는지명')}`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual([])
  })
})
