import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStore } from './features/map/useMapStore'
import { postApiAuthProviderLogin, useSession, type MemberSummary, type Place } from './shared/api'
import { getApiPlaceSubmissionsNearby } from './shared/api/generated/pawmap'
import { expireMockSession, MOCK_MEMBER, problem, resetMockCommunity, seedMockReporterIds, seedMockReviews, seedMockSubmittedPlace, type MockReview } from './shared/api/mocks/handlers'
import { LOGIN_DRAFT_KEY, saveLoginDraft } from './shared/lib/loginDraft'
import { PLACE_DEFAULTS } from './test/fixtures/places'
import { lastDeparture, reopen, resetDepartures, returnFromLogin } from './test/loginRoundTrip'
import { failOnce } from './test/mockFailures'
import { spyScrollIntoView } from './test/scrollIntoView'
import { server } from './test/server'
import { setViewportMatches } from './test/media'

// I-rep: 로그인 왕복 뒤 신고 입력 복원(F-R-13, 설계안 5.1절). 콜백 경유 재마운트(설계안 5.2절)로만 확인한다.
// fe-senior 구역(담당 S 행)과 fe-associate 구역(담당 A 행, #4)을 describe로 나눈다. 앞쪽 도우미는 두 구역이 같이 쓴다.

vi.mock('./features/auth/loginUrl', async (importOriginal) =>
  (await import('./test/loginRoundTrip')).withRecordedNavigation(await importOriginal<typeof import('./features/auth/loginUrl')>()),
)

// 카카오맵 SDK 대역. 선택한 장소와 목록 밖 장소 좌표(selectedPosition)를 data 속성으로 드러내고, 마운트되면 지도 준비 완료로 둔다.
type MapProps = { places: { id: number }[]; selectedPlaceId: number | null; selectedPosition?: { lat: number; lng: number } }
vi.mock('./features/map/KakaoMap', async () => {
  const { useEffect } = await import('react')
  const { useMapStore: store } = await import('./features/map/useMapStore')
  return {
    KakaoMap: ({ places, selectedPlaceId, selectedPosition }: MapProps) => {
      useEffect(() => store.getState().setMapStatus('ready'), [])
      return (
        <div
          data-testid="map"
          data-selected-id={selectedPlaceId ?? ''}
          data-selected-in-list={places.some((p) => p.id === selectedPlaceId) ? 'true' : 'false'}
          data-selected-position={selectedPosition ? `${selectedPosition.lat},${selectedPosition.lng}` : ''}
        >{`markers:${places.map((p) => p.id).join(',')}`}</div>
      )
    },
  }
})

const PLACE_ID = 900_101
const PLACE: Place = {
  id: PLACE_ID, name: '복원 제보 카페', category: 'CAFE', lat: 37.5662, lng: 126.9781,
  allowedPets: ['DOG'], petDedicated: false, petPolicies: [], ...PLACE_DEFAULTS,
}
const W34 = '로그인 전에 쓰던 신고를 불러왔어요. 내용을 확인하고 보내 주세요.'
const W35 = '로그인 전에 쓰던 신고를 불러오지 못했어요.'
const C02 = "신고하려면 로그인해 주세요."
const C10 = '로그인이 풀렸어요. 다시 로그인해 주세요.'
const FORBIDDEN = ['신고가 접수됐어요.', '신고가 접수되어 이 장소는 이제 지도에 보이지 않아요.']
const MEMO = '  지금은   반려동물 출입이 안 돼요  '
const OTHER_MEMBER: MemberSummary = { id: 2, nickname: '다른 회원', role: 'USER' }

type User = ReturnType<typeof userEvent.setup>

// ── 도우미 ──

/** 다른 회원들의 리뷰 n개(id from..from+n-1). 뒤에 넣을수록 최신이라 목록 맨 앞에 온다. */
function othersReviews(from: number, n: number, placeId = PLACE_ID): MockReview[] {
  return Array.from({ length: n }, (_, i) => {
    const id = from + i
    const at = new Date(Date.UTC(2026, 11, 1, 0, 0, id)).toISOString()
    return {
      id, nickname: `리뷰어${id}`, pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: `후기 ${id}`,
      createdAt: at, updatedAt: at, hidden: false, placeId, memberId: 2000 + id,
    }
  })
}

function recordRequests() {
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url)
    seen.push(`${request.method} ${url.pathname}${url.search}`)
  })
  return seen
}
const reportPosts = (seen: string[]) => seen.filter((r) => r === 'POST /api/reports')
const detailRequests = (seen: string[]) => seen.filter((r) => r === `GET /api/places/${PLACE_ID}`)
const reviewPageRequests = (seen: string[], page: number) =>
  seen.filter((r) => r.startsWith(`GET /api/places/${PLACE_ID}/reviews?`) && r.includes(`page=${page}&`))
const meRequests = (seen: string[]) => seen.filter((r) => r === 'GET /api/members/me')

function recordReportBodies() {
  const bodies: unknown[] = []
  server.events.on('request:start', async ({ request }) => {
    if (request.method === 'POST' && new URL(request.url).pathname === '/api/reports') bodies.push(await request.clone().json())
  })
  return bodies
}

const placeForm = () => screen.getByRole('form', { name: '장소 신고 입력' })
const reviewForm = () => screen.getByRole('form', { name: '리뷰 신고 입력' })
const restoredBand = () => document.querySelector<HTMLElement>('.report-restored')
const failedBand = () => document.querySelector<HTMLElement>('.report-restore-failed')
const detailBox = () => document.querySelector<HTMLElement>('.place-detail') as HTMLElement
const reviewArticle = (id: number) => screen.getByRole('article', { name: `리뷰어${id}님의 리뷰` })

