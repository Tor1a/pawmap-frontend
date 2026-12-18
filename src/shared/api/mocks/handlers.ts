import { delay, http, HttpResponse } from 'msw'
import { DEFAULT_RADIUS_M, distanceMeters } from '../../lib/geo'
import {
  PetSize,
  PetType,
  VisitedArea,
  type LocationCandidate,
  type LoginResponse,
  type MemberSummary,
  type MyReviews,
  type PetPolicy,
  type Place,
  type PlaceSubmissionResult,
  type ProblemDetail,
  PlaceSubmissionRequestCategory,
  ReportRequestReason,
  type Review,
  type ReviewPage,
  type ReviewRequest,
  type ReviewSummary,
  type SubmissionCandidate,
} from '../generated/pawmap'

const INT32_MAX = 2_147_483_647
const INT64_MIN = -(2n ** 63n)
const INT64_MAX = 2n ** 63n - 1n

const PROBLEM_TITLES = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
} as const
const LOCATION_QUERY_MAX_LENGTH = 50
const LOCATION_RESULT_MAX = 10

/** 명세의 오류 응답 (RFC 9457 Problem Details). */
export function problem(request: Request, status: keyof typeof PROBLEM_TITLES, detail: string) {
  const body: ProblemDetail = {
    type: 'about:blank',
    title: PROBLEM_TITLES[status],
    status,
    detail,
    instance: new URL(request.url).pathname,
  }
  return HttpResponse.json(body, { status, headers: { 'Content-Type': 'application/problem+json' } })
}

/** min~max 범위의 숫자면 그 값을, 없거나 잘못된 값이면 null을 돌려준다. */
function parseNumber(value: string | null, min: number, max: number): number | null {
  if (value === null || value.trim() === '') return null
  const parsed = Number(value)
  return parsed >= min && parsed <= max ? parsed : null
}

/** 백엔드(Integer.parseInt)처럼 정수 형식만 받는다. 1.0, 1e3, 0x10은 허용하지 않는다. */
function parseRadius(value: string | null): number | null {
  if (value === null) return DEFAULT_RADIUS_M
  return /^[+-]?\d+$/.test(value) ? parseNumber(value, 1, INT32_MAX) : null
}

function isInt64(value: string): boolean {
  if (!/^-?\d+$/.test(value)) return false
  const parsed = BigInt(value)
  return parsed >= INT64_MIN && parsed <= INT64_MAX
}

function isPetType(value: string): value is PetType {
  return Object.values<string>(PetType).includes(value)
}

/**
 * openapi.yaml의 /api/places, /api/places/{id} 동작을 흉내 내는 목업 핸들러.
 * 장소 데이터는 넘겨받은 배열을 그대로 참조한다. 앱에는 가짜 장소 데이터를 두지 않으므로
 * 개발 모드는 빈 배열을, 테스트는 src/test/fixtures의 테스트 전용 데이터를 넘긴다.
 * 지명 후보(/api/locations/search)도 같은 방식으로 넘겨받는다.
 */
export function createHandlers(places: Place[], locations: LocationCandidate[] = []) {
  return [
    http.get('*/api/places', async ({ request }) => {
      const query = new URL(request.url).searchParams
      const lat = parseNumber(query.get('lat'), -90, 90)
      const lng = parseNumber(query.get('lng'), -180, 180)
      const radius = parseRadius(query.get('radius'))
      const petType = query.get('petType')

      if (lat === null) return problem(request, 400, 'lat은 -90 이상 90 이하의 숫자여야 합니다.')
      if (lng === null) return problem(request, 400, 'lng는 -180 이상 180 이하의 숫자여야 합니다.')
      if (radius === null) {
        return problem(request, 400, `radius는 1 이상 ${INT32_MAX} 이하의 정수여야 합니다.`)
      }
      if (petType !== null && !isPetType(petType)) {
        return problem(request, 400, 'petType은 DOG 또는 CAT이어야 합니다.')
      }

      const result = allPlaces(places).filter((p) => distanceMeters({ lat, lng }, p) <= radius)
        .filter((p) => petType === null || p.allowedPets.includes(petType))
        // 백엔드와 같은 순서: 가까운 순, 거리가 같으면 id순
        .sort((a, b) => distanceMeters({ lat, lng }, a) - distanceMeters({ lat, lng }, b) || a.id - b.id)

      await delay(150)
      return HttpResponse.json<Place[]>(result)
    }),

    http.get('*/api/places/:id', async ({ request, params }) => {
      const id = String(params.id)
      if (!isInt64(id)) return problem(request, 400, 'id는 int64 범위의 정수여야 합니다.')

      const place = allPlaces(places).find((p) => BigInt(p.id) === BigInt(id))
      await delay(100)
      if (!place) return problem(request, 404, '장소를 찾을 수 없습니다.')
      return HttpResponse.json<Place>(place)
    }),

    http.get('*/api/locations/search', async ({ request }) => {
      const q = (new URL(request.url).searchParams.get('q') ?? '').trim()
      if (q === '' || q.length > LOCATION_QUERY_MAX_LENGTH) {
        return problem(request, 400, `q는 1자 이상 ${LOCATION_QUERY_MAX_LENGTH}자 이하여야 합니다.`)
      }

      const result = locations
        .filter((c) => c.name.includes(q) || (c.address?.includes(q) ?? false))
        .slice(0, LOCATION_RESULT_MAX)
      await delay(100)
      return HttpResponse.json<LocationCandidate[]>(result)
    }),
  ]
}

