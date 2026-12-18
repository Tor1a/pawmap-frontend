import { describe, expect, it } from 'vitest'
import type {
  LocationCandidate,
  Place,
  PlaceSubmissionRequest,
  PlaceSubmissionResult,
  ProblemDetail,
  ReportRequest,
  ReviewPage,
  ReviewSummary,
  SubmissionCandidate,
} from '../generated/pawmap'
import { MOCK_MEMBER, expireMockSession, failMock, resetMockCommunity, resetMockReviews, seedMockDemo, seedMockPlaces, seedMockReviewsForPlace, seedMockReporterIds, seedMockReporters, seedMockRetiredPlace, seedMockReviews, seedMockSubmittedPlace, type MockReview } from './handlers'
import { failOnce } from '../../../test/mockFailures'
import { OTHER_MEMBER_ID, SUBMISSION_CENTER, TEST_SUBMITTED_PLACES } from '../../../test/fixtures/submissions'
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

// ── 제보·신고 ──

const API = 'http://localhost/api'
const AUTH = { Authorization: 'Bearer mock-access-token-1' }
const [CAFE, PARK, FAR] = TEST_SUBMITTED_PLACES
const NEARBY = `${API}/place-submissions/nearby?lat=${SUBMISSION_CENTER.lat}&lng=${SUBMISSION_CENTER.lng}`

