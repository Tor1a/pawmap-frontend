import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStore } from './features/map/useMapStore'
import { postApiAuthProviderLogin, useSession, type Place } from './shared/api'
import { getApiPlaceSubmissionsNearby } from './shared/api/generated/pawmap'
import { expireMockSession, problem, seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { LOGIN_DRAFT_KEY } from './shared/lib/loginDraft'
import { PLACE_DEFAULTS } from './test/fixtures/places'
import { OTHER_MEMBER_ID, SUBMISSION_CENTER, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { departures, lastDeparture, reopen, resetDepartures, returnFromLogin, type Departure } from './test/loginRoundTrip'
import { setMobileViewport } from './test/media'
import { server } from './test/server'

// 문구 PR: 모든 로그인 입구(E1~E9, 머리 (ㄹ))가 같은 경로(loginDraft.onLogin → 초안 저장 → startLogin)를 타는지 본다(설계안 v2 1.3절).
// 한 장면 안에서 입구 [로그인]과 머리 [로그인]으로 차례로 떠나 본다. 페이지 이동은 기록만 하므로 화면은 그대로 남는다.
// 저장 여부는 입구가 아니라 누른 순간의 상태가 정한다(L-1). 아래 "기대"는 그 장면의 결과다.

vi.mock('./features/auth/loginUrl', async (importOriginal) =>
  (await import('./test/loginRoundTrip')).withRecordedNavigation(await importOriginal<typeof import('./features/auth/loginUrl')>()),
)

// 카카오맵 SDK 대역. 마운트되면 지도 준비 완료로 둔다.
vi.mock('./features/map/KakaoMap', async () => {
  const { useEffect } = await import('react')
  const { useMapStore: store } = await import('./features/map/useMapStore')
  return {
    KakaoMap: () => {
      useEffect(() => store.getState().setMapStatus('ready'), [])
      return <div data-testid="map" />
    },
  }
})

const PLACE_ID = 900_201
const PLACE: Place = {
  id: PLACE_ID, name: '입구 확인 카페', category: 'CAFE', lat: 37.5662, lng: 126.9781,
  allowedPets: ['DOG'], petDedicated: false, petPolicies: [], ...PLACE_DEFAULTS,
}
const C01 = '제보하려면 로그인해 주세요.'
const C02 = '신고하려면 로그인해 주세요.'
const C10 = '로그인이 풀렸어요. 다시 로그인해 주세요.'
const REVIEW_HINT = '리뷰를 쓰려면 로그인해 주세요.'

type User = ReturnType<typeof userEvent.setup>
type Kind = 'submission' | 'report' | null

// ── 도우미 ──

function recordRequests() {
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url)
    seen.push(`${request.method} ${url.pathname}${url.search}`)
  })
  return seen
}