/** 목업 회원. 실제 회원처럼 보이지 않도록 이름에 목업임을 드러낸다. */
export const MOCK_MEMBER: MemberSummary = { id: 1, nickname: '목업 회원', role: 'USER' }

/** 목업 리프레시 쿠키 대신 쓰는 메모리 상태. 테스트는 resetMockAuth()로 매번 초기화한다. */
const mockAuth = { signedIn: false, issued: 0 }

export function resetMockAuth() {
  mockAuth.signedIn = false
  mockAuth.issued = 0
}

function loginResponse(): LoginResponse {
  mockAuth.issued++
  return { accessToken: `mock-access-token-${mockAuth.issued}`, expiresIn: 900, member: MOCK_MEMBER }
}

/**
 * openapi.yaml의 /api/auth/*, /api/members/me 동작을 흉내 내는 목업 핸들러.
 * 인가 코드는 비어 있지만 않으면 받아 준다. 리프레시 쿠키는 HttpOnly라 흉내 내지 않고 메모리 상태로 대신한다.
 */
export function createAuthHandlers() {
  return [
    http.post('*/api/auth/:provider/login', async ({ request, params }) => {
      const provider = String(params.provider).toLowerCase()
      if (provider !== 'kakao' && provider !== 'naver') return problem(request, 400, '지원하지 않는 로그인 제공자입니다.')
      const body = (await request.json().catch(() => null)) as { code?: string; redirectUri?: string } | null
      if (!body?.code || !body.redirectUri) return problem(request, 400, 'code와 redirectUri는 필수입니다.')
      mockAuth.signedIn = true
      await delay(100)
      return HttpResponse.json(loginResponse())
    }),

    http.post('*/api/auth/refresh', async ({ request }) => {
      await delay(50)
      if (!mockAuth.signedIn) return problem(request, 401, '리프레시 토큰이 없거나 유효하지 않습니다.')
      return HttpResponse.json(loginResponse())
    }),

    http.post('*/api/auth/logout', () => {
      mockAuth.signedIn = false
      return new HttpResponse(null, { status: 204 })
    }),

    http.get('*/api/members/me', ({ request }) => {
      if (!mockAuth.signedIn || !request.headers.get('Authorization')?.startsWith('Bearer ')) {
        return problem(request, 401, '로그인이 필요합니다.')
      }
      return HttpResponse.json(MOCK_MEMBER)
    }),
  ]
}

/** 목업 리뷰. 작성자 회원 ID와 장소 ID를 함께 둔다. */
export type MockReview = Review & { placeId: number; memberId: number }

const REVIEW_COMMENT_MAX = 200
const mockReviews = { items: [] as MockReview[], nextId: 1 }

/** 테스트가 미리 넣어 둘 리뷰. 넣은 순서가 오래된 순이다. */
export function seedMockReviews(reviews: MockReview[]) {
  mockReviews.items.push(...reviews)
  mockReviews.nextId = Math.max(mockReviews.nextId, ...reviews.map((r) => r.id + 1))
}

export function resetMockReviews() {
  mockReviews.items = []
  mockReviews.nextId = 1
}

const PET_ORDER = Object.values(PetType)
const SIZE_ORDER = Object.values(PetSize)

/** 백엔드처럼 한줄평 앞뒤 공백을 지우고 연속 공백을 하나로 줄인다. 비면 undefined. */
function normalizeComment(comment: string | undefined): string | undefined {
  const normalized = comment?.trim().replace(/\s+/g, ' ')
  return normalized ? normalized : undefined
}

/** ReviewRequest 검사. 문제가 있으면 오류 문구를, 없으면 정리된 값을 돌려준다. */
function parseReviewRequest(body: unknown): { error: string } | { value: Omit<Review, 'id' | 'nickname' | 'createdAt' | 'updatedAt' | 'hidden'> } {
  const req = body as Partial<ReviewRequest> | null
  if (!req || !Array.isArray(req.pets) || !Array.isArray(req.sizes)) return { error: 'pets와 sizes는 필수입니다.' }
  const pets = [...new Set(req.pets)]
  const sizes = [...new Set(req.sizes)]
  if (pets.length === 0 || !pets.every(isPetType)) return { error: 'pets는 DOG, CAT 중 1개 이상이어야 합니다.' }
  if (!sizes.every((s) => SIZE_ORDER.includes(s))) return { error: 'sizes가 올바르지 않습니다.' }
  if (pets.includes('DOG') ? sizes.length === 0 : sizes.length > 0) {
    return { error: '강아지와 갔으면 크기를 1개 이상, 고양이만이면 크기를 비워야 합니다.' }
  }
  if (!req.visitedArea || !Object.values<string>(VisitedArea).includes(req.visitedArea)) return { error: 'visitedArea가 올바르지 않습니다.' }
  if (typeof req.revisit !== 'boolean') return { error: 'revisit은 필수입니다.' }
  const comment = normalizeComment(req.comment)
  if (comment && comment.length > REVIEW_COMMENT_MAX) return { error: `한줄평은 ${REVIEW_COMMENT_MAX}자 이하여야 합니다.` }
  return {
    value: {
      pets: PET_ORDER.filter((p) => pets.includes(p)),
      sizes: SIZE_ORDER.filter((s) => sizes.includes(s)),
      visitedArea: req.visitedArea,
      revisit: req.revisit,
      ...(comment ? { comment } : {}),
    },
  }
}

