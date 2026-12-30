import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toSubmissionPayload } from './features/submission/submissionDraft'
import { useMapStore } from './features/map/useMapStore'
import { postApiAuthProviderLogin, useSession, type MemberSummary, type Place } from './shared/api'
import { getApiPlaceSubmissionsNearby } from './shared/api/generated/pawmap'
import { expireMockSession, MOCK_MEMBER, seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { LOGIN_DRAFT_KEY } from './shared/lib/loginDraft'
import { OTHER_MEMBER_ID, SUBMISSION_CENTER, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { departures, lastDeparture, reopen, resetDepartures, returnFromLogin } from './test/loginRoundTrip'
import { failOnce } from './test/mockFailures'
import { server } from './test/server'

// I-sub: 로그인 왕복 뒤 제보 초안 복원(F-S-23, 설계안 5.1절). 콜백 경유 재마운트(설계안 5.2절)로만 확인한다.
// fe-senior 구역(담당 S 행)과 fe-associate 구역(담당 A 행)을 describe로 나눈다. 이 파일의 앞쪽 도우미는 두 구역이 같이 쓴다.

// 떠나기: startLogin은 실제 코드로 돌리고 페이지 이동만 기록한다.
vi.mock('./features/auth/loginUrl', async (importOriginal) =>
  (await import('./test/loginRoundTrip')).withRecordedNavigation(await importOriginal<typeof import('./features/auth/loginUrl')>()),
)

// 초안 만들기에서 예외가 나는 경우(결재 C3)를 만들 수 있게 감싼다. 기본은 실제 함수다.
vi.mock('./features/submission/submissionDraft', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./features/submission/submissionDraft')>()
  return { ...actual, toSubmissionPayload: vi.fn(actual.toSubmissionPayload) }
})

// 카카오맵 SDK 대역. 제보가 넘기는 계약(centerPin, pinned)을 data 속성으로 드러내고, 마운트되면 지도 준비 완료로 둔다.
type MapProps = {
  places: { id: number }[]
  centerPin?: { label: string }
  pinned?: { position: { lat: number; lng: number }; label: string }
}
vi.mock('./features/map/KakaoMap', async () => {
  const { useEffect } = await import('react')
  const { useMapStore: store } = await import('./features/map/useMapStore')
  return {
    KakaoMap: ({ places, centerPin, pinned }: MapProps) => {
      useEffect(() => store.getState().setMapStatus('ready'), [])
      return (
        <div
          data-testid="map"
          data-center-pin={centerPin?.label ?? ''}
          data-pinned={pinned ? `${pinned.position.lat},${pinned.position.lng}` : ''}
        >{`markers:${places.map((p) => p.id).join(',')}`}</div>
      )
    },
  }
})

const W33 = '로그인 전에 쓰던 제보를 불러왔어요. 근처 장소를 다시 확인해 주세요.'
const W33_PICK = '로그인 전에 쓰던 제보를 불러왔어요.'
const C01 = "제보하려면 로그인해 주세요."
const C10 = '로그인이 풀렸어요. 다시 로그인해 주세요.'
const OTHER_MEMBER: MemberSummary = { id: 2, nickname: '다른 회원', role: 'USER' }

type User = ReturnType<typeof userEvent.setup>

// ── 도우미 ──

/** 요청을 메서드·경로(+검색어)로 모은다. */
function recordRequests() {
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url)
    seen.push(`${request.method} ${url.pathname}${url.search}`)
  })
  return seen
}
const nearbyRequests = (seen: string[]) => seen.filter((r) => r.startsWith('GET /api/place-submissions/nearby'))
const submissionPosts = (seen: string[]) => seen.filter((r) => r === 'POST /api/place-submissions')
const meRequests = (seen: string[]) => seen.filter((r) => r === 'GET /api/members/me')
const nearbyAt = (point: { lat: number; lng: number }) => `GET /api/place-submissions/nearby?lat=${point.lat}&lng=${point.lng}`

/** POST 본문을 모은다. */
function recordSubmitBodies() {
  const bodies: unknown[] = []
  server.events.on('request:start', async ({ request }) => {
    if (request.method === 'POST' && new URL(request.url).pathname === '/api/place-submissions') {
      bodies.push(await request.clone().json())
    }
  })
  return bodies
}

/** 응답을 붙잡아 둔다. 놓으면 기본 목업 응답이 간다. */
function hold(method: 'get' | 'post', path: string) {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http[method](
      `*${path}`,
      async () => {
        await gate
      },
      { once: true },
    ),
  )
  return () => act(() => release())
}

const entry = () => screen.getAllByRole('button', { name: '장소 제보' })[0]
const step = () => screen.getByRole('region', { name: '장소 제보' })
const stepBody = () => step().querySelector('.submission-step__body') as HTMLElement
const title = () => screen.getByRole('heading', { level: 2 })
const restoredBand = () => document.querySelector<HTMLElement>('.submission-step__restored')
const bandOf = (text: string) => screen.getByText(text).closest('.notice-band') as HTMLElement
const nameInput = () => screen.getByRole('textbox', { name: '장소 이름' })
const commentInput = () => screen.getByRole('textbox', { name: /한 줄 후기/ })

/** 리프레시 쿠키가 있는 상태(목업 서버가 로그인을 기억)로 만든다. 세션은 앱이 열릴 때 리프레시로 복구한다. */
async function rememberSignIn() {
  const res = await postApiAuthProviderLogin('kakao', { code: 'seed', redirectUri: 'http://localhost/auth/callback/kakao' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
}

/** 로그인이 살아 있는 채로 '/'를 새로 열고, 지도를 제보 장소 근처로 옮겨 둔다. */
async function openSignedIn(center: { lat: number; lng: number } = SUBMISSION_CENTER) {
  await rememberSignIn()
  await reopen('/')
  await screen.findByRole('button', { name: '로그아웃' })
  act(() => useMapStore.setState({ center: { ...center }, focusCenter: { ...center }, explored: true }))
  await waitFor(() => expect(entry()).toBeEnabled())
  return userEvent.setup()
}

async function toPick(user: User) {
  await user.click(entry())
  await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
}

async function toNearby(user: User) {
  await toPick(user)
  await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
}

async function toForm(user: User) {
  await toNearby(user)
  await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
  await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
}

/** 리뷰 다섯 항목을 모두 채운 입력 */
async function fillAll(user: User) {
  await user.type(nameInput(), '  왕복 테스트 카페  ')
  await user.click(screen.getByRole('radio', { name: '카페' }))
  await user.click(screen.getByRole('checkbox', { name: '강아지' }))
  await user.click(screen.getByRole('checkbox', { name: '고양이' }))
  await user.click(screen.getByRole('checkbox', { name: '소형' }))
  await user.click(screen.getByRole('radio', { name: '실내까지' }))
  await user.click(screen.getByRole('radio', { name: '예' }))
  await user.type(commentInput(), '  조용해요  ')
}

/** 입력이 fillAll과 같은지 본다. */
function expectFilledAll() {
  expect(nameInput()).toHaveValue('  왕복 테스트 카페  ')
  expect(screen.getByRole('radio', { name: '카페' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: '강아지' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: '고양이' })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: '소형' })).toBeChecked()
  expect(screen.getByRole('radio', { name: '실내까지' })).toBeChecked()
  expect(screen.getByRole('radio', { name: '예' })).toBeChecked()
  expect(commentInput()).toHaveValue('  조용해요  ')
}

