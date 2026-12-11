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
  type Place,
  type ProblemDetail,
  type Review,
  type ReviewPage,
  type ReviewRequest,
  type ReviewSummary,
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
function problem(request: Request, status: keyof typeof PROBLEM_TITLES, detail: string) {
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

      const result = places.filter((p) => distanceMeters({ lat, lng }, p) <= radius)
        .filter((p) => petType === null || p.allowedPets.includes(petType))
        // 백엔드와 같은 순서: 가까운 순, 거리가 같으면 id순
        .sort((a, b) => distanceMeters({ lat, lng }, a) - distanceMeters({ lat, lng }, b) || a.id - b.id)

      await delay(150)
      return HttpResponse.json<Place[]>(result)
    }),

    http.get('*/api/places/:id', async ({ request, params }) => {
      const id = String(params.id)
      if (!isInt64(id)) return problem(request, 400, 'id는 int64 범위의 정수여야 합니다.')

      const place = places.find((p) => BigInt(p.id) === BigInt(id))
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
  const placeExists = (id: string) => isInt64(id) && places.some((p) => BigInt(p.id) === BigInt(id))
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