function toReview({ placeId: _placeId, memberId: _memberId, ...review }: MockReview): Review {
  return review
}

function summarize(reviews: MockReview[]): ReviewSummary {
  const count = (pred: (r: MockReview) => boolean) => reviews.filter(pred).length
  return {
    reviewCount: reviews.length,
    pets: { DOG: count((r) => r.pets.includes('DOG')), CAT: count((r) => r.pets.includes('CAT')) },
    sizes: {
      SMALL: count((r) => r.sizes.includes('SMALL')),
      MEDIUM: count((r) => r.sizes.includes('MEDIUM')),
      LARGE: count((r) => r.sizes.includes('LARGE')),
    },
    visitedAreas: {
      INDOOR: count((r) => r.visitedArea === 'INDOOR'),
      OUTDOOR_ONLY: count((r) => r.visitedArea === 'OUTDOOR_ONLY'),
      PARTIAL: count((r) => r.visitedArea === 'PARTIAL'),
    },
    revisitCount: count((r) => r.revisit),
  }
}

/** 목업은 Bearer 헤더만 보고 MOCK_MEMBER로 본다. */
function isAuthorized(request: Request): boolean {
  return request.headers.get('Authorization')?.startsWith('Bearer ') ?? false
}

/**
 * openapi.yaml의 리뷰 API(/api/places/{id}/reviews, review-summary, /api/reviews/{id}, /api/members/me/reviews)를
 * 흉내 내는 목업 핸들러. 리뷰는 메모리에 두고, 테스트는 resetMockReviews()로 매번 비운다.
 */
export function createReviewHandlers(places: Place[]) {
  const placeExists = (id: string) => isInt64(id) && allPlaces(places).some((p) => BigInt(p.id) === BigInt(id))
  const visible = (placeId: number) => mockReviews.items.filter((r) => r.placeId === placeId && !r.hidden)

  return [
    http.get('*/api/places/:id/reviews', async ({ request, params }) => {
      const id = String(params.id)
      if (!placeExists(id)) return problem(request, 404, '장소를 찾을 수 없습니다.')
      const query = new URL(request.url).searchParams
      const page = parseNumber(query.get('page') ?? '0', 0, INT32_MAX)
      const size = parseNumber(query.get('size') ?? '20', 1, 50)
      if (page === null || size === null) return problem(request, 400, 'page 또는 size가 올바르지 않습니다.')
      const all = visible(Number(id)).reverse()
      await delay(80)
      return HttpResponse.json<ReviewPage>({
        items: all.slice(page * size, page * size + size).map(toReview),
        page,
        size,
        totalElements: all.length,
      })
    }),

    http.get('*/api/places/:id/review-summary', async ({ request, params }) => {
      const id = String(params.id)
      if (!placeExists(id)) return problem(request, 404, '장소를 찾을 수 없습니다.')
      await delay(50)
      return HttpResponse.json<ReviewSummary>(summarize(visible(Number(id))))
    }),

    http.post('*/api/places/:id/reviews', async ({ request, params }) => {
      if (!isAuthorized(request)) return problem(request, 401, '로그인이 필요합니다.')
      const id = String(params.id)
      if (!placeExists(id)) return problem(request, 404, '장소를 찾을 수 없습니다.')
      const parsed = parseReviewRequest(await request.json().catch(() => null))
      if ('error' in parsed) return problem(request, 400, parsed.error)
      const placeId = Number(id)
      if (mockReviews.items.some((r) => r.placeId === placeId && r.memberId === MOCK_MEMBER.id)) {
        return problem(request, 409, '이미 이 장소에 리뷰를 썼습니다.')
      }
      const now = new Date().toISOString()
      const review: MockReview = {
        id: mockReviews.nextId++,
        nickname: MOCK_MEMBER.nickname,
        createdAt: now,
        updatedAt: now,
        hidden: false,
        placeId,
        memberId: MOCK_MEMBER.id,
        ...parsed.value,
      }
      mockReviews.items.push(review)
      await delay(80)
      return HttpResponse.json<Review>(toReview(review), { status: 201 })
    }),

    http.put('*/api/reviews/:id', async ({ request, params }) => {
      if (!isAuthorized(request)) return problem(request, 401, '로그인이 필요합니다.')
      const review = mockReviews.items.find((r) => String(r.id) === String(params.id))
      if (!review) return problem(request, 404, '리뷰를 찾을 수 없습니다.')
      if (review.memberId !== MOCK_MEMBER.id) return problem(request, 403, '내 리뷰만 고칠 수 있습니다.')
      const parsed = parseReviewRequest(await request.json().catch(() => null))
      if ('error' in parsed) return problem(request, 400, parsed.error)
      delete review.comment
      Object.assign(review, parsed.value, { updatedAt: new Date().toISOString() })
      await delay(80)
      return HttpResponse.json<Review>(toReview(review))
    }),

    http.delete('*/api/reviews/:id', async ({ request, params }) => {
      if (!isAuthorized(request)) return problem(request, 401, '로그인이 필요합니다.')
      const review = mockReviews.items.find((r) => String(r.id) === String(params.id))
      if (!review) return problem(request, 404, '리뷰를 찾을 수 없습니다.')
      if (review.memberId !== MOCK_MEMBER.id) return problem(request, 403, '내 리뷰만 지울 수 있습니다.')
      mockReviews.items = mockReviews.items.filter((r) => r !== review)
      await delay(50)
      return new HttpResponse(null, { status: 204 })
    }),

    http.get('*/api/members/me/reviews', async ({ request }) => {
      if (!isAuthorized(request)) return problem(request, 401, '로그인이 필요합니다.')
      const placeId = new URL(request.url).searchParams.get('placeId')
      if (placeId === null || !isInt64(placeId)) return problem(request, 400, 'placeId는 필수입니다.')
      const mine = mockReviews.items.filter((r) => r.placeId === Number(placeId) && r.memberId === MOCK_MEMBER.id)
      await delay(50)
      return HttpResponse.json<MyReviews>({ items: mine.map(toReview) })
    }),
  ]
}