async function rememberSignIn() {
  const res = await postApiAuthProviderLogin('kakao', { code: 'seed', redirectUri: 'http://localhost/auth/callback/kakao' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
}

/** 로그인이 살아 있는 채로 '/'를 새로 열고 제보 장소 상세를 연다. */
async function openPlaceSignedIn() {
  await rememberSignIn()
  await reopen('/')
  await screen.findByRole('button', { name: '로그아웃' })
  const user = userEvent.setup()
  const list = await screen.findByRole('list', { name: '장소 목록' })
  await user.click(await within(list).findByRole('button', { name: new RegExp(PLACE.name) }))
  await screen.findByRole('heading', { level: 2, name: PLACE.name })
  return user
}

async function loseSessionElsewhere() {
  expireMockSession()
  await act(async () => {
    await getApiPlaceSubmissionsNearby({ lat: 37.5, lng: 127 }).catch(() => undefined)
  })
  expect(useSession.getState().status).toBe('signedOut')
}

async function leaveForLogin(user: User) {
  // 띠 [로그인]과 함께 보일 수 있어 머리(AccountMenu) 안으로 좁힌다(문구 PR 1.5 (나), 선택자만)
  await user.click(within(document.querySelector('.account') as HTMLElement).getByRole('button', { name: '로그인' }))
  await user.click(screen.getByRole('button', { name: '카카오로 로그인' }))
  return lastDeparture()
}

async function comeBack() {
  await returnFromLogin()
  await screen.findByRole('button', { name: '로그아웃' })
}

/** 장소 신고 입력을 열어 "동반 불가" + 메모를 쓴다. */
async function fillPlaceReport(user: User) {
  await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
  await user.click(within(placeForm()).getByRole('radio', { name: '동반 불가' }))
  await user.type(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' }), MEMO)
}

/** 장소 신고를 보내 401로 로그인이 풀린 뒤 로그인하러 떠난다(AC-F-R-13-1 앞부분). */
async function leaveFromPlaceReport401(user: User) {
  await fillPlaceReport(user)
  expireMockSession()
  await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))
  await screen.findByText(C10)
  return leaveForLogin(user)
}

/** 리뷰 id의 신고 입력을 열어 "광고"를 고르고 C-02 상태로 떠난다. */
async function leaveFromReviewReport(user: User, id: number) {
  const article = await screen.findByRole('article', { name: `리뷰어${id}님의 리뷰` })
  await user.click(within(article).getByRole('button', { name: `리뷰어${id}님의 리뷰 신고` }))
  await user.click(within(reviewForm()).getByRole('radio', { name: '광고' }))
  await loseSessionElsewhere()
  return leaveForLogin(user)
}

function expectNoForbidden() {
  for (const text of FORBIDDEN) expect(screen.queryByText(text)).not.toBeInTheDocument()
}

beforeEach(() => {
  resetDepartures()
  useMapStore.setState(useMapStore.getInitialState(), true)
  seedMockSubmittedPlace(PLACE, 99)
})

afterEach(() => {
  server.events.removeAllListeners()
  window.history.replaceState(null, '', '/')
})

// ════════════════════════════════════════════════════════════════════
// fe-senior 구역(담당 S): AC-F-R-13-1·2·3·4·6·7·8·9·10(1건)·14·18·20·25·28, C2-4, C2-6, 띠 자리·포커스
// ════════════════════════════════════════════════════════════════════

describe('fe-senior: 신고 입력 복원(R-09)', () => {
  it('장소 신고 401 → 왕복 → 상세와 입력이 열리고 값이 같다. W-34 띠가 입력 바로 위, 띠에 포커스, 띠로 scrollIntoView(start). 오류·전송 중 표시 없음 (AC-F-R-13-1·6, C2-6)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    const scroll = spyScrollIntoView()
    const seen = recordRequests()
    await comeBack()

    const band = (await screen.findByText(W34)).closest('.notice-band') as HTMLElement
    expect(band).toHaveClass('notice-band--info', 'report-restored')
    const form = placeForm()
    expect(band.nextElementSibling).toBe(form)
    expect(band.closest('.report-row')).not.toBeNull()
    expect(band).toHaveFocus()
    expect(scroll.mock.contexts).toContain(band)
    expect(scroll).toHaveBeenCalledWith({ block: 'start' })
    // 입력 상자의 nearest 스크롤은 띠가 맡아 부르지 않는다.
    expect(scroll.mock.contexts).not.toContain(form)
    expect(within(band).getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: `${PLACE.name} 장소 신고` })).toHaveAttribute('aria-expanded', 'true')

    expect(within(form).getByRole('radio', { name: '동반 불가' })).toBeChecked()
    expect(within(form).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue(MEMO)
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument()
    expect(within(form).queryByText(C10)).not.toBeInTheDocument()
    expect(within(form).queryByText('신고 사유를 골라 주세요.')).not.toBeInTheDocument()
    expect(within(form).getByRole('button', { name: '신고 보내기' })).toBeEnabled()
    expect(screen.queryByText('✓ 신고함')).not.toBeInTheDocument()

    // 지도는 그 장소를 선택한다(목록에 있는 장소라 목록 좌표, Q11). 저장본은 지워졌다. StrictMode에서도 요청은 1건씩.
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected-id', String(PLACE_ID))
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    expect(detailRequests(seen)).toHaveLength(1)
    expect(meRequests(seen)).toHaveLength(1)
    expect(reportPosts(seen)).toHaveLength(0)
  })

  it('리뷰 신고 → 왕복 → 같은 id의 리뷰 아래에 펼친다. 다녀오는 사이 순서가 바뀌어도 다른 리뷰에 열리지 않는다 (AC-F-R-13-2)', async () => {
    seedMockReviews(othersReviews(1, 5))
    const user = await openPlaceSignedIn()
    await leaveFromReviewReport(user, 3)
    // 새 리뷰 2개가 생겨 대상의 자리가 두 칸 밀린다(같은 1쪽 안).
    seedMockReviews(othersReviews(6, 2))
    await comeBack()

    const band = (await screen.findByText(W34)).closest('.notice-band') as HTMLElement
    const article = reviewArticle(3)
    expect(article).toContainElement(band)
    expect(article).toContainElement(reviewForm())
    expect(band.previousElementSibling).toHaveClass('review__actions')
    expect(band.nextElementSibling).toBe(reviewForm())
    expect(within(reviewForm()).getByRole('radio', { name: '광고' })).toBeChecked()
    expect(screen.getAllByRole('form', { name: '리뷰 신고 입력' })).toHaveLength(1)
    expect(band).toHaveFocus()
  })

  it('복원 직후 POST /api/reports 0건. 보내기 뒤 1건이고 대상·사유·정리된 메모가 같다 (AC-F-R-13-3)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    const seen = recordRequests()
    const bodies = recordReportBodies()
    await comeBack()
    await screen.findByText(W34)
    expect(reportPosts(seen)).toHaveLength(0)

    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))
    await screen.findByText('신고가 접수됐어요.')
    expect(reportPosts(seen)).toHaveLength(1)
    expect(bodies[0]).toEqual({ targetType: 'PLACE', targetId: PLACE_ID, reason: 'PETS_NOT_ALLOWED', memo: '지금은 반려동물 출입이 안 돼요' })
  })

  it('401 응답 없이 C-02 상태(다른 요청 401)에서 떠나도 같다 (AC-F-R-13-4)', async () => {
    const user = await openPlaceSignedIn()
    await fillPlaceReport(user)
    await loseSessionElsewhere()
    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))
    await screen.findByText(C02)
    await leaveForLogin(user)
    await comeBack()

    await screen.findByText(W34)
    expect(within(placeForm()).getByRole('radio', { name: '동반 불가' })).toBeChecked()
    expect(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue(MEMO)
    expect(screen.queryByText(C02)).not.toBeInTheDocument()
  })

  it('2쪽 리뷰 신고 → 왕복 → 리뷰 요청은 page=0·1 각 1건, page=2는 0건. 같은 id에 펼치고 POST 0건 (AC-F-R-13-28, C2-5·6)', async () => {
    seedMockReviews(othersReviews(1, 25))
    const user = await openPlaceSignedIn()
    await user.click(await screen.findByRole('button', { name: '더 보기' }))
    // 최신순이라 2쪽(11~20번째)에는 id 15~6이 있다.
    await leaveFromReviewReport(user, 10)
    const seen = recordRequests()
    await comeBack()

    await screen.findByText(W34)
    expect(reviewArticle(10)).toContainElement(reviewForm())
    expect(reviewPageRequests(seen, 0)).toHaveLength(1)
    expect(reviewPageRequests(seen, 1)).toHaveLength(1)
    expect(reviewPageRequests(seen, 2)).toHaveLength(0)
    expect(detailRequests(seen)).toHaveLength(1)
    expect(meRequests(seen)).toHaveLength(1)
    expect(reportPosts(seen)).toHaveLength(0)
  })
})