async function rememberSignIn() {
  const res = await postApiAuthProviderLogin('kakao', { code: 'seed', redirectUri: 'http://localhost/auth/callback/kakao' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
}

const headAccount = () => document.querySelector('.account') as HTMLElement
const entry = () => screen.getAllByRole('button', { name: '장소 제보' })[0]
const bandOf = (text: string) => screen.getByText(text).closest('.notice-band') as HTMLElement
const placeForm = () => screen.getByRole('form', { name: '장소 신고 입력' })

async function openMap({ signedIn }: { signedIn: boolean }) {
  if (signedIn) await rememberSignIn()
  await reopen('/')
  await waitFor(() => within(headAccount()).getByRole('button', { name: signedIn ? '로그아웃' : '로그인' }))
  act(() => useMapStore.setState({ center: { ...SUBMISSION_CENTER }, focusCenter: { ...SUBMISSION_CENTER }, explored: true }))
  await waitFor(() => expect(entry()).toBeEnabled())
  return userEvent.setup()
}

async function openPlace(user: User) {
  const list = await screen.findByRole('list', { name: '장소 목록' })
  await user.click(await within(list).findByRole('button', { name: new RegExp(PLACE.name) }))
  await screen.findByRole('heading', { level: 2, name: PLACE.name })
}

async function toPick(user: User) {
  await user.click(entry())
  await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
}

async function toForm(user: User) {
  await toPick(user)
  await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
  await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
  await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
}

async function fillForm(user: User) {
  await user.type(screen.getByRole('textbox', { name: '장소 이름' }), '입구 확인 카페 2')
  await user.click(screen.getByRole('radio', { name: '카페' }))
  await user.click(screen.getByRole('checkbox', { name: '강아지' }))
  await user.click(screen.getByRole('checkbox', { name: '소형' }))
  await user.click(screen.getByRole('radio', { name: '실내까지' }))
  await user.click(screen.getByRole('radio', { name: '예' }))
}

async function openPlaceReport(user: User) {
  await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
  await user.click(within(placeForm()).getByRole('radio', { name: '동반 불가' }))
}

/** 다른 요청이 401이 되어 세션이 풀린다(리프레시도 실패). */
async function loseSessionElsewhere() {
  expireMockSession()
  await act(async () => {
    await getApiPlaceSubmissionsNearby({ lat: 37.5, lng: 127 }).catch(() => undefined)
  })
  expect(useSession.getState().status).toBe('signedOut')
}

/** [로그인] 바로 뒤에 펼쳐진 제공자 줄 */
function providersOf(login: HTMLElement) {
  const id = login.getAttribute('aria-controls')
  const group = id ? document.getElementById(id) : null
  if (!group) throw new Error('제공자 줄이 펼쳐지지 않았습니다.')
  return group
}

/** [로그인] → [카카오로 로그인]. 기록된 떠남을 돌려준다. */
async function leaveThrough(user: User, login: HTMLElement) {
  if (login.getAttribute('aria-expanded') !== 'true') await user.click(login)
  const before = departures.length
  await user.click(within(providersOf(login)).getByRole('button', { name: '카카오로 로그인' }))
  expect(departures).toHaveLength(before + 1)
  return lastDeparture()
}

/** 떠남을 비교할 수 있게 줄인다: 주소는 state 앞까지, 봉투는 저장 시각을 뺀다. */
function summary(departure: Departure) {
  const url = departure.url.replace(/state=[^&]*/, 'state=*')
  if (departure.draft === null) return { url, draft: null }
  const { savedAt, ...rest } = JSON.parse(departure.draft) as { savedAt: number }
  expect(typeof savedAt).toBe('number')
  return { url, draft: rest }
}

const kindOf = (departure: Departure): Kind => (departure.draft === null ? null : (JSON.parse(departure.draft) as { kind: Kind }).kind)

type Scene = {
  /** 남아 있어야 하는 띠(리뷰 안내는 안내 문단) */
  band: HTMLElement
  /** 그 자리의 [로그인] */
  login: HTMLElement
}

/**
 * 입구 [로그인]을 펼쳐 요청 0건·띠 남음을 보고, 그 입구로 떠난 뒤 머리 [로그인]으로도 떠나 둘이 같은지 본다.
 * 돌려주는 값은 입구로 떠난 기록이다.
 */
async function expectSamePath(user: User, scene: Scene, expected: Kind, headLoginExpected = true) {
  const { band, login } = scene
  expect(login).toHaveAttribute('aria-expanded', 'false')
  expect(login).not.toHaveAttribute('aria-controls')
  expect(login.getAttribute('aria-describedby')).toBeTruthy()

  // 펼칠 때까지 요청 0건, 로그인 페이지로 가지 않음, 띠가 남음(B-3)
  const seen = recordRequests()
  const before = departures.length
  await user.click(login)
  expect(seen).toEqual([])
  expect(departures).toHaveLength(before)
  expect(providersOf(login)).toHaveAccessibleName('로그인 방법')
  expect(band).toBeInTheDocument()
  server.events.removeAllListeners()

  const fromEntry = await leaveThrough(user, login)
  expect(fromEntry.url).toMatch(/^\/auth\/callback\/kakao\?code=mock&state=/)
  expect(kindOf(fromEntry)).toBe(expected)
  expect(band).toBeInTheDocument()

  // (ㄹ) 머리 [로그인]으로 같은 상태에서 떠나면 같은 기록이 남는다.
  // 모바일(C1)의 상세·위치 고르기 머리에는 [로그인]이 없다(임시 줄이 없음). 그 장면은 데스크톱 행이 대조를 맡는다.
  const account = document.querySelector<HTMLElement>('.account')
  if (headLoginExpected) {
    const fromHead = await leaveThrough(user, within(account as HTMLElement).getByRole('button', { name: '로그인' }))
    expect(summary(fromHead)).toEqual(summary(fromEntry))
  } else {
    expect(account).toBeNull()
  }
  return fromEntry
}

beforeEach(() => {
  resetDepartures()
  useMapStore.setState(useMapStore.getInitialState(), true)
  seedMockSubmittedPlace(PLACE, 99)
  for (const place of TEST_SUBMITTED_PLACES) seedMockSubmittedPlace(place, OTHER_MEMBER_ID)
})

afterEach(() => {
  server.events.removeAllListeners()
  window.history.replaceState(null, '', '/')
})

// 세 번째 값: 상세가 열린 화면 머리에 [로그인]이 있는지. 모바일(C1)은 상세 머리가 [목록으로]·[✕]뿐이다.
describe.each([
  ['데스크톱', () => {}, true],
  ['모바일(C1)', () => setMobileViewport(), false],
])('문구 PR 로그인 입구 행렬 — %s', (_label, setViewport, headInDetail) => {
  beforeEach(() => {
    setViewport()
  })

  it('E1 S-02 띠: 제보 시작 전이라 저장본 없음', async () => {
    const user = await openMap({ signedIn: false })
    await user.click(entry())
    const band = bandOf(C01)
    await expectSamePath(user, { band, login: within(band).getByRole('button', { name: '로그인' }) }, null)
  })

  it('E2 제보 도중 C-01 띠(단계 맨 위): 제보 초안', async () => {
    const user = await openMap({ signedIn: true })
    await toPick(user)
    await loseSessionElsewhere()
    const band = bandOf(await screen.findByText(C01).then((p) => p.textContent ?? ''))
    await expectSamePath(user, { band, login: within(band).getByRole('button', { name: '로그인' }) }, 'submission')
  })

  it('E3 [제보 등록] 위 C-01 띠: 제보 초안', async () => {
    const user = await openMap({ signedIn: true })
    await toForm(user)
    await fillForm(user)
    await loseSessionElsewhere()
    await user.click(screen.getByRole('button', { name: '제보 등록' }))
    // 단계 맨 위 띠와 구별한다: [제보 등록] 줄 바로 앞의 띠
    const band = (await screen.findAllByText(C01))
      .map((p) => p.closest('.notice-band') as HTMLElement)
      .find((b) => b.nextElementSibling?.classList.contains('review-form__actions')) as HTMLElement
    expect(band).toBeTruthy()
    await expectSamePath(user, { band, login: within(band).getByRole('button', { name: '로그인' }) }, 'submission')
  })

  it('E4 S-15 401 띠: 제보 초안', async () => {
    const user = await openMap({ signedIn: true })
    await toForm(user)
    await fillForm(user)
    expireMockSession()
    await user.click(screen.getByRole('button', { name: '제보 등록' }))
    const band = bandOf(await screen.findByText(C10).then((p) => p.textContent ?? ''))
    expect(band).toHaveClass('notice-band--error')
    await expectSamePath(user, { band, login: within(band).getByRole('button', { name: '로그인' }) }, 'submission')
  })

  it('E5 S-07 근처 확인 401 띠: 제보 초안', async () => {
    const user = await openMap({ signedIn: true })
    await toPick(user)
    expireMockSession()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    const band = bandOf(await screen.findByText(C10).then((p) => p.textContent ?? ''))
    await expectSamePath(user, { band, login: within(band).getByRole('button', { name: '로그인' }) }, 'submission')
  })

  it('E6 R-01 신고 버튼 아래 C-02 띠: 입력이 열리지 않아 저장본 없음', async () => {
    const user = await openMap({ signedIn: false })
    await openPlace(user)
    await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    const band = bandOf(C02)
    await expectSamePath(user, { band, login: within(band).getByRole('button', { name: '로그인' }) }, null, headInDetail)
  })

  it('E7 R-02 입력 중 C-02 띠: 신고 초안', async () => {
    const user = await openMap({ signedIn: true })
    await openPlace(user)
    await openPlaceReport(user)
    await loseSessionElsewhere()
    const band = bandOf(await within(placeForm()).findByText(C02).then((p) => p.textContent ?? ''))
    expect(placeForm()).toContainElement(band)
    await expectSamePath(user, { band, login: within(band).getByRole('button', { name: '로그인' }) }, 'report', headInDetail)
  })

  it('E8 R-07 신고 401 띠: 신고 초안', async () => {
    const user = await openMap({ signedIn: true })
    await openPlace(user)
    await openPlaceReport(user)
    expireMockSession()
    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))
    const band = bandOf(await within(placeForm()).findByText(C10).then((p) => p.textContent ?? ''))
    await expectSamePath(user, { band, login: within(band).getByRole('button', { name: '로그인' }) }, 'report', headInDetail)
  })

  it('E9 리뷰 안내 옆: 리뷰는 초안 대상이 아니라 저장본 없음', async () => {
    const user = await openMap({ signedIn: false })
    await openPlace(user)
    const hint = await screen.findByText(REVIEW_HINT)
    const login = hint.nextElementSibling as HTMLElement
    expect(login).toHaveAccessibleName('로그인')
    expect(login).toHaveAccessibleDescription(REVIEW_HINT)
    await expectSamePath(user, { band: hint, login }, null, headInDetail)
  })

  it('E9 + 같은 상세에 열린 신고 입력(사유 있음): 신고 초안(L-1)', async () => {
    const user = await openMap({ signedIn: true })
    await openPlace(user)
    await openPlaceReport(user)
    await loseSessionElsewhere()
    const hint = await screen.findByText(REVIEW_HINT)
    await expectSamePath(user, { band: hint, login: hint.nextElementSibling as HTMLElement }, 'report', headInDetail)
  })

  it('리뷰 저장 401이면 폼이 사라지고 E9 안내 + [로그인]이 보이며, 그 [로그인]도 같은 경로를 탄다(C-1)', async () => {
    const user = await openMap({ signedIn: true })
    await openPlace(user)
    await user.click(await screen.findByRole('button', { name: '리뷰 쓰기' }))
    await user.click(screen.getByRole('checkbox', { name: '강아지' }))
    await user.click(screen.getByRole('checkbox', { name: '소형' }))
    await user.click(screen.getByRole('radio', { name: '실내까지' }))
    await user.click(screen.getByRole('radio', { name: '예' }))
    // 리뷰 저장 목업은 만료 세션을 보지 않으므로 401을 직접 주고, 리프레시도 실패하게 한다(최종 401).
    server.use(http.post(`*/api/places/${PLACE_ID}/reviews`, ({ request }) => problem(request, 401, '세션이 만료되었습니다.')))
    expireMockSession()
    await user.click(screen.getByRole('button', { name: '등록' }))

    const hint = await screen.findByText(REVIEW_HINT)
    expect(screen.queryByRole('button', { name: '등록' })).not.toBeInTheDocument()
    await expectSamePath(user, { band: hint, login: hint.nextElementSibling as HTMLElement }, null, headInDetail)
  })

  it.each([
    ['E1', async (user: User) => {
      await user.click(entry())
      return within(bandOf(C01)).getByRole('button', { name: '로그인' })
    }],
    ['E6', async (user: User) => {
      await openPlace(user)
      await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
      return within(bandOf(C02)).getByRole('button', { name: '로그인' })
    }],
  ])('%s(신고 입력이 닫힘)로 다녀오면 제보·신고가 저절로 열리지 않고 저장본도 없다', async (_entry, reach) => {
    const user = await openMap({ signedIn: false })
    const departure = await leaveThrough(user, await reach(user))
    expect(departure.draft).toBeNull()

    await returnFromLogin()
    await waitFor(() => within(headAccount()).getByRole('button', { name: '로그아웃' }))
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })
})