// 제보·신고 (출처: 이전 worktree submission-report의 handlers.ts를 고쳐 다시 씀. docs 6절)

const SUBMISSION_RADIUS_M = 100
const SUBMISSION_CANDIDATE_MAX = 10
const PLACE_NAME_MAX = 100
const REPORT_MEMO_MAX = 200
/** 서로 다른 회원 몇 명이 신고하면 숨기는지. openapi 설명과 같은 값이다. 화면 문구·상수에는 쓰지 않는다. */
const MOCK_HIDE_THRESHOLD = 10
/** 다른 회원 ID를 만들 때 쓰는 시작값. 목업 회원(1)과 겹치지 않는다. */
const OTHER_MEMBER_ID_BASE = 1000

type ReportTarget = { type: 'PLACE' | 'REVIEW'; id: number }

/** 회원 제보로 생긴 장소, 숨김, 신고 기록. 테스트는 resetMockCommunity()로 매번 비운다. */
const mockCommunity = {
  places: [] as Place[],
  submittedBy: new Map<number, number>(),
  hiddenPlaceIds: new Set<number>(),
  reporters: new Map<string, Set<number>>(),
  /** 공공데이터에서 빠진(은퇴) 장소. 보이지 않고, 같은 이름·100m 안 제보가 오면 되살린다(openapi POST /api/place-submissions) */
  retiredPlaces: [] as Place[],
  nextPlaceId: 900_001,
}

export function resetMockCommunity() {
  mockCommunity.places = []
  mockCommunity.submittedBy.clear()
  mockCommunity.hiddenPlaceIds.clear()
  mockCommunity.reporters.clear()
  mockCommunity.retiredPlaces = []
  mockCommunity.nextPlaceId = 900_001
}

/** 테스트가 미리 넣어 둘 제보 장소. submittedBy가 MOCK_MEMBER.id면 내가 제보한 장소다. */
export function seedMockSubmittedPlace(place: Place, submittedBy: number) {
  mockCommunity.places.push({ ...place, userSubmitted: true })
  mockCommunity.submittedBy.set(place.id, submittedBy)
  mockCommunity.nextPlaceId = Math.max(mockCommunity.nextPlaceId, place.id + 1)
}

/**
 * 테스트가 미리 넣어 둘 은퇴 장소(공공데이터에서 빠짐). 보이지 않다가 일치하는 제보가 오면 같은 ID로 되살아난다.
 * 개발 목업(seedMockDemo)에는 넣지 않는다: 개발 목업은 빈 데이터로 시작한다.
 */
export function seedMockRetiredPlace(place: Place) {
  mockCommunity.retiredPlaces.push(place)
  mockCommunity.nextPlaceId = Math.max(mockCommunity.nextPlaceId, place.id + 1)
}

/** 대상을 이미 신고한 다른 회원 n명(ID 1001~)을 미리 넣는다. 9명을 넣고 한 번 신고하면 숨겨진다. */
export function seedMockReporters(target: ReportTarget, n: number) {
  const key = `${target.type}:${target.id}`
  const set = mockCommunity.reporters.get(key) ?? new Set<number>()
  for (let i = 1; set.size < n; i++) set.add(OTHER_MEMBER_ID_BASE + i)
  mockCommunity.reporters.set(key, set)
}

/** 대상을 이미 신고한 회원을 ID로 직접 넣는다. 목업 회원(MOCK_MEMBER.id)을 넣으면 이미 신고한 상태가 된다(403·409가 겹치는 경우 재현). */
export function seedMockReporterIds(target: ReportTarget, memberIds: number[]) {
  const key = `${target.type}:${target.id}`
  const set = mockCommunity.reporters.get(key) ?? new Set<number>()
  memberIds.forEach((id) => set.add(id))
  mockCommunity.reporters.set(key, set)
}

/** 넘겨받은 장소 + 개발 도구로 넣은 장소 + 회원 제보 장소 - 숨긴 장소. 제보 장소의 리뷰 요약은 보이는 목업 리뷰로 계산한다. */
function allPlaces(places: Place[]): Place[] {
  const submitted = mockCommunity.places
    .filter((p) => !mockCommunity.hiddenPlaceIds.has(p.id))
    .map((p) => ({ ...p, reviewSummary: summarize(mockReviews.items.filter((r) => r.placeId === p.id && !r.hidden)) }))
  return [...places, ...mockSeeded.places, ...submitted]
}

/** 개발 도구 seedPlaces로 넣은 장소(지도 핀 묶기 확인용). 공공데이터 장소처럼 목록·지도에 나온다. */
const mockSeeded = {
  places: [] as Place[],
  nextId: 800_001,
}