/** 제보와 상관없는 다른 요청이 401이 되어 세션이 풀린다(리프레시도 실패). */
async function loseSessionElsewhere() {
  expireMockSession()
  await act(async () => {
    await getApiPlaceSubmissionsNearby({ lat: 37.5, lng: 127 }).catch(() => undefined)
  })
  expect(useSession.getState().status).toBe('signedOut')
}

/** 머리 '로그인' → [카카오로 로그인]. 대역 navigate가 기록한 떠남을 돌려준다. */
async function leaveForLogin(user: User) {
  // 띠 [로그인]과 함께 보일 수 있어 머리(AccountMenu) 안으로 좁힌다(문구 PR 1.5 (나), 선택자만)
  await user.click(within(document.querySelector('.account') as HTMLElement).getByRole('button', { name: '로그인' }))
  await user.click(screen.getByRole('button', { name: '카카오로 로그인' }))
  return lastDeparture()
}

/** 콜백으로 돌아와 지도가 다시 열릴 때까지 기다린다. */
async function comeBack() {
  await returnFromLogin()
  await screen.findByRole('button', { name: '로그아웃' })
}

/** 다음 로그인과 회원 조회가 다른 회원을 돌려주게 한다. */
function asOtherMember() {
  server.use(
    http.get('*/api/members/me', () => Response.json(OTHER_MEMBER)),
  )
}

/** 3단계에서 전송이 401로 끝나 로그인하러 떠난다(AC-F-S-23-1의 앞부분). */
async function leaveFromSubmit401(user: User) {
  await toForm(user)
  await fillAll(user)
  expireMockSession()
  await user.click(screen.getByRole('button', { name: '제보 등록' }))
  await screen.findByText(C10)
  return leaveForLogin(user)
}

beforeEach(() => {
  resetDepartures()
  for (const place of TEST_SUBMITTED_PLACES) seedMockSubmittedPlace(place, OTHER_MEMBER_ID)
})

afterEach(() => {
  server.events.removeAllListeners()
  // mockReset은 vi.fn(actual)에 넘긴 원래 구현으로 되돌리고 호출 기록과 남은 mockImplementationOnce 대기열도 비운다.
  vi.mocked(toSubmissionPayload).mockReset()
  window.history.replaceState(null, '', '/')
})

// ════════════════════════════════════════════════════════════════════
// fe-senior 구역(담당 S): AC-F-S-23-1~6·8·12·13·22·23·25, C4 Q6, C3, StrictMode, 띠 자리·포커스(Q10 a·b·c)
// ════════════════════════════════════════════════════════════════════

describe('fe-senior: 제보 복원(S-16) 기본 경로', () => {
  it('전송 401 → 로그인 왕복 → 2단계로 돌아와 같은 좌표로 근처 조회 1건, W-33 띠에 포커스. StrictMode에서도 판단 1회·회원 조회 1건 (AC-F-S-23-1)', async () => {
    const user = await openSignedIn()
    const departure = await leaveFromSubmit401(user)
    expect(departure.url).toMatch(/^\/auth\/callback\/kakao\?code=mock&state=/)

    const seen = recordRequests()
    await comeBack()

    const band = bandOf(await screen.findByText(W33).then((p) => p.textContent ?? ''))
    expect(screen.getByRole('heading', { level: 2, name: '근처 장소 확인' })).toBeInTheDocument()
    expect(band).toHaveClass('notice-band--info')
    expect(band).toHaveFocus()
    // 동작 버튼 없이 ✕만 있다.
    expect(within(band).getAllByRole('button')).toHaveLength(1)
    expect(within(band).getByRole('button', { name: '안내 닫기' })).toBeInTheDocument()
    // 지도는 근처 확인 핀이 있는 곳(저장한 좌표)을 보인다.
    expect(useMapStore.getState().center).toEqual(SUBMISSION_CENTER)
    expect(screen.getByTestId('map')).toHaveAttribute('data-pinned', `${SUBMISSION_CENTER.lat},${SUBMISSION_CENTER.lng}`)

    await screen.findByRole('list', { name: '근처 장소' })
    expect(nearbyRequests(seen)).toEqual([nearbyAt(SUBMISSION_CENTER)])
    expect(meRequests(seen)).toHaveLength(1)
    // 판단이 끝나면 저장본은 없다(한 번 꺼내 쓰기).
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })

  it('[여기에 없어요] 뒤 이름·카테고리·리뷰 다섯 항목이 나가기 전과 같고 오류 표시가 없다 (AC-F-S-23-2)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await comeBack()
    await screen.findByText(W33)

    await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expectFilledAll()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(C10)).not.toBeInTheDocument()
    expect(screen.queryByText(/확인 필요/)).not.toBeInTheDocument()
  })

  it('되살리기만으로는 POST가 0건이고, [제보 등록]을 누르면 같은 좌표·값으로 1건 나간다 (AC-F-S-23-3)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const seen = recordRequests()
    const bodies = recordSubmitBodies()
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })
    expect(submissionPosts(seen)).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await user.click(await screen.findByRole('button', { name: '제보 등록' }))
    await waitFor(() => expect(submissionPosts(seen)).toHaveLength(1))
    expect(bodies[0]).toEqual({
      name: '왕복 테스트 카페',
      category: 'CAFE',
      lat: SUBMISSION_CENTER.lat,
      lng: SUBMISSION_CENTER.lng,
      review: { pets: ['DOG', 'CAT'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '조용해요' },
    })
  })

  it('다녀오는 사이 근처에 장소가 생기면 새 목록을 보이고, [여기에 없어요] 전에는 입력 단계가 없다 (AC-F-S-23-4)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const NEW_PLACE: Place = { ...TEST_SUBMITTED_PLACES[0], id: 9200, name: '그사이 생긴 카페', lat: 37.5701, lng: 126.982 }
    seedMockSubmittedPlace(NEW_PLACE, OTHER_MEMBER_ID)
    await comeBack()
    await screen.findByText(W33)

    const list = await screen.findByRole('list', { name: '근처 장소' })
    expect(within(list).getByText('그사이 생긴 카페')).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '장소 이름' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '제보 등록' })).not.toBeInTheDocument()
  })

  it('401 응답 없이 다른 요청 401로 C-01이 뜬 상태에서 떠나도 1·2와 같다 (AC-F-S-23-5)', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await fillAll(user)
    await loseSessionElsewhere()
    await screen.findByText(C01)
    const seen = recordRequests()
    await leaveForLogin(user)

    await comeBack()
    expect(await screen.findByText(W33)).toBeInTheDocument()
    await screen.findByRole('list', { name: '근처 장소' })
    expect(nearbyRequests(seen)).toEqual([nearbyAt(SUBMISSION_CENTER)])
    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expectFilledAll()
  })
})