describe('fe-senior: 복원 띠(W-34)와 한 번만', () => {
  it('✕ → 띠가 사라지고 포커스는 선택된 사유, 값은 그대로. [닫기] 뒤 다시 열면 빈 입력 (AC-F-R-13-25)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    await comeBack()
    const band = (await screen.findByText(W34)).closest('.notice-band') as HTMLElement

    await user.click(within(band).getByRole('button', { name: '안내 닫기' }))
    expect(restoredBand()).toBeNull()
    expect(within(placeForm()).getByRole('radio', { name: '동반 불가' })).toHaveFocus()
    expect(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue(MEMO)

    await user.click(within(placeForm()).getByRole('button', { name: '닫기' }))
    await user.click(screen.getByRole('button', { name: `${PLACE.name} 장소 신고` }))
    expect(within(placeForm()).getByRole('radio', { name: '동반 불가' })).not.toBeChecked()
    expect(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue('')
    expect(restoredBand()).toBeNull()
  })

  it('사유 없이 메모만 있으면 ✕ 뒤 포커스는 첫 사유다 (AC-F-R-13-25)', async () => {
    const user = await openPlaceSignedIn()
    await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
    await user.type(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' }), '메모만')
    await loseSessionElsewhere()
    await leaveForLogin(user)
    await comeBack()
    const band = (await screen.findByText(W34)).closest('.notice-band') as HTMLElement
    expect(within(placeForm()).getAllByRole('radio').every((r) => !(r as HTMLInputElement).checked)).toBe(true)

    await user.click(within(band).getByRole('button', { name: '안내 닫기' }))
    expect(within(placeForm()).getByRole('radio', { name: '없는 곳' })).toHaveFocus()
  })

  it('[닫기] 뒤 상세·리뷰가 다시 조회돼 다시 그려져도 입력과 띠가 다시 나타나지 않는다 (결재 C2-4)', async () => {
    seedMockReviews(othersReviews(1, 3))
    const user = await openPlaceSignedIn()
    await leaveFromReviewReport(user, 2)
    const { client } = await returnFromLogin()
    await screen.findByText(W34)

    await user.click(within(reviewForm()).getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('form', { name: '리뷰 신고 입력' })).not.toBeInTheDocument()
    const seen = recordRequests()
    await act(async () => {
      await client.invalidateQueries()
    })
    await waitFor(() => expect(detailRequests(seen).length).toBeGreaterThan(0))
    await screen.findByRole('article', { name: '리뷰어2님의 리뷰' })
    expect(screen.queryByRole('form', { name: '리뷰 신고 입력' })).not.toBeInTheDocument()
    expect(restoredBand()).toBeNull()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
  })

  it('복원한 뒤 새로 열면 다시 복원되지 않는다 (AC-F-R-13-18)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    await comeBack()
    await screen.findByText(W34)

    await reopen('/')
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('heading', { level: 2, name: PLACE.name })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
  })
})

describe('fe-senior: 복원 불가(R-10)', () => {
  it('장소 404(다녀오는 사이 없어짐) → 입력 없음, "장소를 찾을 수 없어요.", W-35가 상세 상자 바로 위, 띠에 포커스, ✕ → [상세 닫기]. 지도 이동 없음, POST 0건, 저장본 없음 (AC-F-R-13-7)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    resetMockCommunity()
    const seen = recordRequests()
    await comeBack()

    const band = (await screen.findByText(W35)).closest('.notice-band') as HTMLElement
    expect(band).toHaveClass('notice-band--info', 'notice-band--above')
    expect(band.nextElementSibling).toBe(detailBox())
    expect(within(detailBox()).getByRole('alert')).toHaveTextContent('장소를 찾을 수 없어요.')
    await waitFor(() => expect(band).toHaveFocus())
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expectNoForbidden()
    expect(screen.queryByText(/숨겨졌/)).not.toBeInTheDocument()
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected-position', '')
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected-in-list', 'false')
    expect(reportPosts(seen)).toHaveLength(0)
    // 상세가 404면 리뷰 목록은 요청하지 않는다(상세를 먼저).
    expect(reviewPageRequests(seen, 0)).toHaveLength(0)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()

    await user.click(within(band).getByRole('button', { name: '안내 닫기' }))
    expect(failedBand()).toBeNull()
    expect(screen.getByRole('button', { name: '상세 닫기' })).toHaveFocus()
  })

  it('userSubmitted가 거짓이 됨 → 상세는 열리고 [장소 신고]·입력 없음, W-35, ✕ → 상세 이름, POST 0건 (AC-F-R-13-8)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    server.use(http.get(`*/api/places/${PLACE_ID}`, () => HttpResponse.json({ ...PLACE, userSubmitted: false })))
    const seen = recordRequests()
    await comeBack()

    const band = (await screen.findByText(W35)).closest('.notice-band') as HTMLElement
    const heading = screen.getByRole('heading', { level: 2, name: PLACE.name })
    expect(band.nextElementSibling).toBe(detailBox())
    expect(screen.queryByRole('button', { name: /장소 신고/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expect(reportPosts(seen)).toHaveLength(0)
    expectNoForbidden()

    await user.click(within(band).getByRole('button', { name: '안내 닫기' }))
    expect(heading).toHaveFocus()
  })

  it('리뷰가 저장 쪽수 밖으로 밀림 → 상세 열림, 입력 없음, W-35는 상세 상자 위, 저장 쪽수 너머 요청 0건 (AC-F-R-13-9)', async () => {
    seedMockReviews(othersReviews(1, 5))
    const user = await openPlaceSignedIn()
    await leaveFromReviewReport(user, 1)
    // 새 리뷰 10개로 대상(맨 오래된 리뷰)이 2쪽으로 밀린다. 저장한 쪽수는 1이다.
    seedMockReviews(othersReviews(6, 10))
    const seen = recordRequests()
    await comeBack()

    const band = (await screen.findByText(W35)).closest('.notice-band') as HTMLElement
    expect(band.nextElementSibling).toBe(detailBox())
    await screen.findByRole('article', { name: '리뷰어15님의 리뷰' })
    expect(screen.queryByRole('form', { name: '리뷰 신고 입력' })).not.toBeInTheDocument()
    expect(reviewPageRequests(seen, 0)).toHaveLength(1)
    expect(reviewPageRequests(seen, 1)).toHaveLength(0)
    expect(reportPosts(seen)).toHaveLength(0)
    expectNoForbidden()
  })

  it('상세 조회 실패(네트워크) → W-35 + 기존 "상세 정보를 불러오지 못했어요.", 저장본은 이미 없다 (AC-F-R-13-10 대표 1건)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    failOnce('get', `/api/places/${PLACE_ID}`, 'network')
    await comeBack()

    await screen.findByText(W35)
    expect(within(detailBox()).getByRole('alert')).toHaveTextContent('상세 정보를 불러오지 못했어요.')
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    expectNoForbidden()
  })
})

describe('fe-senior: Codex 3 반영 회귀', () => {
  it('회원 대조 뒤 상세를 기다리는 동안 직접 로그아웃하면, 상세가 와도 이전 신고 입력과 W-34가 열리지 않는다 (Codex 3 #2, AC-F-R-13-21 취지)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.get(`*/api/places/${PLACE_ID}`, async () => {
        await gate
      }),
    )
    const seen = recordRequests()
    await comeBack()
    // 회원 대조가 끝나 저장본이 지워진 뒤(복원 요청은 상세를 기다리는 중)
    await waitFor(() => expect(meRequests(seen)).toHaveLength(1))
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await screen.findByRole('button', { name: '로그인' })

    await act(async () => release())
    await screen.findByRole('heading', { level: 2, name: PLACE.name })
    // 판정이 났을 시간을 준다(복원이 남아 있었다면 이 사이에 입력이 열린다).
    await act(() => new Promise((resolve) => setTimeout(resolve, 200)))
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(screen.queryByText(W35)).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue(MEMO)).not.toBeInTheDocument()
  })

  it('내 리뷰 응답이 늦는 동안 다음 쪽이 실패하면 같은 쪽을 다시 요청하지 않고, 내 리뷰가 오면 W-35 (Codex 3 #3)', async () => {
    seedMockReviews(othersReviews(1, 25))
    const user = await openPlaceSignedIn()
    await user.click(await screen.findByRole('button', { name: '더 보기' }))
    await leaveFromReviewReport(user, 10)
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.get('*/api/members/me/reviews', async () => {
        await gate
      }),
      // 실제 망처럼 실패 응답이 조금 늦게 와야 '받는 중'이 한 번 그려지고, 그 뒤 '받는 중 아님'으로 돌아올 때 다시 요청하는지가 드러난다.
      http.get(`*/api/places/${PLACE_ID}/reviews`, async ({ request }) => {
        if (new URL(request.url).searchParams.get('page') !== '1') return undefined
        await new Promise((resolve) => setTimeout(resolve, 50))
        return problem(request, 400, '테스트 실패')
      }),
    )
    const seen = recordRequests()
    await comeBack()
    await waitFor(() => expect(reviewPageRequests(seen, 1)).toHaveLength(1))
    await act(() => new Promise((resolve) => setTimeout(resolve, 1000)))
    expect(reviewPageRequests(seen, 1)).toHaveLength(1)
    expect(screen.queryByText(W35)).not.toBeInTheDocument()

    await act(async () => release())
    expect(await screen.findByText(W35)).toBeInTheDocument()
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
    expect(reviewPageRequests(seen, 1)).toHaveLength(1)
    expect(screen.queryByRole('form', { name: '리뷰 신고 입력' })).not.toBeInTheDocument()
  }, 15000)
})

