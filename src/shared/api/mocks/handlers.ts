import { delay, http, HttpResponse } from 'msw'
import { DEFAULT_RADIUS_M, distanceMeters } from '../../lib/geo'
import { PetType, type LocationCandidate, type LoginResponse, type MemberSummary, type Place, type ProblemDetail } from '../generated/pawmap'

const INT32_MAX = 2_147_483_647
const INT64_MIN = -(2n ** 63n)
const INT64_MAX = 2n ** 63n - 1n

const PROBLEM_TITLES = {
  400: 'Bad Request',
  401: 'Unauthorized',
  404: 'Not Found',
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