describe('fe-senior: 1단계(S-03)에서 떠난 경우 (AC-F-S-23-6)', () => {
  const PIN = { lat: 37.5712, lng: 126.9833 }

  it.each([
    ['위치 고르기(S-03)', false],
    ['S-03에서 부른 중단 확인(S-14)', true],
  ])('%s에서 떠나면 S-03으로 돌아오고, 지도 중심은 떠날 때의 핀, 근처 조회 0건, 띠는 앞 문장만', async (_label, confirming) => {
    const user = await openSignedIn()
    // 입력을 쓴 뒤 [위치 바꾸기]로 1단계에 와서 지도를 옮긴다.
    await toForm(user)
    await user.type(nameInput(), '핀 테스트')
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    act(() => useMapStore.getState().setCenter({ ...PIN }))
    if (confirming) {
      await user.click(screen.getByRole('button', { name: '그만두기' }))
      expect(await screen.findByText('입력한 내용을 버릴까요?')).toBeInTheDocument()
    }
    await loseSessionElsewhere()
    await leaveForLogin(user)

    const seen = recordRequests()
    await comeBack()
    const text = await screen.findByText(W33_PICK)
    expect(text.textContent).toBe(W33_PICK)
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toBeInTheDocument()
    expect(bandOf(W33_PICK)).toHaveFocus()
    expect(useMapStore.getState().center).toEqual(PIN)
    expect(screen.getByTestId('map')).toHaveAttribute('data-center-pin', '제보 위치')
    // 중단 확인 상자 자체는 되살리지 않는다.
    expect(screen.queryByText('입력한 내용을 버릴까요?')).not.toBeInTheDocument()
    // 응답을 기다릴 시간을 둔 뒤에도 근처 조회는 0건이다.
    await screen.findByRole('list', { name: '장소 목록', hidden: true })
    expect(nearbyRequests(seen)).toHaveLength(0)

    // [이 위치로 정하기]는 저장한 핀을 쓴다.
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByRole('heading', { level: 2, name: '근처 장소 확인' })
    await waitFor(() => expect(nearbyRequests(seen)).toEqual([nearbyAt(PIN)]))
  })
})

describe('fe-senior: 복원하지 않는 경우', () => {
  it('다른 회원으로 돌아오면 제보 화면·띠가 없고 저장본도 없다. 처음 회원으로 다시 왕복해도 복원되지 않는다 (AC-F-S-23-8)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    asOtherMember()
    const seen = recordRequests()
    await comeBack()
    await waitFor(() => expect(meRequests(seen)).toHaveLength(1))
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(screen.queryByText(W33_PICK)).not.toBeInTheDocument()

    // 처음 회원으로 다시 왕복한다(로그아웃 → 로그인).
    server.resetHandlers()
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    await leaveForLogin(user)
    expect(lastDeparture().draft).toBeNull()
    await comeBack()
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it('복원한 뒤 새로 열면(리프레시로 로그인 유지) 다시 복원되지 않는다 (AC-F-S-23-12)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await comeBack()
    await screen.findByText(W33)

    await reopen(window.location.pathname)
    await screen.findByRole('button', { name: '로그아웃' })
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it('S-00(제보 중 아님)에서 왕복하면 제보 화면이 없고, 돌아갈 경로 그대로, 저장소에 초안 키가 없다 (AC-F-S-23-13)', async () => {
    await rememberSignIn()
    await reopen('/?q=1')
    await screen.findByRole('button', { name: '로그아웃' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    const departure = await leaveForLogin(user)
    expect(departure.draft).toBeNull()

    await comeBack()
    await screen.findByText('목업 회원')
    expect(window.location.pathname + window.location.search).toBe('/?q=1')
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })

  it('회원 응답 전에 진입점을 누르면 저장본을 지우고 복원하지 않는다. 사용자가 연 위치 고르기가 그대로다 (C4 Q6)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const releaseMe = hold('get', '/api/members/me')
    await comeBack()
    await waitFor(() => expect(entry()).toBeEnabled())
    // 판단 전에는 띠도 초안도 없다(S-16 "로딩").
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()

    await user.click(entry())
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    const pinBefore = { ...useMapStore.getState().center }
    await releaseMe()
    await screen.findByText('목업 회원')

    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(screen.queryByText(W33_PICK)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toBeInTheDocument()
    expect(screen.queryByDisplayValue('  왕복 테스트 카페  ')).not.toBeInTheDocument()
    // 사용자가 보던 지도(핀)도 저장한 좌표로 옮겨지지 않는다.
    expect(useMapStore.getState().center).toEqual(pinBefore)
  })

  it('회원 응답 전에 장소를 열면 저장본을 지우고 복원하지 않는다. 사용자가 연 상세가 그대로다 (C4 Q6)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const releaseMe = hold('get', '/api/members/me')
    await comeBack()
    act(() => useMapStore.setState({ center: { ...SUBMISSION_CENTER }, focusCenter: { ...SUBMISSION_CENTER }, explored: true }))
    const list = await screen.findByRole('list', { name: '장소 목록' })
    await user.click(await within(list).findByRole('button', { name: /테스트 제보 카페/ }))
    await screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })
    await releaseMe()
    await screen.findByText('목업 회원')

    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '테스트 제보 카페' })).toBeInTheDocument()
  })
})