describe('fe-senior: 복원하지 않는 경우와 저장값', () => {
  it('다른 회원으로 돌아오면 상세도 입력도 없고 저장본도 없다. 처음 회원으로 다시 와도 없다 (AC-F-R-13-14)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    server.use(http.get('*/api/members/me', () => HttpResponse.json(OTHER_MEMBER)))
    const seen = recordRequests()
    await comeBack()
    await waitFor(() => expect(meRequests(seen)).toHaveLength(1))
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(screen.queryByText(W35)).not.toBeInTheDocument()
    expect(detailRequests(seen)).toHaveLength(0)

    server.resetHandlers()
    await reopen('/')
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
  })

  it('다녀오는 사이 저장값이 어긋나면(장소 신고인데 targetId ≠ placeId) 복원하지 않는다. 상세 요청 0건, 저장본 없음 (결재 C3 거르기)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    const saved = JSON.parse(sessionStorage.getItem(LOGIN_DRAFT_KEY) as string)
    saved.payload.targetId = PLACE_ID + 1
    sessionStorage.setItem(LOGIN_DRAFT_KEY, JSON.stringify(saved))
    const seen = recordRequests()
    await comeBack()
    await waitFor(() => expect(meRequests(seen)).toHaveLength(1))
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(screen.queryByText(W35)).not.toBeInTheDocument()
    expect(detailRequests(seen)).toHaveLength(0)
  })

  it('저장값 키가 정확하다. 장소면 pages 없음, 리뷰면 pages가 양의 정수. 닉네임·장소 이름·리뷰 내용 없음 (AC-F-R-13-20)', async () => {
    seedMockReviews(othersReviews(1, 12))
    const user = await openPlaceSignedIn()
    const placeDeparture = await leaveFromPlaceReport401(user)
    const placeSaved = JSON.parse(placeDeparture.draft as string)
    expect(Object.keys(placeSaved).sort()).toEqual(['kind', 'memberId', 'payload', 'savedAt', 'v'])
    expect(placeSaved).toMatchObject({ v: 1, kind: 'report', memberId: MOCK_MEMBER.id })
    expect(placeSaved.payload).toEqual({ targetType: 'PLACE', targetId: PLACE_ID, placeId: PLACE_ID, reason: 'PETS_NOT_ALLOWED', memo: MEMO })

    // 리뷰: 2쪽까지 불러온 채로 떠난다.
    await comeBack()
    await screen.findByText(W34)
    await user.click(within(placeForm()).getByRole('button', { name: '닫기' }))
    await user.click(await screen.findByRole('button', { name: '더 보기' }))
    const reviewDeparture = await leaveFromReviewReport(user, 2)
    const reviewSaved = JSON.parse(reviewDeparture.draft as string)
    expect(Object.keys(reviewSaved).sort()).toEqual(['kind', 'memberId', 'payload', 'savedAt', 'v'])
    expect(reviewSaved.payload).toEqual({ targetType: 'REVIEW', targetId: 2, placeId: PLACE_ID, reason: 'ADVERTISEMENT', memo: '', pages: 2 })
    const raw = reviewDeparture.draft as string
    for (const text of [PLACE.name, '리뷰어2', '후기 2', MOCK_MEMBER.nickname, 'mock-access-token']) expect(raw).not.toContain(text)
  })
})