// C1b (ㄷ) 서랍 [로그인](MA-2): 서랍은 document.body에 포털하지만 공급자 안이라 같은 loginDraft.onLogin을 탄다.
// 입구로 떠난 뒤 같은 상태에서 서랍을 열어 다시 떠나면 같은 기록이 남는다. 서랍을 열어도 입구 띠는 그대로다(Q-5).
describe('C1b 서랍 [로그인] — 모바일', () => {
  beforeEach(() => setMobileViewport())

  it('E2 제보 도중 C-01 띠로 떠난 기록과 서랍 [로그인]으로 떠난 기록이 같다', async () => {
    const user = await openMap({ signedIn: true })
    await toPick(user)
    await loseSessionElsewhere()
    const band = bandOf(await screen.findByText(C01).then((p) => p.textContent ?? ''))
    const fromEntry = await leaveThrough(user, within(band).getByRole('button', { name: '로그인' }))
    expect(kindOf(fromEntry)).toBe('submission')

    await user.click(screen.getByRole('button', { name: '메뉴' }))
    const drawer = screen.getByRole('dialog', { name: '메뉴' })
    const fromDrawer = await leaveThrough(user, within(drawer).getByRole('button', { name: '로그인' }))
    expect(summary(fromDrawer)).toEqual(summary(fromEntry))
    expect(band).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toBeInTheDocument()
  })
})