describe('fe-senior: 판단은 이 페이지에서 한 번 (설계안 1.5절, #1R 지적 1)', () => {
  it('판단(저장본 없음)을 마친 뒤 같은 페이지에서 다시 로그인되어 회원 응답이 와도 다시 판단하지 않는다. 새로 저장한 초안이 남는다', async () => {
    const user = await openSignedIn()
    await toPick(user)
    await loseSessionElsewhere()
    const departure = await leaveForLogin(user)
    expect(departure.draft).not.toBeNull()

    // 대역 navigate라 페이지를 떠나지 않는다. 같은 페이지에서 다시 signedIn이 되고 R7이 회원 정보를 다시 받는다.
    const seen = recordRequests()
    const res = await postApiAuthProviderLogin('kakao', { code: 'again', redirectUri: 'http://localhost/auth/callback/kakao' })
    if (res.status !== 200) throw new Error('목업 로그인 실패')
    act(() => useSession.getState().signIn(res.data.accessToken))
    await waitFor(() => expect(meRequests(seen)).toHaveLength(1))
    await screen.findByText('목업 회원')
    // 응답 뒤 이펙트가 돌 시간을 둔다.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100))
    })
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBe(departure.draft)
    expect(screen.getByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toBeInTheDocument()
  })
})

describe('fe-senior: 저장 시점', () => {
  it('대역 navigate가 불린 순간 저장소에 초안이 이미 있다(이동 전에 동기 저장) (AC-F-S-23-22)', async () => {
    const user = await openSignedIn()
    const departure = await leaveFromSubmit401(user)
    expect(departure.draft).not.toBeNull()
    const saved = JSON.parse(departure.draft as string)
    expect(saved).toMatchObject({ v: 1, kind: 'submission', memberId: MOCK_MEMBER.id })
    expect(saved.payload).toMatchObject({ stage: 'nearby', lat: SUBMISSION_CENTER.lat, lng: SUBMISSION_CENTER.lng, name: '  왕복 테스트 카페  ' })
  })

  it('유효한 저장본이 있는 채로 S-00에서 로그인을 시작하면 저장본이 바뀌지 않고(바이트 비교) 돌아오면 복원된다 (AC-F-S-23-25)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const before = sessionStorage.getItem(LOGIN_DRAFT_KEY)
    expect(before).not.toBeNull()

    // 로그인을 취소하고 지도로 돌아와(비로그인) S-00에서 다시 로그인을 시작한다.
    await reopen(`/auth/callback/kakao?error=access_denied&state=${new URL(lastDeparture().url, 'http://localhost').searchParams.get('state')}`)
    await screen.findByText('로그인을 취소했어요.')
    expireMockSession()
    await reopen('/')
    await screen.findByRole('button', { name: '로그인' })
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    const s00 = userEvent.setup()
    await leaveForLogin(s00)
    expect(lastDeparture().draft).toBe(before)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBe(before)

    await comeBack()
    expect(await screen.findByText(W33)).toBeInTheDocument()
  })

  it('초안을 만들다 예외가 나도 로그인은 진행된다(navigate 호출), 오류 표시가 없고 저장본도 없다 (결재 C3)', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await fillAll(user)
    await loseSessionElsewhere()
    vi.mocked(toSubmissionPayload).mockImplementationOnce(() => {
      throw new Error('초안 만들기 실패(테스트)')
    })

    const before = departures.length
    await leaveForLogin(user)
    expect(departures).toHaveLength(before + 1)
    expect(lastDeparture().url).toMatch(/^\/auth\/callback\/kakao\?/)
    expect(lastDeparture().draft).toBeNull()
    expect(vi.mocked(toSubmissionPayload)).toHaveBeenCalledTimes(1)
  })
})

describe('fe-senior: 복원 띠 자리·포커스·사라지는 때', () => {
  it('띠는 본문 맨 위에 있고 공용 status 영역보다 위다. 다시 비로그인이 되면 C-01이 띠 아래에 붙는다 (S-16 띠 자리·띠 두 개)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })

    const band = restoredBand() as HTMLElement
    expect(stepBody().firstElementChild).toBe(band)
    const status = within(stepBody()).getAllByRole('status').filter((el) => el !== band)[0]
    expect(band.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    await loseSessionElsewhere()
    const c01 = bandOf(C01)
    expect(stepBody().firstElementChild).toBe(band)
    expect(band.nextElementSibling).toBe(c01)
  })

  it('좁은 화면 S-03: 띠는 막대 배치(layout--picking) 안에서 W-08 앞에 있고, 자리 클래스를 단다 (N-06, 설계 2.3)', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await user.type(nameInput(), '좁은 화면')
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    await loseSessionElsewhere()
    await leaveForLogin(user)
    await comeBack()
    await screen.findByText(W33_PICK)

    const band = restoredBand() as HTMLElement
    expect(document.querySelector('.layout')).toHaveClass('layout--picking')
    expect(band).toHaveClass('submission-step__restored')
    expect(band.closest('.submission-step--pick')).not.toBeNull()
    const guide = screen.getByText('지도를 움직여 핀 끝을 제보할 장소에 맞춰 주세요.')
    expect(band.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('S-04 → S-05/06으로 바뀌면 포커스는 단계 이름으로 가고 띠는 같은 요소로 남는다 (디자인 확인 Q10 (a)(b))', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const releaseNearby = hold('get', '/api/place-submissions/nearby')
    await comeBack()
    await screen.findByText(W33)
    await screen.findByText('핀 근처에 등록된 장소를 확인하는 중…')
    const band = restoredBand() as HTMLElement
    expect(band).toHaveFocus()

    await releaseNearby()
    await screen.findByRole('list', { name: '근처 장소' })
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { level: 2, name: '근처 장소 확인' })))
    expect(restoredBand()).toBe(band)
  })

  it('S-07(복원 뒤 근처 조회 실패)은 오류 띠가 포커스를 가져가고, 복원 띠가 위·오류 띠가 아래다 (디자인 확인 Q10 (c))', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    failOnce('get', '/api/place-submissions/nearby', 'network')
    await comeBack()
    await screen.findByText(W33)

    const error = await screen.findByRole('alert')
    expect(error).toHaveTextContent('근처 장소를 확인하지 못했어요. 다시 시도해 주세요.')
    await waitFor(() => expect(error).toHaveFocus())
    const band = restoredBand() as HTMLElement
    expect(band.compareDocumentPosition(error) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // [다시 시도](S-07 → S-04)에서도 띠는 같은 요소로 남는다.
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    await screen.findByRole('list', { name: '근처 장소' })
    expect(restoredBand()).toBe(band)
  })

  it('S-03 복원은 띠에 포커스, [이 위치로 정하기]로 S-04가 되면 띠는 사라지고 단계 이름으로 간다 (디자인 확인 Q10 (a), AC-F-S-23-23 다음 단계)', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await user.type(nameInput(), '다음 단계')
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    await loseSessionElsewhere()
    await leaveForLogin(user)
    await comeBack()
    expect(bandOf(await screen.findByText(W33_PICK).then((p) => p.textContent ?? ''))).toHaveFocus()

    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    const heading = await screen.findByRole('heading', { level: 2, name: '근처 장소 확인' })
    expect(restoredBand()).toBeNull()
    await waitFor(() => expect(heading).toHaveFocus())
  })

  it('✕를 누르면 띠가 사라지고 포커스는 단계 이름, 입력은 그대로다. 다시 나오지 않는다 (AC-F-S-23-23)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })

    await user.click(within(restoredBand() as HTMLElement).getByRole('button', { name: '안내 닫기' }))
    expect(restoredBand()).toBeNull()
    expect(title()).toHaveFocus()
    expect(title()).toHaveTextContent('근처 장소 확인')

    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expectFilledAll()
    expect(restoredBand()).toBeNull()
  })

  it('[여기에 없어요]로 단계 머리가 바뀌면 띠가 사라진다 (AC-F-S-23-23)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await comeBack()
    await screen.findByText(W33)
    await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expect(restoredBand()).toBeNull()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it('[그만두기]로 S-14가 뜨면 띠가 사라지고, [계속 쓰기] 뒤에도 다시 나오지 않는다 (S-16 사라지는 때)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await screen.findByText('입력한 내용을 버릴까요?')
    expect(restoredBand()).toBeNull()
    await user.click(screen.getByRole('button', { name: '계속 쓰기' }))
    expect(restoredBand()).toBeNull()
    expect(screen.getByRole('heading', { level: 2, name: '근처 장소 확인' })).toBeInTheDocument()
  })
})