// ════════════════════════════════════════════════════════════════════
// fe-associate 구역(담당 A, #4): 이 아래에 더한다.
// ════════════════════════════════════════════════════════════════════

const REVIEW_LIST_ERROR = '리뷰 목록을 불러오지 못했어요.'
const A08 = '신고 사유를 골라 주세요.'
const MINUTE = 60 * 1000

const reviewsPath = `*/api/places/${PLACE_ID}/reviews`
const serverError = () => HttpResponse.json({ title: '서버 오류' }, { status: 500 })
/** 로그인하러 떠나 있는 동안 다음 요청이 모두 어디로 가는지 보려고, 복원 판단이 끝날 때까지 기다린다. */
const settleRestore = (seen: string[]) => waitFor(() => expect(meRequests(seen)).toHaveLength(1))
const bodyHas = (text: string) => (document.body.textContent ?? '').includes(text)

// ════════════════════════════════════════════════════════════════════
// fe-associate 구역(담당 A, #4): AC-F-R-13-5·10(나머지)·11·12·13·15·16·17·19·21·22·23·24, 띠가 사라지는 때, 판정 고정
// ════════════════════════════════════════════════════════════════════

describe('fe-associate: 사유만·메모만·둘 다 없음 (AC-F-R-13-5)', () => {
  it('사유만 골랐으면 사유만 되살아나고 메모는 빈 채다', async () => {
    const user = await openPlaceSignedIn()
    await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
    await user.click(within(placeForm()).getByRole('radio', { name: '중복' }))
    await loseSessionElsewhere()
    await leaveForLogin(user)
    await comeBack()

    await screen.findByText(W34)
    expect(within(placeForm()).getByRole('radio', { name: '중복' })).toBeChecked()
    expect(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue('')
  })

  it('메모만 되살아나면 [신고 보내기]에서 사유 안내(A-08)가 나오고 W-34 띠는 사라진다. 요청은 0건 (AC-F-R-13-5, 사라지는 때: 검사 실패에서도)', async () => {
    const user = await openPlaceSignedIn()
    await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
    await user.type(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' }), '메모만 씁니다')
    await loseSessionElsewhere()
    await leaveForLogin(user)
    const seen = recordRequests()
    await comeBack()
    const band = (await screen.findByText(W34)).closest('.notice-band') as HTMLElement
    // 띠는 사용자가 쓴 내용을 되풀이하지 않는다.
    expect(band).toHaveTextContent(W34)
    expect(band.textContent).not.toContain('메모만 씁니다')
    expect(within(placeForm()).queryByText(A08)).not.toBeInTheDocument()

    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))
    expect(await within(placeForm()).findByText(A08)).toBeInTheDocument()
    expect(restoredBand()).toBeNull()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue('메모만 씁니다')
    expect(reportPosts(seen)).toHaveLength(0)
  })

  it('사유도 메모도 없는 입력은 저장되지 않고 돌아와도 복원되지 않는다', async () => {
    const user = await openPlaceSignedIn()
    await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
    expect(placeForm()).toBeInTheDocument()
    await loseSessionElsewhere()
    const departure = await leaveForLogin(user)
    expect(departure.draft).toBeNull()
    const seen = recordRequests()
    await comeBack()
    await settleRestore(seen)

    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(screen.queryByText(W35)).not.toBeInTheDocument()
    expect(detailRequests(seen)).toHaveLength(0)
  })
})

describe('fe-associate: 저장하지 않는 경우 (AC-F-R-13-19·21)', () => {
  it('입력을 열지 않고 떠나면 저장하지 않고, 돌아와도 복원이 없다 (AC-F-R-13-19)', async () => {
    const user = await openPlaceSignedIn()
    await loseSessionElsewhere()
    const departure = await leaveForLogin(user)
    expect(departure.draft).toBeNull()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    const seen = recordRequests()
    await comeBack()
    await settleRestore(seen)
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(reportPosts(seen)).toHaveLength(0)
  })

  it('입력을 쓰다가 [닫기]로 닫고 떠나도 저장하지 않는다 (AC-F-R-13-19)', async () => {
    const user = await openPlaceSignedIn()
    await fillPlaceReport(user)
    await user.click(within(placeForm()).getByRole('button', { name: '닫기' }))
    await loseSessionElsewhere()
    const departure = await leaveForLogin(user)
    expect(departure.draft).toBeNull()
    const seen = recordRequests()
    await comeBack()
    await settleRestore(seen)
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
  })

  it('비로그인에서 신고 버튼을 눌러 안내(C-02)만 보고 떠나도 저장하지 않는다 (AC-F-R-13-19)', async () => {
    const user = await openPlaceSignedIn()
    await loseSessionElsewhere()
    await user.click(screen.getByRole('button', { name: `${PLACE.name} 장소 신고` }))
    expect(await screen.findByText(C02)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    const departure = await leaveForLogin(user)
    expect(departure.draft).toBeNull()
    const seen = recordRequests()
    await comeBack()
    await settleRestore(seen)
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(reportPosts(seen)).toHaveLength(0)
  })

  it('직접 로그아웃해 작성 회원을 알 수 없으면 저장하지 않고 로그인은 평소대로 진행된다. 오류 표시 없음 (AC-F-R-13-21)', async () => {
    const user = await openPlaceSignedIn()
    await fillPlaceReport(user)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    // 띠 [로그인]과 함께 보일 수 있어 머리(AccountMenu) 안으로 좁힌다(문구 PR 1.5 (나), 선택자만)
    await waitFor(() => within(document.querySelector('.account') as HTMLElement).getByRole('button', { name: '로그인' }))
    // 입력은 열려 있다. 열린 입력이 있어도 작성 회원을 모르면 저장하지 않는다.
    expect(placeForm()).toBeInTheDocument()

    const departure = await leaveForLogin(user)
    expect(departure.url).toContain('/auth/callback/kakao')
    expect(departure.draft).toBeNull()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const seen = recordRequests()
    await comeBack()
    await settleRestore(seen)
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(detailRequests(seen)).toHaveLength(0)
  })

  it('브라우저가 초안 키 쓰기를 거부해도 로그인은 진행되고 오류가 보이지 않으며 돌아와도 복원이 없다 (AC-F-R-13-21)', async () => {
    const user = await openPlaceSignedIn()
    await fillPlaceReport(user)
    await loseSessionElsewhere()
    const realSetItem = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === LOGIN_DRAFT_KEY) throw new DOMException('저장소가 막혔어요.', 'QuotaExceededError')
      return realSetItem.call(this, key, value)
    })

    let departure: Awaited<ReturnType<typeof leaveForLogin>>
    try {
      departure = await leaveForLogin(user)
      expect(spy.mock.calls.some(([key]) => key === LOGIN_DRAFT_KEY)).toBe(true)
    } finally {
      spy.mockRestore()
    }
    expect(departure.url).toContain('/auth/callback/kakao')
    expect(departure.draft).toBeNull()
    expect(within(placeForm()).queryByRole('alert')).not.toBeInTheDocument()

    const seen = recordRequests()
    await comeBack()
    await settleRestore(seen)
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
  })
})

