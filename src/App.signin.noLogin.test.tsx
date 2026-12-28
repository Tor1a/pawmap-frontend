import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStore } from './features/map/useMapStore'
import { NEARBY_FAILED } from './features/submission/copy'
import type { Place } from './shared/api'
import { expireMockSession, seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { PLACE_DEFAULTS } from './test/fixtures/places'
import { OTHER_MEMBER_ID, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { departures, resetDepartures } from './test/loginRoundTrip'
import { setMobileViewport } from './test/media'
import { failOnce } from './test/mockFailures'
import { server } from './test/server'
import { C01, C10, expireAndSubmit, fillForm, loseSessionElsewhere, nameInput, openSignedIn, providersOf, regainSession, toForm, toPick, type User } from './test/signinScenes'

// 문구 PR S-2 G-3(와 M-1 경계 "펼침 중 다른 띠 생김")(AC-F-R-10-8 경계): 403·409·네트워크(·400) 오류 띠에는 [로그인]이 없다. 401 띠에만 있다(AccountMenu 머리 [로그인]은 별개).
// 기존 ReportControl.test.tsx '거절·실패(R-07)'는 띠 글자만 보고 [로그인] 없음을 보지 않아 여기서 더한다.

vi.mock('./features/auth/loginUrl', async (importOriginal) =>
  (await import('./test/loginRoundTrip')).withRecordedNavigation(await importOriginal<typeof import('./features/auth/loginUrl')>()),
)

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

const PLACE: Place = {
  id: 900_301, name: '오류 띠 확인 카페', category: 'CAFE', lat: 37.5662, lng: 126.9781,
  allowedPets: ['DOG'], petDedicated: false, petPolicies: [], ...PLACE_DEFAULTS,
}

const placeForm = () => screen.getByRole('form', { name: '장소 신고 입력' })

async function openPlaceReport(user: User) {
  const list = await screen.findByRole('list', { name: '장소 목록' })
  await user.click(await within(list).findByRole('button', { name: new RegExp(PLACE.name) }))
  await screen.findByRole('heading', { level: 2, name: PLACE.name })
  await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
  await user.click(within(placeForm()).getByRole('radio', { name: '동반 불가' }))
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

describe.each([
  ['데스크톱', () => {}],
  ['모바일(C1)', () => setMobileViewport()],
])('G-3 401이 아닌 오류 띠에는 [로그인]이 없다 — %s', (_label, setViewport) => {
  beforeEach(() => {
    setViewport()
  })

  it.each([
    [403, '내가 제보한 장소는 신고할 수 없어요.'],
    [409, '이미 신고한 장소예요.'],
    [400, '신고하지 못했어요. 잠시 후 다시 시도해 주세요.'],
    ['network', '신고하지 못했어요. 잠시 후 다시 시도해 주세요.'],
  ] as const)('신고 보내기 %s 오류 띠: [로그인]이 없고 로그인 페이지로도 가지 않는다 (E8 대비)', async (failure, message) => {
    const { user } = await openSignedIn()
    await openPlaceReport(user)
    failOnce('post', '/api/reports', failure)
    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))

    const band = (await within(placeForm()).findByText(message)).closest('.notice-band') as HTMLElement
    expect(band).toHaveClass('notice-band--error')
    expect(within(band).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(within(placeForm()).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(departures).toHaveLength(0)
  })

  it.each([400, 403, 409, 'network'] as const)('제보 등록 %s 오류 띠: [로그인]이 없다 (E4 대비)', async (failure) => {
    const { user } = await openSignedIn()
    await toForm(user)
    await fillForm(user)
    failOnce('post', '/api/place-submissions', failure)
    await user.click(screen.getByRole('button', { name: '제보 등록' }))

    // 오류 띠는 [제보 등록] 줄 바로 앞에 놓인다.
    const submit = screen.getByRole('button', { name: '제보 등록' })
    const actions = submit.closest('.review-form__actions') as HTMLElement
    const band = await waitForBandBefore(actions)
    expect(band).toHaveClass('notice-band--error')
    expect(within(band).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(departures).toHaveLength(0)
  })

  // 추가 리뷰 4: 근처 조회(E5 NearbyStep)는 별도 분기다. 400·403·네트워크는 [다시 시도] 띠이고 [로그인]이 없다.
  it.each([400, 403, 'network'] as const)('근처 조회 %s 오류 띠: [다시 시도]만 있고 [로그인]이 없다 (E5 대비)', async (failure) => {
    const { user } = await openSignedIn()
    await toPick(user)
    failOnce('get', '/api/place-submissions/nearby', failure)
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))

    const band = (await screen.findByText(NEARBY_FAILED)).closest('.notice-band') as HTMLElement
    expect(band).toHaveClass('notice-band--error')
    expect(within(band).getByRole('button', { name: '다시 시도' })).toBeInTheDocument()
    expect(within(band).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(screen.queryByText(C10)).not.toBeInTheDocument()
    expect(departures).toHaveLength(0)
  })

  it('근처 조회 401 띠(대조): C-10 띠에는 [로그인]이 있고 [다시 시도]가 없다 (E5)', async () => {
    const { user } = await openSignedIn()
    await toPick(user)
    expireMockSession()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))

    const band = (await screen.findByText(C10)).closest('.notice-band') as HTMLElement
    expect(band).toHaveClass('notice-band--error')
    expect(within(band).getByRole('button', { name: '로그인' })).toBeInTheDocument()
    expect(within(band).queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument()
    expect(screen.queryByText(NEARBY_FAILED)).not.toBeInTheDocument()
    expect(departures).toHaveLength(0)
  })
})

async function waitForBandBefore(actions: HTMLElement) {
  return waitFor(() => {
    const band = actions.previousElementSibling as HTMLElement | null
    if (!band?.classList.contains('notice-band')) throw new Error('오류 띠가 아직 없습니다.')
    return band
  })
}

// M-1: 설계 v2 3.3절 S-2 경계 "펼침 중 다른 띠 생김". 띠 안 [로그인]을 펼친 채 다른 띠가 생기면 새 띠가 포커스를 받고,
// 새 띠의 [로그인]은 접힌 채이며, 로그인 페이지로는 가지 않는다(띠가 key로 다시 마운트됨).
describe('M-1 펼친 채 다른 띠가 생김 — 데스크톱', () => {
  it('E4 C-10 띠를 펼친 채 [제보 등록]을 다시 누르면 C-10 띠가 E3 C-01 띠로 바뀌고 포커스는 띠, [로그인]은 접힘, 떠나기 0건', async () => {
    const { user } = await openSignedIn()
    await toForm(user)
    await fillForm(user)
    await expireAndSubmit(user)
    const lostBand = (await screen.findByText(C10)).closest('.notice-band') as HTMLElement
    const lostLogin = within(lostBand).getByRole('button', { name: '로그인' })
    await user.click(lostLogin)
    expect(lostLogin).toHaveAttribute('aria-expanded', 'true')
    expect(providersOf(lostLogin)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '제보 등록' }))

    // 세션이 풀렸으므로 단계 맨 위(E2)에도 같은 C-01 띠가 있다. [제보 등록] 앞의 띠(E3)가 새로 생긴 띠다.
    const next = (await screen.findAllByText(C01))
      .map((p) => p.closest('.notice-band') as HTMLElement)
      .find((b) => b.nextElementSibling?.classList.contains('review-form__actions')) as HTMLElement
    expect(next).toBeTruthy()
    expect(screen.queryByText(C10)).not.toBeInTheDocument()
    expect(next).toHaveFocus()
    const nextLogin = within(next).getByRole('button', { name: '로그인' })
    expect(nextLogin).toHaveAttribute('aria-expanded', 'false')
    expect(nextLogin).not.toHaveAttribute('aria-controls')
    expect(departures).toHaveLength(0)
  })

  it('E2 C-01 띠를 펼친 채 [제보 등록]을 누르면 E3 C-01 띠가 생기고 포커스는 그 띠, 그 [로그인]은 접힘, 떠나기 0건', async () => {
    const { user } = await openSignedIn()
    await toForm(user)
    await fillForm(user)
    await loseSessionElsewhere()
    const top = (await screen.findByText(C01)).closest('.notice-band') as HTMLElement
    const topLogin = within(top).getByRole('button', { name: '로그인' })
    await user.click(topLogin)
    expect(topLogin).toHaveAttribute('aria-expanded', 'true')

    await user.click(screen.getByRole('button', { name: '제보 등록' }))

    const bands = (await screen.findAllByText(C01)).map((p) => p.closest('.notice-band') as HTMLElement)
    expect(bands).toHaveLength(2)
    const e3 = bands.find((b) => b.nextElementSibling?.classList.contains('review-form__actions')) as HTMLElement
    expect(e3).toBeTruthy()
    expect(e3).toHaveFocus()
    expect(within(e3).getByRole('button', { name: '로그인' })).toHaveAttribute('aria-expanded', 'false')
    // 이미 펼쳐 둔 E2 띠는 그대로 남고 펼침도 유지된다(띠가 사라지지 않음, B-3).
    expect(top).toBeInTheDocument()
    expect(topLogin).toHaveAttribute('aria-expanded', 'true')
    expect(departures).toHaveLength(0)
  })
})