// ════════════════════════════════════════════════════════════════════
// fe-associate 구역(담당 A, #3): 이 아래에 더한다.
// ════════════════════════════════════════════════════════════════════

// 이 구역의 도우미. 시계는 Date만 멈춘다(MSW 지연·타이머는 그대로 흐른다). 경계 값(30:00.000)을 정확히 만들기 위해서다.
const FROZEN_AT = Date.UTC(2026, 11, 15, 3, 0, 0)
const MIN = 60_000
const freezeClock = (at: number = FROZEN_AT) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(at)
}
const setClock = (at: number) => vi.setSystemTime(at)

type SeedPatch = { envelope?: Record<string, unknown>; payload?: Record<string, unknown>; review?: Record<string, unknown>; raw?: string }
const SEED_PAYLOAD = {
  stage: 'nearby',
  lat: SUBMISSION_CENTER.lat,
  lng: SUBMISSION_CENTER.lng,
  name: '  왕복 테스트 카페  ',
  category: 'CAFE',
  review: { pets: ['DOG', 'CAT'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '  조용해요  ' },
}

/** 유효한 초안(fillAll과 같은 값)을 직접 저장소에 둔다. 패치로 일부를 망가뜨릴 수 있다. */
function seedDraft({ envelope = {}, payload = {}, review = {}, raw }: SeedPatch = {}) {
  const body = { v: 1, kind: 'submission', memberId: MOCK_MEMBER.id, savedAt: Date.now(), ...envelope, payload: { ...SEED_PAYLOAD, ...payload, review: { ...SEED_PAYLOAD.review, ...review } } }
  sessionStorage.setItem(LOGIN_DRAFT_KEY, raw ?? JSON.stringify(body))
}

/**
 * 렌더 내내 화면에 나타난 값을 기록한다. 추가된 노드의 글·입력값(value 속성 포함), 글자 변경, 속성 변경을 본다.
 * 노드는 지워져도 기록이 잡고 있으므로, 잠깐 그려졌다 사라진 값도 잡는다(AC-F-S-23-19).
 */
function watchScreen() {
  const seen: string[] = []
  const collect = (node: Node) => {
    seen.push(node.textContent ?? '')
    if (node instanceof Element) {
      for (const field of [node, ...node.querySelectorAll('input, textarea')]) {
        if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) seen.push(field.value, field.getAttribute('value') ?? '')
      }
      for (const attr of node.getAttributeNames()) seen.push(node.getAttribute(attr) ?? '')
    }
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach(collect)
      if (record.type === 'characterData') seen.push(record.target.textContent ?? '')
      if (record.type === 'attributes' && record.target instanceof Element && record.attributeName) {
        seen.push(record.target.getAttribute(record.attributeName) ?? '')
      }
    }
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
  return {
    /** 지금까지 기록한 값 전부(아직 전달 안 된 기록 포함) */
    stop() {
      observer.takeRecords().forEach((record) => record.addedNodes.forEach(collect))
      observer.disconnect()
      return seen
    },
  }
}

/** pageshow를 앱을 다시 마운트하지 않고 보낸다(bfcache 복귀 흉내). */
function pageshow(persisted: boolean) {
  act(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }))
  })
}

/** 로그인을 취소한 콜백으로 돌아와 [지도로 돌아가기]로 비로그인 지도를 연다. */
async function cancelAndReturnToMap() {
  const state = new URL(lastDeparture().url, 'http://localhost').searchParams.get('state')
  await reopen(`/auth/callback/kakao?error=access_denied&state=${state}`)
  await screen.findByText('로그인을 취소했어요.')
  await reopen('/')
  await screen.findByRole('button', { name: '로그인' })
}