describe('fe-associate: 저장본이 잘못됐거나 낡았을 때 (AC-F-R-13-15·16·22)', () => {
  it('다른 회원의 신고 초안은 사유·메모·대상이 화면에 한 번도 그려지지 않는다. 요청 0건 (AC-F-R-13-15)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    server.use(http.get('*/api/members/me', () => HttpResponse.json(OTHER_MEMBER)))
    const seen = recordRequests()
    const drawn: string[] = []
    const inspect = (records: MutationRecord[]) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if ((node.textContent ?? '').includes('반려동물 출입')) drawn.push('메모 글자')
          if (!(node instanceof Element)) continue
          if (node.matches('form, textarea') || node.querySelector('form, textarea, input[type="radio"]')) drawn.push(`입력 요소 ${node.tagName}`)
          const areas = node.matches('textarea') ? [node] : [...node.querySelectorAll('textarea')]
          if (areas.some((area) => (area as HTMLTextAreaElement).value.includes('반려동물'))) drawn.push('메모 값')
        }
        if (record.type === 'characterData' && (record.target.textContent ?? '').includes('반려동물 출입')) drawn.push('메모 글자(수정)')
      }
    }
    const observer = new MutationObserver(inspect)
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    try {
      await comeBack()
      await settleRestore(seen)
      await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
      await act(async () => {})
    } finally {
      inspect(observer.takeRecords())
      observer.disconnect()
    }
    expect(drawn).toEqual([])
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(bodyHas('반려동물 출입')).toBe(false)
    expect(detailRequests(seen)).toHaveLength(0)
    expect(reportPosts(seen)).toHaveLength(0)
  })

  describe('30분 (AC-F-R-13-16)', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('저장한 지 30분 1초가 지나면 복원되지 않고 저장본이 지워진다', async () => {
      const user = await openPlaceSignedIn()
      const departure = await leaveFromPlaceReport401(user)
      const { savedAt } = JSON.parse(departure.draft as string) as { savedAt: number }
      vi.setSystemTime(savedAt + 30 * MINUTE + 1000)
      const seen = recordRequests()
      await comeBack()
      await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
      await settleRestore(seen)

      expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
      expect(screen.queryByText(W34)).not.toBeInTheDocument()
      expect(screen.queryByText(W35)).not.toBeInTheDocument()
      expect(detailRequests(seen)).toHaveLength(0)
      expect(reportPosts(seen)).toHaveLength(0)
    })

    it('29분 59초면 복원된다', async () => {
      const user = await openPlaceSignedIn()
      const departure = await leaveFromPlaceReport401(user)
      const { savedAt } = JSON.parse(departure.draft as string) as { savedAt: number }
      vi.setSystemTime(savedAt + 29 * MINUTE + 59 * 1000)
      await comeBack()

      await screen.findByText(W34)
      expect(within(placeForm()).getByRole('radio', { name: '동반 불가' })).toBeChecked()
    })
  })

  it.each<[string, (payload: Record<string, unknown>) => void]>([
    ['대상 종류를 알 수 없음', (p) => { p.targetType = 'USER' }],
    ['장소 신고에 맞지 않는 사유', (p) => { p.reason = 'ABUSIVE' }],
    ['메모가 숫자', (p) => { p.memo = 3 }],
    ['장소 신고에 pages가 붙음', (p) => { p.pages = 2 }],
  ])('형식 오류(%s)면 복원하지 않고 저장본을 지운다. 상세·신고 요청 0건, 안내 없음 (AC-F-R-13-22)', async (_label, corrupt) => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    const saved = JSON.parse(sessionStorage.getItem(LOGIN_DRAFT_KEY) as string)
    corrupt(saved.payload)
    sessionStorage.setItem(LOGIN_DRAFT_KEY, JSON.stringify(saved))
    const seen = recordRequests()
    await comeBack()
    await settleRestore(seen)
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())

    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByText(W34)).not.toBeInTheDocument()
    expect(screen.queryByText(W35)).not.toBeInTheDocument()
    expect(detailRequests(seen)).toHaveLength(0)
    expect(reportPosts(seen)).toHaveLength(0)
  })
})