/** seedPlaces 입력. 좌표만 있으면 나머지는 목업 기본값으로 채운다. */
export type SeedPlaceInput = Pick<Place, 'lat' | 'lng'> & Partial<Place>

/**
 * 장소 목업을 넣고 넣은 id를 돌려준다. id를 주지 않으면 800001부터 붙이고, 이름을 주지 않으면 "목업 장소 {id}"다.
 * 개발 목업은 빈 데이터로 시작하는 원칙을 지키므로 개발 서버 콘솔(pawmapMock.seedPlaces)에서 부를 때만 쓴다.
 */
export function seedMockPlaces(inputs: SeedPlaceInput[]): number[] {
  // 명시한 id가 이미 쓰이고 있거나 이번 입력 안에서 겹치면 아무것도 넣지 않고 오류를 던진다.
  const explicit = new Set<number>()
  for (const { id } of inputs) {
    if (id === undefined) continue
    if (isPlaceIdUsed(id) || explicit.has(id)) throw new Error(`장소 id ${id}는 이미 쓰고 있습니다.`)
    explicit.add(id)
  }
  return inputs.map((input) => {
    let id = input.id
    if (id === undefined) {
      // 자동으로 붙일 때는 쓰고 있거나 이번 입력이 따로 정한 id를 건너뛴다.
      while (isPlaceIdUsed(mockSeeded.nextId) || explicit.has(mockSeeded.nextId)) mockSeeded.nextId++
      id = mockSeeded.nextId++
    }
    mockSeeded.nextId = Math.max(mockSeeded.nextId, id + 1)
    // OpenAPI: allowedPets는 petPolicies의 allowedPets 합집합. 정책을 주지 않으면 허용 동물(기본 DOG)을 담은 정책 하나를 둔다.
    const petPolicies = input.petPolicies ?? [{ ...SEED_POLICY, allowedPets: input.allowedPets ?? ['DOG'] }]
    const allowedPets = [...new Set(petPolicies.flatMap((policy) => policy.allowedPets))]
    mockSeeded.places.push({
      name: `목업 장소 ${id}`,
      category: 'CAFE',
      petDedicated: false,
      userSubmitted: false,
      sizeAllowance: 'UNKNOWN',
      extraFeeStatus: 'UNKNOWN',
      reviewSummary: summarize([]),
      ...input,
      id,
      petPolicies,
      allowedPets,
    })
    return id
  })
}

/** seedPlaces 기본 근거. 허용 동물만 장소마다 채운다. */
const SEED_POLICY: PetPolicy = {
  source: 'KTO',
  sourceName: '목업 출처',
  scope: 'UNKNOWN',
  allowedPets: ['DOG'],
  verifiedOn: '2026-01-01',
  decidesSize: false,
  decidesExtraFee: false,
}

/** 장소 id가 목업 어디에서든(개발 도구로 넣은 장소, 회원 제보, 은퇴 장소) 이미 쓰이는지 */
function isPlaceIdUsed(id: number): boolean {
  return (
    mockSeeded.places.some((p) => p.id === id) ||
    mockCommunity.places.some((p) => p.id === id) ||
    mockCommunity.retiredPlaces.some((p) => p.id === id)
  )
}

/** 회원 제보 장소에 붙일 새 id. 개발 도구로 넣은 장소와 겹치면 건너뛴다. */
function nextCommunityPlaceId(): number {
  while (isPlaceIdUsed(mockCommunity.nextPlaceId)) mockCommunity.nextPlaceId++
  return mockCommunity.nextPlaceId++
}

export function resetMockSeededPlaces() {
  mockSeeded.places = []
  mockSeeded.nextId = 800_001
}

/**
 * 백엔드 PlaceMatcher.namesOverlap과 같은 규칙으로 같은 이름인지 본다(PlaceMatcher.java 136-154).
 * NFKC로 정규화하고, 문자·숫자가 아닌 것과 'ㆍ'(U+318D, U+119E)를 지우고, 소문자로 바꾼다.
 * 짧은 쪽이 2자(코드포인트) 미만이면 같은 이름으로 보지 않고, 아니면 한쪽이 다른 쪽을 포함하면 같다.
 */
function sameName(a: string, b: string): boolean {
  const norm = (v: string) => v.normalize('NFKC').replace(/[^\p{L}\p{N}]|[\u119E\u318D]/gu, '').toLowerCase()
  const [x, y] = [norm(a), norm(b)]
  const [shorter, longer] = [...x].length <= [...y].length ? [x, y] : [y, x]
  if ([...shorter].length < 2) return false
  return longer.includes(shorter)
}

/** 제보 근거의 동반 범위. 백엔드 SubmittedVisitArea와 같다: 실내까지는 전 구역, 실외만·일부는 일부 구역. */
function submittedScope(visitedArea: Review['visitedArea']): PetPolicy['scope'] {
  return visitedArea === 'INDOOR' ? 'ALL_AREAS' : 'PARTIAL'
}

/** 신고가 쌓여 대상을 숨긴다. 장소는 목록·상세에서 빠지고(상세 404), 리뷰는 hidden이 되어 목록·요약에서 빠진다. */
function hideTarget(target: ReportTarget) {
  if (target.type === 'PLACE') {
    mockCommunity.hiddenPlaceIds.add(target.id)
    return
  }
  const review = mockReviews.items.find((r) => r.id === target.id)
  if (review) review.hidden = true
}