describe('fe-associate: 제보 복원 — 다시 확인 경로(S-07)와 로그인 취소 (AC-F-S-23-7·10·11)', () => {
  afterEach(() => vi.useRealTimers())

  it('근처 조회가 401로 실패한 화면(S-07)에서 떠나면 같은 좌표로 다시 조회하고, 나가기 전 입력이 입력 단계에 그대로 있다 (AC-F-S-23-7)', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await fillAll(user)
    // 입력을 쓴 뒤 [위치 바꾸기] → 세션이 풀린 채로 [이 위치로 정하기] → 근처 조회 401(S-07)
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    expireMockSession()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    expect(await screen.findByText(C10)).toBeInTheDocument()
    const point = { ...useMapStore.getState().center }
    await leaveForLogin(user)
    expect(JSON.parse(lastDeparture().draft as string).payload).toMatchObject({ stage: 'nearby', lat: point.lat, lng: point.lng })

    const seen = recordRequests()
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })
    expect(nearbyRequests(seen)).toEqual([nearbyAt(point)])
    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expectFilledAll()
  })

  it('로그인을 취소하고 [지도로 돌아가기]로 비로그인 지도에 오면 제보 화면이 없고, 초안 내용이 화면 어디에도 없으며 기존 안내만 보였다 (AC-F-S-23-10)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const before = sessionStorage.getItem(LOGIN_DRAFT_KEY)

    const screenLog = watchScreen()
    await cancelAndReturnToMap()
    const seen = screenLog.stop()
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(seen.some((value) => value.includes('왕복 테스트 카페') || value.includes('조용해요'))).toBe(false)
    expect(screen.queryByDisplayValue(/왕복 테스트 카페|조용해요/)).not.toBeInTheDocument()
    // 저장본은 유효 기간 동안 그대로 남는다(P-S-33). 지우지도 읽어 그리지도 않는다.
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBe(before)
  })

  it('취소 뒤 30분 안에 같은 회원으로 다시 로그인하면 AC-F-S-23-1·2와 같이 복원된다 (AC-F-S-23-11)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await cancelAndReturnToMap()

    const again = userEvent.setup()
    await leaveForLogin(again)
    const seen = recordRequests()
    await comeBack()
    expect(await screen.findByText(W33)).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '근처 장소 확인' })).toBeInTheDocument()
    await screen.findByRole('list', { name: '근처 장소' })
    expect(nearbyRequests(seen)).toEqual([nearbyAt(SUBMISSION_CENTER)])
    await again.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expectFilledAll()
  })
})

describe('fe-associate: 제보 복원 — 30분 경계 통합 (AC-F-S-23-9·26)', () => {
  afterEach(() => vi.useRealTimers())

  /** 시각을 멈추고 떠난 뒤, 돌아오기 직전에 elapsed만큼 흘려 보낸다. */
  async function leaveAndReturnAfter(elapsed: number) {
    freezeClock()
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    expect(JSON.parse(sessionStorage.getItem(LOGIN_DRAFT_KEY) as string).savedAt).toBe(FROZEN_AT)
    setClock(FROZEN_AT + elapsed)
    return user
  }

  it.each([
    ['29분 59초', 29 * MIN + 59_000],
    ['30분 0초(0.000)', 30 * MIN],
  ])('%s 뒤에 돌아오면 복원된다', async (_label, elapsed) => {
    const user = await leaveAndReturnAfter(elapsed)
    await comeBack()
    expect(await screen.findByText(W33)).toBeInTheDocument()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    await screen.findByRole('list', { name: '근처 장소' })
    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expectFilledAll()
  })

  it.each([
    ['30분 0.001초', 30 * MIN + 1],
    ['30분 1초', 30 * MIN + 1_000],
  ])('%s 뒤에 돌아오면 복원되지 않고 평소 첫 화면이며 저장본이 지워지고 제보 전송은 0건이다', async (_label, elapsed) => {
    await leaveAndReturnAfter(elapsed)
    const seen = recordRequests()
    await comeBack()
    await screen.findByText('목업 회원')
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(entry()).toBeInTheDocument()
    expect(submissionPosts(seen)).toHaveLength(0)
    expect(nearbyRequests(seen)).toHaveLength(0)
  })

  it('마운트 때는 29분 59초였지만 회원 응답을 기다리는 사이 30분 0.001초가 되면 판단 때 다시 읽어 복원하지 않는다 (설계안 1.5절 ④)', async () => {
    freezeClock()
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    setClock(FROZEN_AT + 29 * MIN + 59_000)
    const releaseMe = hold('get', '/api/members/me')
    await comeBack()
    // 마운트 때의 읽기는 통과했으므로 저장본은 남아 있고, 회원 응답 전이라 그려지지 않았다.
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()

    setClock(FROZEN_AT + 30 * MIN + 1)
    await releaseMe()
    await screen.findByText('목업 회원')
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it('복원한 뒤 다시 떠나면 저장 시각이 새로 시작한다. 처음 저장 후 30분이 넘었어도 두 번째 저장 후 29분 59초면 다시 복원된다 (AC-F-S-23-24)', async () => {
    freezeClock()
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const SECOND = FROZEN_AT + 10 * MIN
    setClock(SECOND)
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })

    // 복원된 제보를 이어 쓰다 다시 401로 나간다.
    await loseSessionElsewhere()
    await leaveForLogin(user)
    expect(JSON.parse(lastDeparture().draft as string).savedAt).toBe(SECOND)

    setClock(SECOND + 29 * MIN + 59_000)
    expect(Date.now() - FROZEN_AT).toBeGreaterThan(30 * MIN)
    await comeBack()
    expect(await screen.findByText(W33)).toBeInTheDocument()
    await screen.findByRole('list', { name: '근처 장소' })
    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expectFilledAll()
  })
})

describe('fe-associate: 제보 복원 — 중단과 저장값 (AC-F-S-23-14·15)', () => {
  it('복원된 제보에 입력이 있으면 [그만두기]가 중단 확인(S-14)을 띄운다 (AC-F-S-23-14)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(await screen.findByText('입력한 내용을 버릴까요?')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: '장소 제보' })).toBeInTheDocument()
  })

  it('복원된 제보에 입력이 없으면 [그만두기]가 확인 없이 제보를 닫는다 (AC-F-S-23-14)', async () => {
    const user = await openSignedIn()
    // 입력 없이 2단계(근처 확인)까지만 간 제보도 진행 중이라 저장한다(설계안 1.4절).
    await toNearby(user)
    await loseSessionElsewhere()
    await leaveForLogin(user)
    expect(lastDeparture().draft).not.toBeNull()
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(screen.queryByText('입력한 내용을 버릴까요?')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument())
    expect(entry()).toBeEnabled()
  })

  it('저장값의 키는 정확히 봉투 다섯 개·본문 여섯 개·리뷰 다섯 개이고, 토큰·닉네임·근처 후보가 없다. 새 탭에서는 복원되지 않는다 (AC-F-S-23-15)', async () => {
    const user = await openSignedIn()
    const token = useSession.getState().accessToken as string
    expect(token).toBeTruthy()
    const departure = await leaveFromSubmit401(user)

    const raw = departure.draft as string
    const saved = JSON.parse(raw)
    expect(Object.keys(saved).sort()).toEqual(['kind', 'memberId', 'payload', 'savedAt', 'v'])
    expect(Object.keys(saved.payload).sort()).toEqual(['category', 'lat', 'lng', 'name', 'review', 'stage'])
    expect(Object.keys(saved.payload.review).sort()).toEqual(['comment', 'pets', 'revisit', 'sizes', 'visitedArea'])
    expect(raw).not.toContain(token)
    expect(raw).not.toContain(MOCK_MEMBER.nickname)
    for (const place of TEST_SUBMITTED_PLACES) expect(raw).not.toContain(place.name)
    // 같은 탭의 다른 키(pendingLogin)와 섞이지 않는다.
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBe(raw)

    // 주소를 직접 입력해 연 새 탭(저장소가 비어 있다)에서는 로그인이 유지돼도 복원되지 않는다.
    await rememberSignIn()
    await reopen('/', { newTab: true })
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })
})