describe('fe-associate: 로그인 취소 뒤 다시 로그인 (AC-F-R-13-17)', () => {
  it('취소하고 비로그인 지도에 오면 상세·입력·글자가 없다. 30분 안에 같은 회원으로 다시 로그인하면 복원된다', async () => {
    const user = await openPlaceSignedIn()
    const first = await leaveFromPlaceReport401(user)
    const state = new URL(first.url, 'http://localhost').searchParams.get('state')
    await reopen(`/auth/callback/kakao?error=access_denied&state=${state}`)
    await reopen('/')
    await screen.findByRole('list', { name: '장소 목록' })
    const login = await screen.findByRole('button', { name: '로그인' })
    expect(login).toBeEnabled()

    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expect(bodyHas('반려동물 출입')).toBe(false)
    // 저장본은 비로그인에서는 건드리지 않는다.
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()

    await leaveForLogin(user)
    await comeBack()
    await screen.findByText(W34)
    expect(within(placeForm()).getByRole('radio', { name: '동반 불가' })).toBeChecked()
    expect(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue(MEMO)
  })
})

describe('fe-associate: 제보 초안 위에 신고 초안 (AC-F-R-13-23)', () => {
  it('제보 초안이 있어도 신고 입력으로 떠나면 저장본은 신고 하나뿐이고, 돌아오면 신고만 복원된다', async () => {
    const user = await openPlaceSignedIn()
    const savedBefore = saveLoginDraft(
      'submission',
      MOCK_MEMBER.id,
      { stage: 'pick', lat: 37.5, lng: 127, name: '이전 제보 이름', category: 'CAFE', review: { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '이전 제보 후기' } },
      Date.now(),
    )
    expect(savedBefore).toBe(true)
    expect(JSON.parse(sessionStorage.getItem(LOGIN_DRAFT_KEY) as string).kind).toBe('submission')

    const departure = await leaveFromPlaceReport401(user)
    const stored = JSON.parse(departure.draft as string)
    expect(stored.kind).toBe('report')
    expect(departure.draft).not.toContain('이전 제보')
    await comeBack()

    await screen.findByText(W34)
    expect(within(placeForm()).getByRole('radio', { name: '동반 불가' })).toBeChecked()
    expect(bodyHas('이전 제보')).toBe(false)
    expect(bodyHas('로그인 전에 쓰던 제보를 불러왔어요.')).toBe(false)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })
})

describe('fe-associate: 복원한 입력을 보냈을 때의 거절 (AC-F-R-13-11·12·13·24)', () => {
  it.each<[number, 'place' | 'review', string]>([
    [409, 'place', '이미 신고한 장소예요.'],
    [409, 'review', '이미 신고한 리뷰예요.'],
    [403, 'place', '내가 제보한 장소는 신고할 수 없어요.'],
    [403, 'review', '내가 쓴 리뷰는 신고할 수 없어요.'],
  ])('%i %s → "%s", 접수 문구·"신고함" 없음, 입력 유지 (AC-F-R-13-11·12)', async (status, kind, text) => {
    seedMockReviews(othersReviews(1, 3))
    const user = await openPlaceSignedIn()
    if (kind === 'place') await leaveFromPlaceReport401(user)
    else await leaveFromReviewReport(user, 2)
    await comeBack()
    await screen.findByText(W34)
    const form = kind === 'place' ? placeForm() : reviewForm()
    failOnce('post', '/api/reports', status as 403 | 409)

    await user.click(within(form).getByRole('button', { name: '신고 보내기' }))

    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByText('신고가 접수됐어요.')).not.toBeInTheDocument()
    expectNoForbidden()
    expect(screen.queryByText('✓ 신고함')).not.toBeInTheDocument()
    const again = kind === 'place' ? placeForm() : reviewForm()
    expect(within(again).getByRole('radio', { name: kind === 'place' ? '동반 불가' : '광고' })).toBeChecked()
    if (kind === 'place') expect(within(again).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue(MEMO)
  })

  it('404 → 이미 숨겨졌거나 없어진 대상이라고 안내하고 대상 정보를 다시 불러온다 (AC-F-R-13-13)', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    await comeBack()
    await screen.findByText(W34)
    const seen = recordRequests()
    failOnce('post', '/api/reports', 404)

    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))

    expect(await screen.findByText('이미 숨겨졌거나 없어진 장소예요.')).toBeInTheDocument()
    expect(screen.queryByText('신고가 접수됐어요.')).not.toBeInTheDocument()
    await waitFor(() => expect(seen.slice(seen.indexOf('POST /api/reports'))).toContain(`GET /api/places/${PLACE_ID}`))
    expect(reportPosts(seen)).toHaveLength(1)
  })

  it('보내던 신고가 서버에는 이미 접수돼 있으면, 복원한 입력을 보내도 409 안내만 나온다 (AC-F-R-13-24)', async () => {
    const user = await openPlaceSignedIn()
    await fillPlaceReport(user)
    // 신고 응답을 기다리던 중 다른 요청의 401로 로그아웃 상태가 됐다. 그 신고는 서버에서 접수됐다.
    await loseSessionElsewhere()
    seedMockReporterIds({ type: 'PLACE', id: PLACE_ID }, [MOCK_MEMBER.id])
    await leaveForLogin(user)
    await comeBack()
    await screen.findByText(W34)

    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))

    expect(await screen.findByText('이미 신고한 장소예요.')).toBeInTheDocument()
    expect(screen.queryByText('신고가 접수됐어요.')).not.toBeInTheDocument()
    expect(screen.queryByText('✓ 신고함')).not.toBeInTheDocument()
  })
})

describe('fe-associate: 조회 실패 (AC-F-R-13-10)', () => {
  it('장소 상세가 500이면 W-35와 기존 오류 문단이 함께 나오고 리뷰 목록은 요청하지 않는다', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    server.use(http.get(`*/api/places/${PLACE_ID}`, serverError))
    const seen = recordRequests()
    await comeBack()

    await screen.findByText(W35)
    expect(within(detailBox()).getByRole('alert')).toHaveTextContent('상세 정보를 불러오지 못했어요.')
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expect(reviewPageRequests(seen, 0)).toHaveLength(0)
    expect(reportPosts(seen)).toHaveLength(0)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    expectNoForbidden()
  })

  it('리뷰 목록 1쪽이 500이면 W-35와 목록 오류 문단. 다시 시도해 목록이 와도 입력은 열리지 않는다', async () => {
    seedMockReviews(othersReviews(1, 3))
    const user = await openPlaceSignedIn()
    await leaveFromReviewReport(user, 2)
    server.use(http.get(reviewsPath, serverError, { once: true }))
    const seen = recordRequests()
    await comeBack()

    await screen.findByText(W35)
    expect(await screen.findByText(REVIEW_LIST_ERROR)).toBeInTheDocument()
    expect(screen.queryByRole('form', { name: '리뷰 신고 입력' })).not.toBeInTheDocument()
    expect(reportPosts(seen)).toHaveLength(0)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    expectNoForbidden()

    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    await screen.findByRole('article', { name: '리뷰어2님의 리뷰' })
    expect(screen.queryByRole('form', { name: '리뷰 신고 입력' })).not.toBeInTheDocument()
    expect(screen.getByText(W35)).toBeInTheDocument()
    expect(restoredBand()).toBeNull()
  })

  it('2쪽만 500이어도 W-35. 입력은 열리지 않고 신고 요청은 0건이다', async () => {
    seedMockReviews(othersReviews(1, 25))
    const user = await openPlaceSignedIn()
    await user.click(await screen.findByRole('button', { name: '더 보기' }))
    await leaveFromReviewReport(user, 10)
    server.use(http.get(reviewsPath, ({ request }) => (new URL(request.url).searchParams.get('page') === '1' ? serverError() : undefined)))
    const seen = recordRequests()
    await comeBack()

    await screen.findByText(W35)
    expect(screen.queryByRole('form', { name: '리뷰 신고 입력' })).not.toBeInTheDocument()
    expect(reviewPageRequests(seen, 2)).toHaveLength(0)
    expect(reportPosts(seen)).toHaveLength(0)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    expectNoForbidden()
  })
})