// ── 오류 응답 유도 ──
// 새 핸들러(근처·제보·신고)만 맨 앞에서 확인한다. 기존 핸들러에는 넣지 않는다.

/** 유도할 수 있는 오류. 'network'는 연결 실패(HttpResponse.error())다. */
export type MockFailure = 400 | 401 | 403 | 404 | 409 | 'network'

type PendingFailure = { method: string; path: string; failure: MockFailure; remaining: number }

const mockFailures: PendingFailure[] = []
/** expireSession() 때까지 발급된 토큰 번호. 이 번호 이하 토큰은 401이다. */
let expiredTokenUpTo: number | null = null

/** "POST /api/reports"처럼 메서드와 경로로 다음 요청 times번(기본 1번)을 failure로 바꾼다. */
export function failMock(spec: string, failure: MockFailure, times = 1) {
  const [method, path] = spec.trim().split(/\s+/)
  if (!method || !path) throw new Error(`"METHOD /path" 형식이어야 합니다: ${spec}`)
  mockFailures.push({ method: method.toUpperCase(), path, failure, remaining: times })
}

/** 다음 인증 요청을 401로 주고 리프레시도 실패시킨다. 새로 로그인하면 풀린다. */
export function expireMockSession() {
  mockAuth.signedIn = false
  expiredTokenUpTo = mockAuth.issued
}

export function resetMockFailures() {
  mockFailures.length = 0
  expiredTokenUpTo = null
}

function bearerTokenNumber(request: Request): number {
  const match = /^Bearer mock-access-token-(\d+)$/.exec(request.headers.get('Authorization') ?? '')
  return match ? Number(match[1]) : 0
}

/** 새 핸들러 공통 앞단: 유도한 오류, 만료한 세션, Bearer 없음 순으로 본다. 통과하면 null. */
function guard(request: Request): Response | null {
  const { pathname } = new URL(request.url)
  const index = mockFailures.findIndex((f) => f.method === request.method && f.path === pathname)
  if (index >= 0) {
    const pending = mockFailures[index]
    if (--pending.remaining <= 0) mockFailures.splice(index, 1)
    return pending.failure === 'network' ? HttpResponse.error() : problem(request, pending.failure, '목업이 유도한 오류입니다.')
  }
  if (expiredTokenUpTo !== null && bearerTokenNumber(request) <= expiredTokenUpTo) {
    return problem(request, 401, '세션이 만료되었습니다.')
  }
  if (!isAuthorized(request)) return problem(request, 401, '로그인이 필요합니다.')
  return null
}

/**
 * openapi.yaml의 /api/place-submissions/nearby, /api/place-submissions 동작을 흉내 내는 목업 핸들러.
 * 테스트는 TEST_PLACES를, 개발 모드는 빈 배열을 넘긴다.
 */