describe('fe-associate: 제보 복원 — 다른 회원·형식 오류 (AC-F-S-23-19·20)', () => {
  it('다른 회원의 초안은 렌더 내내 이름·후기가 한 번도 그려지지 않고, 지도 핀도 옮겨지지 않으며 제보 전송은 0건이다 (AC-F-S-23-19)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    asOtherMember()
    const seen = recordRequests()
    const screenLog = watchScreen()
    await comeBack()
    await screen.findByText('다른 회원')
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    // 판단이 끝난 뒤 이펙트가 돌 시간을 둔다.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    const shown = screenLog.stop()

    expect(shown.length).toBeGreaterThan(0)
    expect(shown.filter((value) => /왕복 테스트 카페|조용해요/.test(value))).toEqual([])
    expect(shown.filter((value) => value === `${SUBMISSION_CENTER.lat},${SUBMISSION_CENTER.lng}` || value === '제보 위치')).toEqual([])
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(submissionPosts(seen)).toHaveLength(0)
  })

  // 저장소에 직접 둔 값으로 확인한다. 돌아온 뒤 판단(마운트 → 회원 응답 → 대조 → 검사)은 콜백을 거치든 새로 열든 같다.
  // 첫 행(대조군)이 통과해야 아래 행들의 "복원 없음"이 시드 방식 탓이 아님을 안다.
  const FORMAT_ROWS: [string, SeedPatch | null][] = [
    ['형식 정상(대조군)', null],
    ['위도 범위 밖(91)', { payload: { lat: 91 } }],
    ['경도 범위 밖(-180.1)', { payload: { lng: -180.1 } }],
    ['위도 NaN(저장하면 null)', { payload: { lat: null } }],
    ['카테고리가 6종이 아님(HOSPITAL)', { payload: { category: 'HOSPITAL' } }],
    ['이름 101자', { payload: { name: '가'.repeat(101) } }],
    ['후기 201자', { review: { comment: '나'.repeat(201) } }],
    ['알 수 없는 단계(form)', { payload: { stage: 'form' } }],
    ['반려동물 값이 enum 밖', { review: { pets: ['DOG', 'BIRD'] } }],
    ['읽을 수 없는 저장 시각(문자열)', { envelope: { savedAt: '오늘' } }],
    ['현재보다 늦은 저장 시각', { envelope: { savedAt: Date.now() + 60 * MIN } }],
    ['버전 2', { envelope: { v: 2 } }],
    ['JSON 깨짐', { raw: '{"v":1,"kind":' }],
  ]

  it.each(FORMAT_ROWS)('%s', async (label, patch) => {
    await rememberSignIn()
    seedDraft(patch ?? {})
    const seen = recordRequests()
    await reopen('/')
    await screen.findByText('목업 회원')
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())

    if (patch === null) {
      expect(await screen.findByText(W33)).toBeInTheDocument()
      return
    }
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(screen.queryByRole('region', { name: '장소 제보' }), label).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(submissionPosts(seen)).toHaveLength(0)
  })
})