// 추가 리뷰 1(S-X1): 양식 단계에서 이 탭의 세션이 돌아오면 로그인 안내 띠(E3 C-01·E4 C-10)를 거둔다.
// 포커스 위치는 B-F1에서 정하므로 단언하지 않는다(X-6).
describe.each([
  ['데스크톱', () => {}],
  ['모바일(C1)', () => setMobileViewport()],
])('S-X1 양식 단계에서 세션이 돌아오면 로그인 안내 띠를 거둔다 — %s', (_label, setViewport) => {
  beforeEach(() => {
    setViewport()
  })

  it('T-5 E4 C-10 띠의 제공자 줄을 펼친 채 세션이 돌아오면 띠·제공자 줄이 사라지고 입력은 그대로, 떠나기 0건, 다시 등록하면 보내진다', async () => {
    const { user } = await openSignedIn()
    await toForm(user)
    await fillForm(user)
    await expireAndSubmit(user)
    const band = (await screen.findByText(C10)).closest('.notice-band') as HTMLElement
    const login = within(band).getByRole('button', { name: '로그인' })
    await user.click(login)
    const providers = providersOf(login)

    await regainSession()

    await waitFor(() => expect(screen.queryByText(C10)).not.toBeInTheDocument())
    expect(providers).not.toBeInTheDocument()
    const form = document.querySelector('.submission-form') as HTMLElement
    expect(within(form).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(within(form).queryByRole('group', { name: '로그인 방법' })).not.toBeInTheDocument()
    expect(nameInput()).toHaveValue('입구 확인 카페')
    expect(departures).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: '제보 등록' }))
    expect(await screen.findByRole('heading', { level: 2, name: '입구 확인 카페' })).toBeInTheDocument()
    expect(departures).toHaveLength(0)
  })

  it('T-6 E3: 세션이 풀린 뒤 [제보 등록]으로 C-01 띠가 두 개(E2·E3) 뜬 다음 세션이 돌아오면 C-01이 0개, 제보 영역 안 [로그인] 0개, 떠나기 0건', async () => {
    const { user } = await openSignedIn()
    await toForm(user)
    await fillForm(user)
    await loseSessionElsewhere()
    await user.click(screen.getByRole('button', { name: '제보 등록' }))
    expect(await screen.findAllByText(C01)).toHaveLength(2)

    await regainSession()

    await waitFor(() => expect(screen.queryAllByText(C01)).toHaveLength(0))
    const panel = document.querySelector('.submission-step') as HTMLElement
    expect(within(panel).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(nameInput()).toHaveValue('입구 확인 카페')
    expect(departures).toHaveLength(0)
  })
})