export function createSubmissionHandlers(places: Place[]) {
  return [
    http.get('*/api/place-submissions/nearby', async ({ request }) => {
      const blocked = guard(request)
      if (blocked) return blocked
      const query = new URL(request.url).searchParams
      const lat = parseNumber(query.get('lat'), -90, 90)
      const lng = parseNumber(query.get('lng'), -180, 180)
      if (lat === null) return problem(request, 400, 'lat은 -90 이상 90 이하의 숫자여야 합니다.')
      if (lng === null) return problem(request, 400, 'lng는 -180 이상 180 이하의 숫자여야 합니다.')
      const result = allPlaces(places)
        .map((p) => ({ p, d: distanceMeters({ lat, lng }, p) }))
        .filter(({ d }) => d <= SUBMISSION_RADIUS_M)
        .sort((a, b) => a.d - b.d || a.p.id - b.p.id)
        .slice(0, SUBMISSION_CANDIDATE_MAX)
        .map<SubmissionCandidate>(({ p, d }) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          lat: p.lat,
          lng: p.lng,
          distanceMeters: Math.round(d),
        }))
      await delay(80)
      return HttpResponse.json<SubmissionCandidate[]>(result)
    }),

    http.post('*/api/place-submissions', async ({ request }) => {
      const blocked = guard(request)
      if (blocked) return blocked
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const name = typeof body?.name === 'string' ? body.name.trim() : ''
      const category = body?.category
      const lat = typeof body?.lat === 'number' ? body.lat : NaN
      const lng = typeof body?.lng === 'number' ? body.lng : NaN
      if (name === '' || name.length > PLACE_NAME_MAX) return problem(request, 400, `name은 1~${PLACE_NAME_MAX}자여야 합니다.`)
      if (typeof category !== 'string' || !Object.values<string>(PlaceSubmissionRequestCategory).includes(category)) {
        return problem(request, 400, 'category가 올바르지 않습니다.')
      }
      if (!(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return problem(request, 400, 'lat, lng가 올바르지 않습니다.')
      const review = parseReviewRequest(body?.review)
      if ('error' in review) return problem(request, 400, review.error)

      // 같은 이름·100m 안 장소 중 가장 가까운 것. 보이는 장소를 먼저 찾고, 없으면 은퇴 장소를 되살린다.
      const closestMatch = (candidates: Place[]) =>
        candidates
          .filter((p) => sameName(p.name, name) && distanceMeters({ lat, lng }, p) <= SUBMISSION_RADIUS_M)
          .sort((a, b) => distanceMeters({ lat, lng }, a) - distanceMeters({ lat, lng }, b) || a.id - b.id)[0]
      const visible = closestMatch(allPlaces(places))
      const retired = visible ? undefined : closestMatch(mockCommunity.retiredPlaces)
      const existing = visible ?? retired
      let placeId: number
      if (retired) {
        // 되살린 장소는 같은 ID로 다시 보인다. 근거·제보자 표시는 시드한 값 그대로 둔다(백엔드의 근거 갱신은 흉내 내지 않음).
        mockCommunity.retiredPlaces = mockCommunity.retiredPlaces.filter((p) => p.id !== retired.id)
        mockCommunity.places.push(retired)
        placeId = retired.id
      } else if (existing) {
        placeId = existing.id
      } else {
        placeId = nextCommunityPlaceId()
        mockCommunity.places.push({
          id: placeId,
          name,
          // 제보 카테고리와 장소 카테고리는 명세상 같은 여섯 값이다(위에서 검사함).
          category: category as Place['category'],
          lat,
          lng,
          allowedPets: review.value.pets,
          petDedicated: false,
          // 제보에는 크기·요금 정보가 없다. 장소 값이 UNKNOWN이면 어느 근거도 값을 정하지 않는다(명세 PetPolicy.decidesSize).
          sizeAllowance: 'UNKNOWN',
          extraFeeStatus: 'UNKNOWN',
          petPolicies: [
            {
              source: 'USER',
              sourceName: '사용자 제보',
              scope: submittedScope(review.value.visitedArea),
              allowedPets: review.value.pets,
              verifiedOn: new Date().toISOString().slice(0, 10),
              decidesSize: false,
              decidesExtraFee: false,
            },
          ],
          reviewSummary: summarize([]),
          userSubmitted: true,
        })
        mockCommunity.submittedBy.set(placeId, MOCK_MEMBER.id)
      }
      if (!mockReviews.items.some((r) => r.placeId === placeId && r.memberId === MOCK_MEMBER.id)) {
        const now = new Date().toISOString()
        mockReviews.items.push({
          id: mockReviews.nextId++,
          nickname: MOCK_MEMBER.nickname,
          createdAt: now,
          updatedAt: now,
          hidden: false,
          placeId,
          memberId: MOCK_MEMBER.id,
          ...review.value,
        })
      }
      await delay(100)
      return HttpResponse.json<PlaceSubmissionResult>({ placeId, linkedToExisting: Boolean(existing) }, { status: 201 })
    }),
  ]
}

const PLACE_REASONS: string[] = [ReportRequestReason.NOT_EXIST, ReportRequestReason.PETS_NOT_ALLOWED, ReportRequestReason.DUPLICATE, ReportRequestReason.OTHER]
const REVIEW_REASONS: string[] = [ReportRequestReason.ABUSIVE, ReportRequestReason.ADVERTISEMENT, ReportRequestReason.UNRELATED, ReportRequestReason.OTHER]

/**
 * openapi.yaml의 /api/reports 동작을 흉내 내는 목업 핸들러. 201은 본문이 없다.
 * 확인 순서: 401, 400, 404, 403, 409. 신고한 서로 다른 회원이 MOCK_HIDE_THRESHOLD명에 이르면 대상을 숨긴다.
 * 목업 회원은 한 명이므로 숨김은 seedMockReporters()로 다른 회원의 신고를 미리 넣어 재현한다.
 */
export function createReportHandlers() {
  return [
    http.post('*/api/reports', async ({ request }) => {
      const blocked = guard(request)
      if (blocked) return blocked
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
      const targetType = body?.targetType
      const targetId = body?.targetId
      const reason = body?.reason
      if ((targetType !== 'PLACE' && targetType !== 'REVIEW') || typeof targetId !== 'number' || !Number.isInteger(targetId) || targetId < 1 || typeof reason !== 'string') {
        return problem(request, 400, 'targetType, targetId, reason이 올바르지 않습니다.')
      }
      if (!(targetType === 'PLACE' ? PLACE_REASONS : REVIEW_REASONS).includes(reason)) {
        return problem(request, 400, '대상과 맞지 않는 신고 사유입니다.')
      }
      const memo = typeof body?.memo === 'string' ? normalizeComment(body.memo) : undefined
      if (memo && memo.length > REPORT_MEMO_MAX) return problem(request, 400, `memo는 ${REPORT_MEMO_MAX}자 이하여야 합니다.`)

      if (targetType === 'PLACE') {
        // 회원 제보 장소만 신고할 수 있다. 공공데이터 장소, 숨긴 장소, 없는 장소는 404다.
        // 되살린 은퇴 장소(공공데이터)는 같은 목록에 있어도 userSubmitted가 아니므로 404다.
        const visible = mockCommunity.places.some((p) => p.id === targetId && p.userSubmitted && !mockCommunity.hiddenPlaceIds.has(p.id))
        if (!visible) return problem(request, 404, '신고할 수 없는 장소입니다.')
        if (mockCommunity.submittedBy.get(targetId) === MOCK_MEMBER.id) return problem(request, 403, '자기가 제보한 장소는 신고할 수 없습니다.')
      } else {
        const review = mockReviews.items.find((r) => r.id === targetId && !r.hidden)
        if (!review) return problem(request, 404, '신고할 수 없는 리뷰입니다.')
        if (review.memberId === MOCK_MEMBER.id) return problem(request, 403, '자기가 쓴 리뷰는 신고할 수 없습니다.')
      }
      const key = `${targetType}:${targetId}`
      const reporters = mockCommunity.reporters.get(key) ?? new Set<number>()
      if (reporters.has(MOCK_MEMBER.id)) return problem(request, 409, '이미 신고했습니다.')
      reporters.add(MOCK_MEMBER.id)
      mockCommunity.reporters.set(key, reporters)
      if (reporters.size >= MOCK_HIDE_THRESHOLD) hideTarget({ type: targetType, id: targetId })
      await delay(80)
      return new HttpResponse(null, { status: 201 })
    }),
  ]
}