function send(path: string, method: string, body?: unknown, headers: Record<string, string> = AUTH) {
  return fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

const REVIEW = { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '테스트 한줄평' } as const
const SUBMISSION: PlaceSubmissionRequest = { name: '테스트 새 장소', category: 'CAFE', lat: 37.6, lng: 127.0, review: { ...REVIEW, pets: ['DOG'], sizes: ['SMALL'] } }
const reportPlace = (targetId: number, reason: ReportRequest['reason'] = 'NOT_EXIST', memo?: string) =>
  send('/reports', 'POST', { targetType: 'PLACE', targetId, reason, ...(memo === undefined ? {} : { memo }) })
const reportReview = (targetId: number, reason: ReportRequest['reason'] = 'ABUSIVE') =>
  send('/reports', 'POST', { targetType: 'REVIEW', targetId, reason })

function seedPlaces() {
  seedMockSubmittedPlace(CAFE, MOCK_MEMBER.id)
  seedMockSubmittedPlace(PARK, OTHER_MEMBER_ID)
  seedMockSubmittedPlace(FAR, OTHER_MEMBER_ID)
}

function otherReview(id: number, placeId: number): MockReview {
  const now = '2026-12-01T00:00:00Z'
  return { id, placeId, memberId: OTHER_MEMBER_ID, nickname: '테스트 회원', createdAt: now, updatedAt: now, hidden: false, pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true }
}

describe('목업 핸들러 GET /api/place-submissions/nearby', () => {
  it('100m 안의 보이는 장소를 가까운 순으로, 거리는 반올림해서 준다', async () => {
    seedPlaces()
    const res = await send(NEARBY.replace(API, ''), 'GET')
    expect(res.status).toBe(200)
    const list = (await res.json()) as SubmissionCandidate[]
    expect(list.map((c) => c.id)).toEqual([9001, 9002])
    expect(list[0]).toEqual({ id: 9001, name: CAFE.name, category: 'CAFE', lat: CAFE.lat, lng: CAFE.lng, distanceMeters: expect.any(Number) })
    expect(Number.isInteger(list[0].distanceMeters)).toBe(true)
    expect(list[0].distanceMeters).toBeLessThan(list[1].distanceMeters)
  })

  it('공공데이터 장소도 100m 안이면 나온다', async () => {
    const res = await send('/place-submissions/nearby?lat=37.5671&lng=126.9794', 'GET')
    expect(((await res.json()) as SubmissionCandidate[]).map((c) => c.id)).toContain(1)
  })

  it('최대 10개만 준다', async () => {
    for (let i = 0; i < 12; i++) seedMockSubmittedPlace({ ...CAFE, id: 9100 + i, name: `테스트 제보 ${i}` }, OTHER_MEMBER_ID)
    const list = (await (await send(NEARBY.replace(API, ''), 'GET')).json()) as SubmissionCandidate[]
    expect(list).toHaveLength(10)
  })

  it('401: Bearer가 없으면', async () => {
    await expectProblem(await send(NEARBY.replace(API, ''), 'GET', undefined, {}), 401)
  })

  it('400: lat=91이면 ProblemDetail', async () => {
    const res = await send(`/place-submissions/nearby?lat=91&lng=${SUBMISSION_CENTER.lng}`, 'GET')
    await expectProblem(res, 400)
  })

  it.each(['lat=91&lng=127', 'lat=37.5', 'lat=abc&lng=127', 'lat=37.5&lng=181'])('400: %s', async (query) => {
    await expectProblem(await send(`/place-submissions/nearby?${query}`, 'GET'), 400)
  })
})

describe('목업 핸들러 POST /api/place-submissions', () => {
  it('새 장소를 만들고 201 PlaceSubmissionResult를 준다. 장소는 userSubmitted이고 USER 근거를 가진다', async () => {
    const res = await send('/place-submissions', 'POST', SUBMISSION)
    expect(res.status).toBe(201)
    const result = (await res.json()) as PlaceSubmissionResult
    expect(result).toEqual({ placeId: expect.any(Number), linkedToExisting: false })

    const place = (await (await fetch(`${BASE}/${result.placeId}`)).json()) as Place
    expect(place).toMatchObject({ name: '테스트 새 장소', userSubmitted: true, allowedPets: ['DOG'] })
    expect(place.petPolicies).toEqual([expect.objectContaining({ source: 'USER', sourceName: '사용자 제보' })])
    const summary = (await (await fetch(`${BASE}/${result.placeId}/review-summary`)).json()) as ReviewSummary
    expect(summary.reviewCount).toBe(1)
  })

  it('이름 앞뒤 공백은 지운다', async () => {
    const result = (await (await send('/place-submissions', 'POST', { ...SUBMISSION, name: '  테스트 공백  ' })).json()) as PlaceSubmissionResult
    expect(((await (await fetch(`${BASE}/${result.placeId}`)).json()) as Place).name).toBe('테스트 공백')
  })

  it('같은 이름(띄어쓰기 무시)에 100m 안이면 새로 만들지 않고 연결한다', async () => {
    seedPlaces()
    const body = { ...SUBMISSION, name: '테스트제보카페', lat: CAFE.lat, lng: CAFE.lng }
    const result = (await (await send('/place-submissions', 'POST', body)).json()) as PlaceSubmissionResult
    expect(result).toEqual({ placeId: 9001, linkedToExisting: true })
    const page = (await (await fetch(`${BASE}/9001/reviews`)).json()) as ReviewPage
    expect(page.totalElements).toBe(1)
  })

  it('연결한 장소에 내 리뷰가 이미 있으면 리뷰를 새로 쓰지 않는다', async () => {
    seedPlaces()
    const body = { ...SUBMISSION, name: CAFE.name, lat: CAFE.lat, lng: CAFE.lng }
    await send('/place-submissions', 'POST', body)
    const second = await send('/place-submissions', 'POST', body)
    expect(second.status).toBe(201)
    expect(((await (await fetch(`${BASE}/9001/reviews`)).json()) as ReviewPage).totalElements).toBe(1)
  })

  it('이름 매칭은 백엔드 PlaceMatcher와 같다: 짧은 쪽이 2자 미만이면 새 장소("숲속카페" 옆의 "숲")', async () => {
    seedMockSubmittedPlace({ ...CAFE, id: 9200, name: '숲속카페' }, OTHER_MEMBER_ID)
    const forest = (await (await send('/place-submissions', 'POST', { ...SUBMISSION, name: '숲', lat: CAFE.lat, lng: CAFE.lng })).json()) as PlaceSubmissionResult
    expect(forest.linkedToExisting).toBe(false)
    expect(forest.placeId).not.toBe(9200)
    // 2자면 포함 관계로 연결된다.
    const two = (await (await send('/place-submissions', 'POST', { ...SUBMISSION, name: '숲속', lat: CAFE.lat, lng: CAFE.lng })).json()) as PlaceSubmissionResult
    expect(two).toEqual({ placeId: 9200, linkedToExisting: true })
  })

  it('이름 매칭은 NFKC로 전각·반각을 같게 보고(ＡＢＣ카페 = abc카페), 가운뎃점 ㆍ(U+318D)는 지운다', async () => {
    seedMockSubmittedPlace({ ...CAFE, id: 9201, name: 'ＡＢＣ카페' }, OTHER_MEMBER_ID)
    const abc = (await (await send('/place-submissions', 'POST', { ...SUBMISSION, name: 'abc카페', lat: CAFE.lat, lng: CAFE.lng })).json()) as PlaceSubmissionResult
    expect(abc).toEqual({ placeId: 9201, linkedToExisting: true })

    seedMockSubmittedPlace({ ...CAFE, id: 9202, name: '멍ㆍ냥식당', lat: 37.59, lng: 127.0 }, OTHER_MEMBER_ID)
    const dot = (await (await send('/place-submissions', 'POST', { ...SUBMISSION, name: '멍냥식당', lat: 37.59, lng: 127.0 })).json()) as PlaceSubmissionResult
    expect(dot).toEqual({ placeId: 9202, linkedToExisting: true })
  })

  it('새 제보 장소의 USER 근거 scope는 리뷰의 visitedArea로 정해진다(INDOOR는 ALL_AREAS, 그 밖은 PARTIAL)', async () => {
    const cases = [['INDOOR', 'ALL_AREAS'], ['OUTDOOR_ONLY', 'PARTIAL'], ['PARTIAL', 'PARTIAL']] as const
    for (const [i, [visitedArea, scope]] of cases.entries()) {
      const body = { ...SUBMISSION, name: `테스트 구역 ${i}`, lat: 37.6 + i * 0.01, review: { ...SUBMISSION.review, visitedArea } }
      const { placeId } = (await (await send('/place-submissions', 'POST', body)).json()) as PlaceSubmissionResult
      const place = (await (await fetch(`${BASE}/${placeId}`)).json()) as Place
      expect(place.petPolicies[0]).toMatchObject({ source: 'USER', scope })
    }
  })

  it('보이는 일치 장소가 없으면 공공데이터에서 빠졌던(은퇴) 일치 장소를 되살려 그 ID로 연결한다. 보이는 장소가 있으면 그쪽이 먼저다 (openapi 265행, Codex 리뷰 2 #6)', async () => {
    const retired: Place = { ...CAFE, id: 9300, name: '은퇴한 공원 카페', userSubmitted: false }
    seedMockRetiredPlace(retired)
    // 은퇴 장소는 보이지 않는다(상세 404, 근처 후보에 없음).
    expect((await fetch(`${BASE}/9300`)).status).toBe(404)
    const nearby = (await (await send(`/place-submissions/nearby?lat=${CAFE.lat}&lng=${CAFE.lng}`, 'GET')).json()) as SubmissionCandidate[]
    expect(nearby.map((c) => c.id)).not.toContain(9300)

    const body = { ...SUBMISSION, name: '은퇴한공원카페', lat: CAFE.lat, lng: CAFE.lng }
    const result = (await (await send('/place-submissions', 'POST', body)).json()) as PlaceSubmissionResult
    expect(result).toEqual({ placeId: 9300, linkedToExisting: true })
    // 되살아나 다시 보이고, 내 리뷰가 붙는다.
    expect(((await (await fetch(`${BASE}/9300`)).json()) as Place).name).toBe('은퇴한 공원 카페')
    expect(((await (await fetch(`${BASE}/9300/reviews`)).json()) as ReviewPage).totalElements).toBe(1)
    // 되살린 공공데이터 장소는 회원 제보 장소가 아니므로 신고 대상이 아니다(404).
    await expectProblem(await send('/reports', 'POST', { targetType: 'PLACE', targetId: 9300, reason: 'NOT_EXIST' }), 404)

    // 보이는 일치 장소와 은퇴 일치 장소가 함께 있으면 보이는 쪽에 연결하고 은퇴 장소는 그대로 둔다.
    seedMockSubmittedPlace({ ...CAFE, id: 9301, name: '은퇴 옆 카페', lat: 37.61, lng: 127.01 }, OTHER_MEMBER_ID)
    seedMockRetiredPlace({ ...CAFE, id: 9302, name: '은퇴 옆 카페', lat: 37.61, lng: 127.01 })
    const visible = (await (await send('/place-submissions', 'POST', { ...SUBMISSION, name: '은퇴 옆 카페', lat: 37.61, lng: 127.01 })).json()) as PlaceSubmissionResult
    expect(visible).toEqual({ placeId: 9301, linkedToExisting: true })
    expect((await fetch(`${BASE}/9302`)).status).toBe(404)
  })

  it('같은 이름이어도 100m 밖이면 새 장소다', async () => {
    seedPlaces()
    const result = (await (await send('/place-submissions', 'POST', { ...SUBMISSION, name: CAFE.name, lat: CAFE.lat + 0.01, lng: CAFE.lng })).json()) as PlaceSubmissionResult
    expect(result.linkedToExisting).toBe(false)
  })

  it('401: Bearer가 없으면', async () => {
    await expectProblem(await send('/place-submissions', 'POST', SUBMISSION, {}), 401)
  })

  it.each([
    ['이름이 비면', { name: '   ' }],
    ['이름이 101자면', { name: '가'.repeat(101) }],
    ['카테고리가 enum이 아니면', { category: 'BAR' }],
    ['위도 범위 밖', { lat: 91 }],
    ['경도 범위 밖', { lng: -181 }],
    ['리뷰 규칙 위반(강아지인데 크기 없음)', { review: { ...REVIEW, sizes: [] } }],
    ['리뷰 없음', { review: undefined }],
  ])('400이고 장소를 만들지 않는다: %s', async (_name, patch) => {
    await expectProblem(await send('/place-submissions', 'POST', { ...SUBMISSION, ...patch }), 400)
    const near = (await (await send('/place-submissions/nearby?lat=37.6&lng=127', 'GET')).json()) as SubmissionCandidate[]
    expect(near).toEqual([])
  })

  it('이름 100자는 허용한다', async () => {
    expect((await send('/place-submissions', 'POST', { ...SUBMISSION, name: '가'.repeat(100) })).status).toBe(201)
  })
})

describe('목업 핸들러 POST /api/reports', () => {
  it('201은 본문이 없다', async () => {
    seedPlaces()
    const res = await reportPlace(PARK.id)
    expect(res.status).toBe(201)
    expect(await res.text()).toBe('')
  })

  it('메모는 200자까지(정리 후) 허용하고 201자는 400', async () => {
    seedPlaces()
    expect((await reportPlace(PARK.id, 'OTHER', '가'.repeat(200))).status).toBe(201)
    await expectProblem(await reportPlace(FAR.id, 'OTHER', '가'.repeat(201)), 400)
    expect((await reportPlace(FAR.id, 'OTHER', `  ${'가'.repeat(100)}   ${'나'.repeat(98)}  `)).status).toBe(201)
  })

  it('400: 대상과 맞지 않는 사유, 잘못된 대상 형식', async () => {
    seedPlaces()
    await expectProblem(await reportPlace(PARK.id, 'ABUSIVE'), 400)
    await expectProblem(await reportReview(1, 'NOT_EXIST'), 400)
    await expectProblem(await send('/reports', 'POST', { targetType: 'USER', targetId: 1, reason: 'OTHER' }), 400)
    await expectProblem(await send('/reports', 'POST', { targetType: 'PLACE', targetId: 0, reason: 'OTHER' }), 400)
    await expectProblem(await send('/reports', 'POST', { targetType: 'PLACE', reason: 'OTHER' }), 400)
  })

  it('401: Bearer가 없으면', async () => {
    seedPlaces()
    await expectProblem(await send('/reports', 'POST', { targetType: 'PLACE', targetId: PARK.id, reason: 'OTHER' }, {}), 401)
  })

  it('404: 공공데이터 장소, 없는 장소, 없는 리뷰', async () => {
    seedPlaces()
    await expectProblem(await reportPlace(1), 404)
    await expectProblem(await reportPlace(424242), 404)
    await expectProblem(await reportReview(424242), 404)
  })

  it('403: 내가 제보한 장소, 내가 쓴 리뷰', async () => {
    seedPlaces()
    seedMockReviews([{ ...otherReview(50, PARK.id), memberId: MOCK_MEMBER.id }])
    await expectProblem(await reportPlace(CAFE.id), 403)
    await expectProblem(await reportReview(50), 403)
  })

  it('403과 409가 겹치면(내가 제보한 장소·내가 쓴 리뷰에 내 신고 기록이 이미 있어도) 403이다', async () => {
    seedPlaces()
    seedMockReviews([{ ...otherReview(90, PARK.id), memberId: MOCK_MEMBER.id }])
    seedMockReporterIds({ type: 'PLACE', id: CAFE.id }, [MOCK_MEMBER.id])
    seedMockReporterIds({ type: 'REVIEW', id: 90 }, [MOCK_MEMBER.id])
    await expectProblem(await reportPlace(CAFE.id), 403)
    await expectProblem(await reportReview(90), 403)
    // 남의 대상에 내 기록이 있으면 409다(403이 아니라 기록 때문임을 확인).
    seedMockReporterIds({ type: 'PLACE', id: PARK.id }, [MOCK_MEMBER.id])
    await expectProblem(await reportPlace(PARK.id), 409)
  })

  it('409: 같은 대상을 다시 신고하면', async () => {
    seedPlaces()
    expect((await reportPlace(PARK.id)).status).toBe(201)
    await expectProblem(await reportPlace(PARK.id, 'DUPLICATE'), 409)
  })

  it('다른 대상은 각각 한 번씩 신고할 수 있다', async () => {
    seedPlaces()
    seedMockReviews([otherReview(60, PARK.id)])
    expect((await reportPlace(PARK.id)).status).toBe(201)
    expect((await reportPlace(FAR.id)).status).toBe(201)
    expect((await reportReview(60)).status).toBe(201)
  })
})

describe('목업 신고 누적 숨김', () => {
  it('장소: 다른 회원 9명 뒤 신고 1번이면 숨겨진다(상세 404, 목록·근처·리뷰 목록·요약에서 빠진다)', async () => {
    seedPlaces()
    seedMockReviews([otherReview(70, PARK.id)])
    seedMockReporters({ type: 'PLACE', id: PARK.id }, 9)
    expect(((await (await fetch(`${BASE}/${PARK.id}`)).json()) as Place).id).toBe(PARK.id)

    expect((await reportPlace(PARK.id)).status).toBe(201)

    await expectProblem(await fetch(`${BASE}/${PARK.id}`), 404)
    const list = await getPlaces(`lat=${SUBMISSION_CENTER.lat}&lng=${SUBMISSION_CENTER.lng}&radius=1000`)
    expect(list.filter((p) => p.userSubmitted).map((p) => p.id)).toEqual([9001, 9003])
    const near = (await (await send(NEARBY.replace(API, ''), 'GET')).json()) as SubmissionCandidate[]
    expect(near.map((c) => c.id)).toEqual([9001])
    await expectProblem(await fetch(`${BASE}/${PARK.id}/reviews`), 404)
    await expectProblem(await fetch(`${BASE}/${PARK.id}/review-summary`), 404)
    await expectProblem(await reportPlace(PARK.id, 'DUPLICATE'), 404)
  })

  it('장소: 8명 뒤 신고하면 9명이라 숨겨지지 않는다', async () => {
    seedPlaces()
    seedMockReporters({ type: 'PLACE', id: PARK.id }, 8)
    expect((await reportPlace(PARK.id)).status).toBe(201)
    expect((await fetch(`${BASE}/${PARK.id}`)).status).toBe(200)
  })

  it('리뷰: 숨겨진 리뷰는 리뷰 목록·요약에서 빠지고, 내 리뷰 목록에는 hidden으로 남는다', async () => {
    seedPlaces()
    seedMockReviews([otherReview(80, PARK.id), { ...otherReview(81, PARK.id), memberId: 1002 }])
    seedMockReporters({ type: 'REVIEW', id: 80 }, 9)
    expect((await reportReview(80)).status).toBe(201)

    const page = (await (await fetch(`${BASE}/${PARK.id}/reviews`)).json()) as ReviewPage
    expect(page.items.map((r) => r.id)).toEqual([81])
    expect(((await (await fetch(`${BASE}/${PARK.id}/review-summary`)).json()) as ReviewSummary).reviewCount).toBe(1)
    await expectProblem(await reportReview(80), 404)
  })

  it('새 제보 장소에는 내 리뷰가 하나 있고, 신고가 쌓여도 다른 장소에는 영향이 없다', async () => {
    seedPlaces()
    seedMockReporters({ type: 'PLACE', id: PARK.id }, 9)
    await reportPlace(PARK.id)
    expect((await fetch(`${BASE}/${CAFE.id}`)).status).toBe(200)
    expect((await fetch(`${BASE}/${FAR.id}`)).status).toBe(200)
  })

  it('resetMockCommunity가 숨김과 신고 기록을 비운다', async () => {
    seedPlaces()
    seedMockReporters({ type: 'PLACE', id: PARK.id }, 9)
    await reportPlace(PARK.id)
    resetMockCommunity()
    seedPlaces()
    expect((await fetch(`${BASE}/${PARK.id}`)).status).toBe(200)
    expect((await reportPlace(PARK.id)).status).toBe(201)
  })
})

describe('목업 오류 응답 유도', () => {
  it.each([400, 401, 403, 404, 409] as const)('failMock이 다음 요청 한 번을 %i ProblemDetail로 바꾼다', async (status) => {
    seedPlaces()
    failMock('POST /api/reports', status)
    await expectProblem(await reportPlace(PARK.id), status)
    expect((await reportPlace(PARK.id)).status).toBe(201)
  })

  it('failMock "network"는 연결 실패다. times로 횟수를 준다', async () => {
    failMock('GET /api/place-submissions/nearby', 'network', 2)
    await expect(send(NEARBY.replace(API, ''), 'GET')).rejects.toThrow()
    await expect(send(NEARBY.replace(API, ''), 'GET')).rejects.toThrow()
    expect((await send(NEARBY.replace(API, ''), 'GET')).status).toBe(200)
  })

  it('failMock은 지정한 메서드·경로에만 적용한다', async () => {
    failMock('POST /api/place-submissions', 409)
    expect((await send(NEARBY.replace(API, ''), 'GET')).status).toBe(200)
    await expectProblem(await send('/place-submissions', 'POST', SUBMISSION), 409)
  })

  it('failMock은 "METHOD /path" 형식이 아니면 던진다', () => {
    expect(() => failMock('/api/reports', 409)).toThrow()
  })

  it('expireSession 뒤에는 이전 토큰의 요청이 401이고 리프레시도 실패한다', async () => {
    const login = await fetch(`${API}/auth/kakao/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'c', redirectUri: 'http://localhost/cb' }) })
    const { accessToken } = (await login.json()) as { accessToken: string }
    const headers = { Authorization: `Bearer ${accessToken}` }
    expect((await send(NEARBY.replace(API, ''), 'GET', undefined, headers)).status).toBe(200)

    expireMockSession()
    await expectProblem(await send(NEARBY.replace(API, ''), 'GET', undefined, headers), 401)
    await expectProblem(await send('/place-submissions', 'POST', SUBMISSION, headers), 401)
    await expectProblem(await send('/auth/refresh', 'POST', undefined, {}), 401)
  })

  it('expireSession 뒤 새로 로그인하면 풀린다', async () => {
    const loginBody = JSON.stringify({ code: 'c', redirectUri: 'http://localhost/cb' })
    await fetch(`${API}/auth/kakao/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: loginBody })
    expireMockSession()
    const again = await fetch(`${API}/auth/kakao/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: loginBody })
    const { accessToken } = (await again.json()) as { accessToken: string }
    expect((await send(NEARBY.replace(API, ''), 'GET', undefined, { Authorization: `Bearer ${accessToken}` })).status).toBe(200)
  })

  it('테스트 도우미 failOnce가 한 번만 오류로 바꾼다(기존 핸들러에도 쓸 수 있다)', async () => {
    failOnce('post', '/api/reports', 409)
    await expectProblem(await reportPlace(1), 409)
    await expectProblem(await reportPlace(1), 404)

    failOnce('get', '/api/place-submissions/nearby', 'network')
    await expect(send(NEARBY.replace(API, ''), 'GET')).rejects.toThrow()
    expect((await send(NEARBY.replace(API, ''), 'GET')).status).toBe(200)
  })
})

describe('목업 예시 데이터와 픽스처', () => {
  it('seedMockDemo는 이름에 "목업"이 들어간 제보 장소와 리뷰를 넣는다', async () => {
    seedMockDemo({ lat: 37.5, lng: 127 })
    const places = await getPlaces('lat=37.5&lng=127')
    expect(places).toHaveLength(2)
    expect(places.every((p) => p.name.includes('목업') && p.userSubmitted)).toBe(true)
    expect(((await (await fetch(`${BASE}/${places[0].id}/reviews`)).json()) as ReviewPage).totalElements).toBe(1)
  })

  it('TEST_PLACES에는 제보 장소가 없고, 시드 전에는 제보 장소가 응답에 없다(기존 반경 개수 단언 보호)', async () => {
    expect(TEST_PLACES.some((p) => p.userSubmitted)).toBe(false)
    expect(TEST_SUBMITTED_PLACES.every((p) => p.userSubmitted && p.petPolicies.every((x) => x.source === 'USER'))).toBe(true)
    expect(await getPlaces('lat=37.5665&lng=126.978')).toHaveLength(9)
  })
})

describe('목업 도구 seedReviews(QA 요청 M3)', () => {
  const CENTER = { lat: 37.5, lng: 127 }
  const reviewPage = async (placeId: number, page: number) =>
    (await (await fetch(`${BASE}/${placeId}/reviews?page=${page}&size=10`)).json()) as ReviewPage

  /** seedDemo의 첫 장소(목업 제보 카페) id. 새 문서에서 seedDemo를 처음 부르면 늘 같다. */
  async function firstDemoPlace() {
    seedMockDemo(CENTER)
    const places = await getPlaces('lat=37.5&lng=127')
    return Math.min(...places.map((p) => p.id))
  }

  it('① seedDemo + seedReviews(첫 장소, 11) 뒤 page=0은 10개, page=1은 2개이고 page=0 첫 항목은 마지막에 넣은 리뷰다', async () => {
    const placeId = await firstDemoPlace()
    const ids = seedMockReviewsForPlace(placeId, 11)
    // 새 문서의 첫 순서(seedDemo → seedReviews)에서 나오는 값. QA가 결과에 기록한다.
    expect(placeId).toBe(900_001)
    expect(ids).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
    const first = await reviewPage(placeId, 0)
    const second = await reviewPage(placeId, 1)
    expect(first.totalElements).toBe(12)
    expect(first.items).toHaveLength(10)
    expect(second.items).toHaveLength(2)
    expect(first.items[0].id).toBe(ids.at(-1))
    // 최신순(넣은 순서의 역순)이고, seedDemo의 리뷰 1개가 맨 뒤다. 작성 시각도 최신일수록 크다.
    const all = [...first.items, ...second.items]
    expect(all.slice(0, 11).map((r) => r.id)).toEqual([...ids].reverse())
    expect(all.every((r, i) => i === 0 || Date.parse(r.createdAt) < Date.parse(all[i - 1].createdAt))).toBe(true)
    // 닉네임·후기에 "목업"이 들어가고 서로 구별된다. 작성자는 목업 회원(1)이 아니다.
    const seeded = all.filter((r) => ids.includes(r.id))
    expect(seeded.every((r) => r.nickname.includes('목업') && r.comment?.includes('목업'))).toBe(true)
    expect(new Set(seeded.map((r) => r.nickname)).size).toBe(11)
    expect(new Set(seeded.map((r) => r.comment)).size).toBe(11)
    // 장소가 없으면 조용히 넘기지 않고 Error를 던진다.
    expect(() => seedMockReviewsForPlace(123456, 1)).toThrow(Error)
  })

  it('② 같은 장소에 seedReviews(…, 1)을 더 부르면 기존 id는 그대로이고 새 id가 맨 앞에 와서 한 칸씩 밀린다', async () => {
    const placeId = await firstDemoPlace()
    const ids = seedMockReviewsForPlace(placeId, 11)
    const before = [...(await reviewPage(placeId, 0)).items, ...(await reviewPage(placeId, 1)).items].map((r) => r.id)
    const [added] = seedMockReviewsForPlace(placeId, 1)
    expect(ids).not.toContain(added)
    const after = [...(await reviewPage(placeId, 0)).items, ...(await reviewPage(placeId, 1)).items].map((r) => r.id)
    expect(after).toEqual([added, ...before])
    // 10번째였던 리뷰는 2쪽 첫 자리로 밀린다.
    expect((await reviewPage(placeId, 1)).items[0].id).toBe(before[9])
  })

  it('③ 목업을 비운 뒤 같은 순서로 다시 부르면 장소 id와 리뷰 id가 같다', async () => {
    const placeId = await firstDemoPlace()
    const ids = seedMockReviewsForPlace(placeId, 11)
    resetMockCommunity()
    resetMockReviews()
    const again = await firstDemoPlace()
    expect(again).toBe(placeId)
    expect(seedMockReviewsForPlace(again, 11)).toEqual(ids)
  })

  it('④ 넣은 리뷰를 신고하면(REVIEW) 201이다. 리뷰마다 작성 회원이 달라 한 회원의 중복(409)도 없다', async () => {
    const placeId = await firstDemoPlace()
    const ids = seedMockReviewsForPlace(placeId, 3)
    for (const id of ids) expect((await reportReview(id)).status).toBe(201)
  })
})

describe('목업 도구 seedPlaces', () => {
  const CENTER = { lat: 37.5, lng: 127 }
  const all = () => getPlaces(`lat=${CENTER.lat}&lng=${CENTER.lng}&radius=50000`)
  const seeded = async (ids: number[]) => (await all()).filter((p) => ids.includes(p.id))

  it('seedPlaces로 직접 정한 900001 id가 있어도 seedDemo()는 그 id를 건너뛴다(Codex ②)', async () => {
    seedMockPlaces([{ id: 900_001, lat: CENTER.lat, lng: CENTER.lng, name: '목업 직접 id' }])
    seedMockDemo(CENTER)
    const places = await all()
    const ids = places.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(places.filter((p) => p.id === 900_001).map((p) => p.name)).toEqual(['목업 직접 id'])
    expect(places.filter((p) => p.name.startsWith('목업 제보')).map((p) => p.id)).toEqual([900_002, 900_003])
  })

  it('자동 id는 이미 쓰는 id를 건너뛴다', async () => {
    seedMockPlaces([{ id: 800_001, lat: CENTER.lat, lng: CENTER.lng }])
    const ids = seedMockPlaces([{ lat: CENTER.lat, lng: CENTER.lng }, { lat: CENTER.lat, lng: CENTER.lng }])
    expect(ids).toEqual([800_002, 800_003])
  })

  it('이미 쓰는 id를 명시하면 오류를 던지고 아무것도 넣지 않는다', async () => {
    seedMockDemo(CENTER)
    expect(() => seedMockPlaces([{ lat: CENTER.lat, lng: CENTER.lng, name: '목업 새 장소' }, { id: 900_001, lat: CENTER.lat, lng: CENTER.lng }])).toThrow(/900001|900,001/)
    expect(() => seedMockPlaces([{ id: 700_000, lat: CENTER.lat, lng: CENTER.lng }, { id: 700_000, lat: CENTER.lat, lng: CENTER.lng }])).toThrow()
    expect((await all()).some((p) => p.name === '목업 새 장소' || p.id === 700_000)).toBe(false)
  })

  it('allowedPets는 petPolicies의 allowedPets 합집합이다(Codex ③). 기본은 강아지 정책 하나', async () => {
    const [dog, cat, both] = seedMockPlaces([
      { lat: CENTER.lat, lng: CENTER.lng },
      { lat: CENTER.lat, lng: CENTER.lng, allowedPets: ['CAT'] },
      { lat: CENTER.lat, lng: CENTER.lng, allowedPets: ['DOG', 'CAT'] },
    ])
    for (const place of await seeded([dog, cat, both])) {
      expect(place.petPolicies).toHaveLength(1)
      expect(new Set(place.allowedPets)).toEqual(new Set(place.petPolicies.flatMap((policy) => policy.allowedPets)))
    }
    const byId = Object.fromEntries((await seeded([dog, cat, both])).map((p) => [p.id, p.allowedPets]))
    expect(byId[dog]).toEqual(['DOG'])
    expect(byId[cat]).toEqual(['CAT'])
    expect(byId[both].sort()).toEqual(['CAT', 'DOG'])
  })

  it('petPolicies를 직접 주면 그 합집합이 allowedPets가 된다', async () => {
    const policy = (allowedPets: Place['allowedPets']) => ({
      source: 'KTO' as const, sourceName: '목업', scope: 'UNKNOWN' as const, allowedPets, verifiedOn: '2026-01-01', decidesSize: false, decidesExtraFee: false,
    })
    const [id] = seedMockPlaces([{ lat: CENTER.lat, lng: CENTER.lng, allowedPets: ['DOG'], petPolicies: [policy(['CAT']), policy(['CAT'])] }])
    const [place] = await seeded([id])
    expect(place.allowedPets).toEqual(['CAT'])
  })

  it('고양이로 조회하면 고양이 가능 장소만 나온다(petType 필터와 정책이 맞는다)', async () => {
    const [dog, cat] = seedMockPlaces([{ lat: CENTER.lat, lng: CENTER.lng }, { lat: CENTER.lat, lng: CENTER.lng, allowedPets: ['CAT'] }])
    const ids = (await getPlaces(`lat=${CENTER.lat}&lng=${CENTER.lng}&radius=50000&petType=CAT`)).map((p) => p.id)
    expect(ids).toContain(cat)
    expect(ids).not.toContain(dog)
  })
})