describe('fe-associate: R-10 띠가 사라지는 때 (r17)', () => {
  it('신고 버튼을 누르면 W-35 띠가 사라지고 그 입력이 열린다. 더 보기 같은 다른 동작에서는 남는다', async () => {
    seedMockReviews(othersReviews(1, 5))
    const user = await openPlaceSignedIn()
    await leaveFromReviewReport(user, 1)
    // 새 리뷰 10개로 대상이 2쪽으로 밀려 복원하지 못한다(R-10).
    seedMockReviews(othersReviews(6, 10))
    await comeBack()
    await screen.findByText(W35)
    await screen.findByRole('article', { name: '리뷰어15님의 리뷰' })

    await user.click(screen.getByRole('button', { name: '더 보기' }))
    await screen.findByRole('article', { name: '리뷰어5님의 리뷰' })
    expect(screen.getByText(W35)).toBeInTheDocument()

    await user.click(within(reviewArticle(15)).getByRole('button', { name: '리뷰어15님의 리뷰 신고' }))
    expect(screen.queryByText(W35)).not.toBeInTheDocument()
    expect(failedBand()).toBeNull()
    expect(within(reviewArticle(15)).getByRole('form', { name: '리뷰 신고 입력' })).toBeInTheDocument()
  })

  it('비로그인에서 신고 버튼을 눌러도(안내만 나와도) W-35 띠가 사라진다', async () => {
    seedMockReviews(othersReviews(1, 5))
    const user = await openPlaceSignedIn()
    await leaveFromReviewReport(user, 1)
    seedMockReviews(othersReviews(6, 10))
    await comeBack()
    await screen.findByText(W35)
    await screen.findByRole('article', { name: '리뷰어15님의 리뷰' })
    await loseSessionElsewhere()

    await user.click(within(reviewArticle(15)).getByRole('button', { name: '리뷰어15님의 리뷰 신고' }))
    expect(await screen.findByText(C02)).toBeInTheDocument()
    expect(screen.queryByText(W35)).not.toBeInTheDocument()
  })
})

describe('fe-associate: 판정은 한 번 정해지면 고정된다 (r2)', () => {
  it('펼치기로 정한 뒤 상세가 다시 조회돼 신고 대상이 아니게 돼도 W-35가 뜨지 않는다', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    const { client } = await returnFromLogin()
    await screen.findByRole('button', { name: '로그아웃' })
    await screen.findByText(W34)

    server.use(http.get(`*/api/places/${PLACE_ID}`, () => HttpResponse.json({ ...PLACE, userSubmitted: false })))
    const seen = recordRequests()
    await act(async () => {
      await client.invalidateQueries()
    })
    await waitFor(() => expect(detailRequests(seen).length).toBeGreaterThan(0))
    await waitFor(() => expect(screen.queryByRole('button', { name: `${PLACE.name} 장소 신고` })).not.toBeInTheDocument())

    expect(screen.queryByText(W35)).not.toBeInTheDocument()
    expect(failedBand()).toBeNull()
    expect(reportPosts(seen)).toHaveLength(0)
  })

  it('복원 불가로 정한 뒤 상세가 다시 조회돼 신고 대상이 돼도 입력이 열리지 않고 W-35가 남는다', async () => {
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    server.use(http.get(`*/api/places/${PLACE_ID}`, () => HttpResponse.json({ ...PLACE, userSubmitted: false })))
    const { client } = await returnFromLogin()
    await screen.findByRole('button', { name: '로그아웃' })
    await screen.findByText(W35)
    expect(screen.queryByRole('button', { name: `${PLACE.name} 장소 신고` })).not.toBeInTheDocument()

    server.resetHandlers()
    await act(async () => {
      await client.invalidateQueries()
    })
    const reportButton = await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` })

    expect(reportButton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expect(screen.getByText(W35)).toBeInTheDocument()
    expect(restoredBand()).toBeNull()
  })
})

describe('fe-associate: 저장 쪽수 상한 (r4)', () => {
  it('내 리뷰 응답이 늦어도 저장 쪽수(1) 너머 page=1은 요청하지 않는다', async () => {
    seedMockReviews(othersReviews(1, 15))
    const user = await openPlaceSignedIn()
    await leaveFromReviewReport(user, 15)
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.get('*/api/members/me/reviews', async () => {
        await gate
        return HttpResponse.json({ items: [] })
      }),
    )
    const seen = recordRequests()
    await comeBack()
    await screen.findByRole('article', { name: '리뷰어15님의 리뷰' })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300))
    })
    expect(reviewPageRequests(seen, 1)).toHaveLength(0)

    release()
    await screen.findByText(W34)
    expect(reviewPageRequests(seen, 1)).toHaveLength(0)
  })
})

describe('fe-senior: 모바일 R-10 띠 ✕ 뒤 포커스(C1-R 지적 1)', () => {
  it('장소 404로 이름 없는 상세에서 R-10 띠 ✕를 누르면 포커스가 시트 머리 줄 [✕]로 간다', async () => {
    // 떠나기(머리 [로그인])는 데스크톱 폭에서 하고, 돌아올 때 모바일 폭으로 연다
    const user = await openPlaceSignedIn()
    await leaveFromPlaceReport401(user)
    resetMockCommunity()
    setViewportMatches((query) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)')
    // 모바일(C1b)은 [로그아웃]이 메뉴 서랍 안에만 있어 머리 대신 세션 상태로 돌아옴을 기다린다(선택자만, 표 밖)
    await returnFromLogin()
    await waitFor(() => expect(useSession.getState().status).toBe('signedIn'))

    const band = (await screen.findByText(W35)).closest('.notice-band') as HTMLElement
    expect(within(detailBox()).getByRole('alert')).toHaveTextContent('장소를 찾을 수 없어요.')
    expect(document.querySelector('.place-detail__close')).not.toBeInTheDocument()

    await user.click(within(band).getByRole('button', { name: '안내 닫기' }))
    expect(failedBand()).toBeNull()
    const head = document.querySelector('.sheet__head') as HTMLElement
    expect(within(head).getByRole('button', { name: '상세 닫기' })).toHaveFocus()
  })
})