/**
 * 개발 서버 콘솔용(QA 요청 M3): 목업 제보 장소 하나에 리뷰 n개를 넣고, 넣은 리뷰 id를 넣은 순서대로 돌려준다.
 * - 대상: 목업 커뮤니티 장소(seedMockDemo 등으로 넣은 제보 장소). 없으면 Error를 던진다(조용히 0개 넣지 않는다).
 * - 작성자: 리뷰마다 서로 다른 다른 회원(OTHER_MEMBER_ID_BASE + 100 + 리뷰 id). 목업 회원(1)이 아니라 신고하면 201이다.
 * - 순서: 이번에 넣는 리뷰는 그 장소의 기존 리뷰보다 모두 최신이고, 나중에 넣은 것이 더 최신이다(목록은 최신순이라 마지막 것이 맨 앞).
 * - id: mockReviews.nextId에서 차례로 붙인다. 새 문서에서 같은 순서로 부르면 같은 id가 나온다. 기존 리뷰 id는 바꾸지 않는다.
 * - 글자: 닉네임 "목업 회원 {id}", 한 줄 후기 "목업 리뷰 {id}번이에요." 둘 다 서로 구별된다.
 * 상태는 문서 메모리에만 둔다(sessionStorage 키 없음). reset()이 함께 비운다.
 */
export function seedMockReviewsForPlace(placeId: number, n: number): number[] {
  if (!mockCommunity.places.some((p) => p.id === placeId)) throw new Error(`목업 제보 장소 ${placeId}가 없습니다. 먼저 seedDemo()를 부르세요.`)
  if (!Number.isInteger(n) || n < 1) throw new Error('n은 1 이상의 정수여야 합니다.')
  const latest = mockReviews.items
    .filter((r) => r.placeId === placeId)
    .reduce((max, r) => Math.max(max, Date.parse(r.createdAt)), 0)
  const start = Math.max(Date.now(), latest + 1000)
  const ids: number[] = []
  for (let i = 0; i < n; i++) {
    const id = mockReviews.nextId++
    const at = new Date(start + i * 1000).toISOString()
    mockReviews.items.push({
      id,
      nickname: `목업 회원 ${id}`,
      createdAt: at,
      updatedAt: at,
      hidden: false,
      placeId,
      memberId: OTHER_MEMBER_ID_BASE + 100 + id,
      pets: ['DOG'],
      sizes: ['MEDIUM'],
      visitedArea: 'OUTDOOR_ONLY',
      revisit: true,
      comment: `목업 리뷰 ${id}번이에요.`,
    })
    ids.push(id)
  }
  return ids
}

/**
 * 개발 서버 콘솔용 예시 데이터. 이름에 "목업"이 들어간 제보 장소 2곳(남이 제보)과 그 리뷰를 center 근처에 넣는다.
 * 개발 목업은 빈 데이터로 시작하는 원칙을 지키므로 콘솔에서 부를 때만 쓴다.
 */
export function seedMockDemo(center: { lat: number; lng: number }) {
  const base = {
    category: 'CAFE' as Place['category'],
    allowedPets: ['DOG'] as Place['allowedPets'],
    petDedicated: false,
    userSubmitted: true,
    sizeAllowance: 'UNKNOWN' as const,
    extraFeeStatus: 'UNKNOWN' as const,
  }
  const policy = {
    source: 'USER' as const,
    sourceName: '사용자 제보',
    scope: 'UNKNOWN' as const,
    allowedPets: ['DOG'] as Place['allowedPets'],
    verifiedOn: new Date().toISOString().slice(0, 10),
    decidesSize: false,
    decidesExtraFee: false,
  }
  const names = ['목업 제보 카페', '목업 제보 공원']
  names.forEach((name, i) => {
    const id = nextCommunityPlaceId()
    const place: Place = {
      ...base,
      id,
      name,
      category: i === 0 ? 'CAFE' : 'PARK',
      lat: center.lat + 0.0004 * (i + 1),
      lng: center.lng,
      petPolicies: [policy],
      reviewSummary: summarize([]),
    }
    mockCommunity.places.push(place)
    mockCommunity.submittedBy.set(id, OTHER_MEMBER_ID_BASE + 1)
    const now = new Date().toISOString()
    mockReviews.items.push({
      id: mockReviews.nextId++,
      nickname: '목업 회원 B',
      createdAt: now,
      updatedAt: now,
      hidden: false,
      placeId: id,
      memberId: OTHER_MEMBER_ID_BASE + 2,
      pets: ['DOG'],
      sizes: ['SMALL'],
      visitedArea: 'INDOOR',
      revisit: true,
      comment: '목업 리뷰입니다.',
    })
  })
}