describe('fe-associate: 제보 복원 — 저장하지 못하는 경우 (AC-F-S-23-17·21, C4 저장 4·5단계, Q3, Q5)', () => {
  /** 작성 회원을 모르는 상태: 직접 로그아웃하면 회원 캐시가 지워진다(설계 0절). 제보 화면은 C-01 띠로 남는다. */
  async function logOutDuringForm(user: User) {
    await toForm(user)
    await fillAll(user)
    await user.click(screen.getByRole('button', { name: '로그아웃' }))
    // 띠 [로그인]과 함께 보일 수 있어 머리(AccountMenu) 안으로 좁힌다(문구 PR 1.5 (나), 선택자만)
    await waitFor(() => within(document.querySelector('.account') as HTMLElement).getByRole('button', { name: '로그인' }))
  }

  it('작성 회원을 알 수 없으면 저장하지 않고 로그인은 평소대로 진행되며 오류·안내가 없고, 돌아와도 복원되지 않는다 (AC-F-S-23-17)', async () => {
    const user = await openSignedIn()
    await logOutDuringForm(user)
    const before = departures.length
    const departure = await leaveForLogin(user)
    expect(departures).toHaveLength(before + 1)
    expect(departure.draft).toBeNull()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await comeBack()
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it('작성 회원을 모를 때는 이미 있던 유효한 이전 초안도 지운다 (C4 저장 4단계)', async () => {
    const user = await openSignedIn()
    seedDraft()
    await logOutDuringForm(user)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()

    const departure = await leaveForLogin(user)
    expect(departure.draft).toBeNull()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    await comeBack()
    await screen.findByText('목업 회원')
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it('초안 키 쓰기만 거부돼도 로그인은 진행되고 오류가 없으며, 이전 저장본도 남지 않고 돌아와도 복원되지 않는다 (AC-F-S-23-21)', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await fillAll(user)
    await loseSessionElsewhere()
    seedDraft()
    const realSetItem = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === LOGIN_DRAFT_KEY) throw new DOMException('quota', 'QuotaExceededError')
      realSetItem.call(this, key, value)
    })
    try {
      const before = departures.length
      await leaveForLogin(user)
      expect(departures).toHaveLength(before + 1)
      expect(lastDeparture().draft).toBeNull()
      expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    } finally {
      spy.mockRestore()
    }

    await comeBack()
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it.each([
    ['이름 101자', async (user: User) => { await user.click(nameInput()); await user.paste('가'.repeat(101)) }],
    ['후기 201자', async (user: User) => { await user.type(nameInput(), '카페'); await user.click(commentInput()); await user.paste('나'.repeat(201)) }],
  ])('길이 한도를 넘는 입력(%s)으로 떠나면 저장하지 않고 이전 저장본도 지우며 안내가 없다 (Q3 확정, C4 저장 5단계)', async (_label, enter) => {
    const user = await openSignedIn()
    await toForm(user)
    await enter(user)
    await loseSessionElsewhere()
    seedDraft()
    const before = departures.length
    const departure = await leaveForLogin(user)
    expect(departures).toHaveLength(before + 1)
    expect(departure.draft).toBeNull()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    await comeBack()
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it('한도 경계(이름 앞뒤 공백 제외 100자, 후기 공백 정리 뒤 200자)는 저장되고 돌아와서 그대로 복원된다 (Q3: 저장 쪽과 검사 쪽이 같은 기준)', async () => {
    const user = await openSignedIn()
    await toForm(user)
    const name = `  ${'가'.repeat(100)}  `
    const comment = ` ${'나'.repeat(199)}   `
    await user.click(nameInput())
    await user.paste(name)
    await user.click(commentInput())
    await user.paste(comment)
    await loseSessionElsewhere()
    const departure = await leaveForLogin(user)
    expect(JSON.parse(departure.draft as string).payload).toMatchObject({ name, review: { comment } })

    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })
    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expect(nameInput()).toHaveValue(name)
    expect(commentInput()).toHaveValue(comment)
  })

  it('돌아온 뒤 회원 조회가 실패하면 복원하지 않고 저장본을 그대로 두며 오류 표시가 없다 (C4 Q5)', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    const before = sessionStorage.getItem(LOGIN_DRAFT_KEY)
    server.use(http.get('*/api/members/me', () => Response.json({ title: '서버 오류', status: 500 }, { status: 500 })))
    const seen = recordRequests()
    await comeBack()
    await waitFor(() => expect(meRequests(seen).length).toBeGreaterThan(0))
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBe(before)
  })
})

describe('fe-associate: 제보 복원 — 복원 띠 문구 (디자인 결재 5절 문구 행)', () => {
  it('띠는 정해진 문장 한 줄이고, 사용자가 입력한 이름·후기를 되풀이하지 않으며 신고 쪽 문구가 없다', async () => {
    const user = await openSignedIn()
    await leaveFromSubmit401(user)
    await comeBack()
    await screen.findByText(W33)
    await screen.findByRole('list', { name: '근처 장소' })

    const band = restoredBand() as HTMLElement
    // 문장 문단이 정확히 하나이고 그 글이 정해진 문장이다(앞의 "알림"과 ✕는 띠의 이름표·닫기 단추).
    const paragraphs = band.querySelectorAll('p')
    expect(paragraphs).toHaveLength(1)
    expect(paragraphs[0].textContent).toBe(W33)
    expect(band.textContent).not.toMatch(/왕복 테스트 카페|조용해요/)
    // 금지 문구(C-08, C-09, "숨겨졌", "접수")는 화면 어디에도 없다.
    expect(document.body.textContent).not.toMatch(/신고가 접수|숨겨졌|지도에 보이지 않아요/)
  })
})

describe('fe-associate: bfcache 복귀(pageshow) — 앱을 다시 마운트하지 않는다 (Q7, QA 답변 4절 조건 1, #1R 지적 4)', () => {
  it('persisted가 참이면 저장본이 지워지고 화면 입력은 그대로 남는다. 그 뒤 콜백으로 돌아와도 복원되지 않는다', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await fillAll(user)
    await loseSessionElsewhere()
    await leaveForLogin(user)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
    const formBefore = screen.getByRole('region', { name: '장소 제보' })

    pageshow(true)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    // 화면은 다시 그려지지 않았다. 같은 요소에 입력이 그대로 있다.
    expect(screen.getByRole('region', { name: '장소 제보' })).toBe(formBefore)
    expect(screen.getByRole('heading', { level: 2, name: '장소 정보와 리뷰' })).toBeInTheDocument()
    expectFilledAll()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    // 옛 판 초안이 되살아나지 않는다.
    await comeBack()
    await screen.findByText('목업 회원')
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
  })

  it('persisted가 거짓이면 저장본을 그대로 두고 화면도 그대로이며, 콜백으로 돌아오면 복원된다', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await fillAll(user)
    await loseSessionElsewhere()
    await leaveForLogin(user)
    const before = sessionStorage.getItem(LOGIN_DRAFT_KEY)
    expect(before).not.toBeNull()

    pageshow(false)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBe(before)
    expectFilledAll()

    await comeBack()
    expect(await screen.findByText(W33)).toBeInTheDocument()
  })

  it('persisted가 거짓인 pageshow 뒤 참인 pageshow가 오면 그때 지워진다(리스너가 한 번 처리한 뒤에도 살아 있다)', async () => {
    const user = await openSignedIn()
    await toForm(user)
    await loseSessionElsewhere()
    await leaveForLogin(user)

    pageshow(false)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
    pageshow(true)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })
})

// ════════════════════════════════════════════════════════════════════
// F-3 보강(설계 v2 8.5 A18 ①): [지도 넓게 보기]를 기다리는 중에 로그인 왕복 복원으로 제보가 켜지는 경로
// ════════════════════════════════════════════════════════════════════

describe('F-3: 넓히기 기다림 중 제보 복원', () => {
  const EMPTY_SPOT = { lat: 35.1, lng: 129.04 }

  it('누른 뒤 제보가 복원되면, 포커스가 본문으로 빠진 채 조회가 끝나도 넓힌 뒤 알림이 없다', async () => {
    const departing = await openSignedIn()
    await toNearby(departing)
    await loseSessionElsewhere()
    await leaveForLogin(departing)

    // 회원 조회를 붙잡아 복원 판단을 미룬 채 콜백으로 돌아온다
    const releaseMember = hold('get', '/api/members/me')
    await returnFromLogin()
    await screen.findByRole('list', { name: '장소 목록' })
    const user = userEvent.setup()
    act(() => useMapStore.getState().registerZoomer(vi.fn()))
    act(() => useMapStore.getState().setView({ center: { ...EMPTY_SPOT }, radius: 3000, radiusClamped: false }))
    await user.click(await screen.findByRole('button', { name: '지도 넓게 보기' }))

    // 복원이 옮기는 곳의 장소 조회도 붙잡아, 포커스를 뺀 뒤에 끝나게 한다
    const releasePlaces = hold('get', '/api/places')
    await releaseMember()
    await screen.findByText(W33)
    // 근처 확인까지 끝나 단계가 포커스를 더 옮기지 않게 된 뒤에 본문으로 뺀다
    await screen.findByRole('list', { name: '근처 장소' })
    await act(async () => {})
    act(() => (document.activeElement as HTMLElement).blur())
    expect(document.body).toHaveFocus()
    await releasePlaces()

    await waitFor(() => expect(screen.getByTestId('map')).toHaveTextContent(/markers:\d/))
    await act(async () => {})
    expect(document.body).toHaveFocus()
    expect(screen.getByTestId('filter-announcement')).toHaveTextContent(/^$/)
  })
})
