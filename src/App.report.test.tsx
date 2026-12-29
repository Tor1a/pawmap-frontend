import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { postApiAuthProviderLogin, useSession, type Place } from './shared/api'
import {
  failMock,
  MOCK_MEMBER,
  problem,
  seedMockReporters,
  seedMockReviews,
  seedMockSubmittedPlace,
  type MockReview,
} from './shared/api/mocks/handlers'
import { PLACE_DEFAULTS } from './test/fixtures/places'
import { setMobileViewport } from './test/media'
import { renderWithQuery } from './test/render'
import { spyScrollIntoView } from './test/scrollIntoView'
import { server } from './test/server'

// 카카오맵 SDK는 jsdom에서 로드할 수 없다. 이 파일 안에서 대역을 따로 정의한다(기존 App.test.tsx의 대역은 건드리지 않는다).
vi.mock('./features/map/KakaoMap', () => ({
  KakaoMap: ({ places, onSelectPlace }: { places: { id: number }[]; onSelectPlace: (id: number) => void }) => (
    <div>
      <div data-testid="map">{`markers:${places.map((p) => p.id).join(',')}`}</div>
      <button type="button" onClick={() => onSelectPlace(7)}>
        지도 마커 선택
      </button>
    </div>
  ),
}))

const SUBMITTED_ID = 900_101
const SUBMITTED: Place = {
  id: SUBMITTED_ID, name: '제보 카페', category: 'CAFE', lat: 37.5662, lng: 126.9781,
  allowedPets: ['DOG'], petDedicated: false, petPolicies: [], ...PLACE_DEFAULTS,
}
const OTHER_SUBMITTED: Place = { ...SUBMITTED, id: 900_102, name: '다른 제보 공원', category: 'PARK', lat: 37.5668, lng: 126.9786 }

function review(id: number, nickname: string, overrides: Partial<MockReview> = {}): MockReview {
  return {
    id, nickname, pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: `${nickname}의 후기`,
    createdAt: '2026-12-10T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z', hidden: false,
    placeId: SUBMITTED_ID, memberId: 99, ...overrides,
  }
}

/** 목업 로그인 API로 로그인한다(/api/members/me가 401로 세션을 풀지 않도록). */
async function signIn() {
  const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
  useSession.getState().signIn(res.data.accessToken)
}

const list = () => screen.findByRole('list', { name: '장소 목록' })
const markers = () => screen.getByTestId('map').textContent ?? ''

async function openPlace(name: string, user = userEvent.setup()) {
  await user.click(within(await list()).getByRole('button', { name: new RegExp(name) }))
  return screen.findByRole('heading', { level: 2, name })
}

async function sendPlaceReport(user: ReturnType<typeof userEvent.setup>, reason = '없는 곳') {
  await user.click(await screen.findByRole('button', { name: '제보 카페 장소 신고' }))
  const form = screen.getByRole('form', { name: '장소 신고 입력' })
  await user.click(within(form).getByRole('radio', { name: reason }))
  await user.click(within(form).getByRole('button', { name: '신고 보내기' }))
}

/** 요청을 메서드·경로로 모은다. */
function recordRequests() {
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => {
    seen.push(`${request.method} ${new URL(request.url).pathname}`)
  })
  return seen
}

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
  seedMockSubmittedPlace(SUBMITTED, 99)
  seedMockSubmittedPlace(OTHER_SUBMITTED, 99)
})

afterEach(() => {
  server.events.removeAllListeners()
})

describe('App 신고 — 진입', () => {
  it('회원 제보 장소에만 "장소 신고"가 보인다 (AC-F-R-1-1·2)', async () => {
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)

    await openPlace('테스트 장소 01', user)
    expect(screen.queryByRole('button', { name: /장소 신고/ })).not.toBeInTheDocument()

    await openPlace('제보 카페', user)
    const button = await screen.findByRole('button', { name: '제보 카페 장소 신고' })
    expect(button.closest('.report-row')?.previousElementSibling).toHaveClass('place-detail__links')
  })

  it('내가 제보한 장소에도 버튼은 보인다 (AC-F-R-1-3)', async () => {
    seedMockSubmittedPlace({ ...SUBMITTED, id: 900_103, name: '내 제보 카페' }, MOCK_MEMBER.id)
    await signIn()
    renderWithQuery(<App />)

    await openPlace('내 제보 카페')
    expect(await screen.findByRole('button', { name: '내 제보 카페 장소 신고' })).toBeInTheDocument()
  })

  it('다른 회원 리뷰마다 "신고"가 있고 내 리뷰·숨긴 내 리뷰 자리에는 없다 (AC-F-R-2-1·2·3)', async () => {
    seedMockReviews([
      review(1, MOCK_MEMBER.nickname, { memberId: MOCK_MEMBER.id, hidden: true }),
      review(2, '보리아빠'),
      review(3, '콩이누나'),
    ])
    await signIn()
    renderWithQuery(<App />)
    await openPlace('제보 카페')

    const mine = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(mine).getByText('신고가 쌓여 다른 사람에게 보이지 않아요.')).toBeInTheDocument()
    expect(within(mine).queryByRole('button', { name: /신고/ })).not.toBeInTheDocument()
    for (const nickname of ['보리아빠', '콩이누나']) {
      const box = await screen.findByRole('article', { name: `${nickname}님의 리뷰` })
      expect(within(box).getByRole('button', { name: `${nickname}님의 리뷰 신고` })).toBeInTheDocument()
    }
  })

  it('비로그인으로 누르면 로그인 안내만 보이고 요청이 없다 (AC-F-R-3-1·2)', async () => {
    const requests = recordRequests()
    renderWithQuery(<App />)
    await waitFor(() => expect(useSession.getState().status).toBe('signedOut'))
    await openPlace('제보 카페')

    await userEvent.click(await screen.findByRole('button', { name: '제보 카페 장소 신고' }))
    expect(screen.getByText("신고하려면 로그인해 주세요.")).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(requests.filter((r) => r === 'POST /api/reports')).toHaveLength(0)
  })
})

describe('App 신고 — 내 리뷰 조회 전에는 [신고]를 붙이지 않는다 (R-00b, AC-F-R-2-2)', () => {
  const mineAndOthers = () => seedMockReviews([review(1, MOCK_MEMBER.nickname, { memberId: MOCK_MEMBER.id }), review(2, '보리아빠')])

  it('로그인 상태에서 내 리뷰 응답을 기다리는 동안은 내 리뷰 상자(목록에 섞여 있어도)에 [신고]가 없다', async () => {
    mineAndOthers()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get('*/api/members/me/reviews', async () => {
        await gate
        return HttpResponse.json({ items: [{ ...review(1, MOCK_MEMBER.nickname), placeId: undefined, memberId: undefined }] })
      }),
    )
    await signIn()
    renderWithQuery(<App />)
    await openPlace('제보 카페')

    // 내 리뷰 조회가 끝나기 전: 목록에 내 리뷰가 다른 리뷰처럼 보이지만 어느 상자에도 [신고]가 없다.
    const mine = await screen.findByRole('article', { name: `${MOCK_MEMBER.nickname}님의 리뷰` })
    expect(within(mine).queryByRole('button', { name: /신고/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /리뷰 신고/ })).not.toBeInTheDocument()

    release()
    // 조회가 성공하면 내 리뷰는 위로 옮겨지고(신고 없음), 다른 회원 리뷰에만 [신고]가 붙는다.
    expect(await screen.findByRole('button', { name: '보리아빠님의 리뷰 신고' })).toBeInTheDocument()
    expect(within(await screen.findByRole('article', { name: '내 리뷰' })).queryByRole('button', { name: /신고/ })).not.toBeInTheDocument()
  })

  it('내 리뷰 조회가 실패하면 [신고]를 붙이지 않는다', async () => {
    mineAndOthers()
    server.use(http.get('*/api/members/me/reviews', ({ request }) => problem(request, 404, '실패')))
    await signIn()
    renderWithQuery(<App />)
    await openPlace('제보 카페')

    const mine = await screen.findByRole('article', { name: `${MOCK_MEMBER.nickname}님의 리뷰` })
    expect(await screen.findByText('내 리뷰를 불러오지 못했어요.')).toBeInTheDocument()
    expect(within(mine).queryByRole('button', { name: /신고/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /리뷰 신고/ })).not.toBeInTheDocument()
  })

  it('비로그인이면 모든 리뷰에 [신고]가 붙는다', async () => {
    mineAndOthers()
    renderWithQuery(<App />)
    await openPlace('제보 카페')
    expect(await screen.findByRole('button', { name: '보리아빠님의 리뷰 신고' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `${MOCK_MEMBER.nickname}님의 리뷰 신고` })).toBeInTheDocument()
  })
})

describe('App 신고 — 접수 뒤 재조회(R-05, R-06)', () => {
  it('장소 신고로 숨겨지면 상세가 C-09로 바뀌고 C-08은 없으며 목록·지도에서 빠진다 (AC-F-R-8-1·2·3)', async () => {
    const scrollIntoView = spyScrollIntoView()
    seedMockReporters({ type: 'PLACE', id: SUBMITTED_ID }, 9)
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    expect(markers()).toContain(String(SUBMITTED_ID))
    const requests = recordRequests()

    await sendPlaceReport(user)

    const hidden = await screen.findByText('신고가 접수되어 이 장소는 이제 지도에 보이지 않아요.')
    expect(hidden).toHaveAttribute('role', 'status')
    // C-08이 하던 결과 안내 역할을 이어받는다: 포커스를 받고 보이는 만큼만 스크롤한다(BUG-Q7-01, 디자인 ⑪).
    expect(hidden).toHaveAttribute('tabindex', '-1')
    await waitFor(() => expect(hidden).toHaveFocus())
    expect(scrollIntoView.mock.contexts).toContain(hidden)
    expect(scrollIntoView.mock.calls[scrollIntoView.mock.contexts.indexOf(hidden)]).toEqual([{ block: 'nearest' }])
    expect(hidden.closest('section')).toHaveAccessibleName('장소 상세')
    expect(screen.getByRole('button', { name: '상세 닫기' })).toBeInTheDocument()
    expect(screen.queryByText('장소를 찾을 수 없어요.')).not.toBeInTheDocument()
    expect(screen.queryByText('신고가 접수됐어요.')).not.toBeInTheDocument()
    await waitFor(() => expect(markers()).not.toContain(String(SUBMITTED_ID)))
    expect(within(await list()).queryByRole('button', { name: /제보 카페/ })).not.toBeInTheDocument()
    const postIndex = requests.indexOf('POST /api/reports')
    expect(postIndex).toBeGreaterThanOrEqual(0)
    expect(requests.slice(postIndex)).toContain(`GET /api/places/${SUBMITTED_ID}`)
    expect(requests.slice(postIndex)).toContain('GET /api/places')
    // 숨김 기준 인원은 화면에 쓰지 않는다.
    expect(document.body.textContent).not.toMatch(/\d+\s*명/)
  })

  it('숨겨지지 않았으면 장소는 그대로이고 접수 띠와 "✓ 신고함"만 보인다 (AC-F-R-8-5)', async () => {
    seedMockReporters({ type: 'PLACE', id: SUBMITTED_ID }, 8)
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)

    await sendPlaceReport(user)

    expect(await screen.findByText('신고가 접수됐어요.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '제보 카페' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '제보 카페 장소 신고함' })).toHaveTextContent('✓ 신고함')
    expect(screen.queryByText('신고가 접수되어 이 장소는 이제 지도에 보이지 않아요.')).not.toBeInTheDocument()
    expect(markers()).toContain(String(SUBMITTED_ID))
  })

  it('리뷰 신고로 숨겨지면 목록에서 빠지고 요약·개수가 바뀌며 접수 띠는 리뷰 목록 맨 위로 옮긴다 (AC-F-R-8-4)', async () => {
    seedMockReviews([review(2, '보리아빠'), review(3, '펫마켓공식')])
    seedMockReporters({ type: 'REVIEW', id: 3 }, 9)
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    expect(await screen.findByRole('heading', { name: '반려동물 리뷰 (2)' })).toBeInTheDocument()

    await user.click(await screen.findByRole('button', { name: '펫마켓공식님의 리뷰 신고' }))
    await user.click(screen.getByRole('radio', { name: '광고' }))
    await user.click(screen.getByRole('button', { name: '신고 보내기' }))

    expect(await screen.findByRole('heading', { name: '반려동물 리뷰 (1)' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('article', { name: '펫마켓공식님의 리뷰' })).not.toBeInTheDocument())
    const band = await screen.findByText('신고가 접수됐어요.')
    const bandBox = band.closest('.notice-band') as HTMLElement
    expect(bandBox).toHaveClass('reviews__band')
    expect(bandBox.nextElementSibling).toHaveClass('reviews__list')
    expect(screen.getByRole('article', { name: '보리아빠님의 리뷰' })).toBeInTheDocument()
  })

  it('리뷰 신고 404: 입력이 닫히고 리뷰가 목록에서 빠지며 A-12 띠가 리뷰 목록 맨 위로 옮겨진다 (AC-F-R-10-3, R-07)', async () => {
    const item = (id: number, nickname: string) => ({ ...review(id, nickname), placeId: undefined, memberId: undefined })
    let gone = false
    server.use(
      http.get(`*/api/places/${SUBMITTED_ID}/reviews`, () => {
        const items = gone ? [item(2, '보리아빠')] : [item(2, '보리아빠'), item(3, '콩이누나')]
        return HttpResponse.json({ items, page: 0, size: 20, totalElements: items.length })
      }),
    )
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    await user.click(await screen.findByRole('button', { name: '콩이누나님의 리뷰 신고' }))
    await user.click(screen.getByRole('radio', { name: '광고' }))
    server.use(
      http.post('*/api/reports', ({ request }) => {
        gone = true
        return problem(request, 404, '신고할 수 없는 리뷰입니다.')
      }),
    )
    await user.click(screen.getByRole('button', { name: '신고 보내기' }))

    const band = await screen.findByText('이미 숨겨졌거나 없어진 리뷰예요.')
    await waitFor(() => expect(screen.queryByRole('article', { name: '콩이누나님의 리뷰' })).not.toBeInTheDocument())
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    const bandBox = band.closest('.notice-band') as HTMLElement
    expect(bandBox).toHaveClass('reviews__band')
    expect(bandBox.nextElementSibling).toHaveClass('reviews__list')
    expect(screen.getByRole('article', { name: '보리아빠님의 리뷰' })).toBeInTheDocument()
  })

  it('재조회가 네트워크 오류로 실패하면 C-09를 보이지 않고 접수 띠를 남긴다 (AC-F-R-8-6)', async () => {
    seedMockReporters({ type: 'PLACE', id: SUBMITTED_ID }, 9)
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    server.use(http.get('*/api/places/:id', () => HttpResponse.error()))

    await sendPlaceReport(user)

    expect(await screen.findByText('상세 정보를 불러오지 못했어요.')).toBeInTheDocument()
    // 접수 띠는 오류 문단보다 한 커밋 늦게 상세 위로 옮겨 그려진다(ReportControl 언마운트 → mounted 갱신). 기다린 뒤 C-09가 없는지 본다.
    expect(await screen.findByText('신고가 접수됐어요.')).toBeInTheDocument()
    expect(screen.queryByText('신고가 접수되어 이 장소는 이제 지도에 보이지 않아요.')).not.toBeInTheDocument()
  })

  it('장소 신고 404: 다시 불러온 상세가 "찾을 수 없음"이면 띠를 상세 상자 바로 위로 옮긴다(C-09 아님) (AC-F-R-10-3, R-07)', async () => {
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    const requests = recordRequests()
    server.use(http.get(`*/api/places/${SUBMITTED_ID}`, ({ request }) => problem(request, 404, '장소를 찾을 수 없습니다.')))
    failMock('POST /api/reports', 404)

    await sendPlaceReport(user)

    expect(await screen.findByText('장소를 찾을 수 없어요.')).toBeInTheDocument()
    const band = await screen.findByText('이미 숨겨졌거나 없어진 장소예요.')
    const bandBox = band.closest('.notice-band') as HTMLElement
    expect(bandBox).toHaveClass('notice-band--above')
    expect(bandBox.nextElementSibling).toHaveAccessibleName('장소 상세')
    expect(screen.queryByText('신고가 접수되어 이 장소는 이제 지도에 보이지 않아요.')).not.toBeInTheDocument()
    expect(requests.slice(requests.indexOf('POST /api/reports'))).toContain(`GET /api/places/${SUBMITTED_ID}`)
    // 회귀 방지: 접수 기록이 없는 404는 지금처럼 상세 위 띠가 포커스를 받는다(BUG-Q7-01 수정 범위 밖).
    await waitFor(() => expect(bandBox).toHaveFocus())
  })

  it('C-09는 나타날 때 한 번만 포커스·스크롤하고, 상세가 다시 그려져도 포커스를 다시 가져가지 않는다 (BUG-Q7-01)', async () => {
    const scrollIntoView = spyScrollIntoView()
    seedMockReporters({ type: 'PLACE', id: SUBMITTED_ID }, 9)
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)

    await sendPlaceReport(user)

    const hidden = await screen.findByText('신고가 접수되어 이 장소는 이제 지도에 보이지 않아요.')
    await waitFor(() => expect(hidden).toHaveFocus())
    // 목록·지도 재조회가 끝나 상세가 다시 그려질 때까지 기다린다.
    await waitFor(() => expect(markers()).not.toContain(String(SUBMITTED_ID)))
    const close = screen.getByRole('button', { name: '상세 닫기' })
    act(() => close.focus())
    // 사이드바를 다시 그리게 하는 클라이언트 상태 변경(지도 이동). C-09는 그대로 남아야 한다.
    act(() => useMapStore.setState({ center: { lat: 37.5663, lng: 126.9782 } }))
    await waitFor(() => expect(markers()).not.toContain(String(SUBMITTED_ID)))

    expect(screen.getByText('신고가 접수되어 이 장소는 이제 지도에 보이지 않아요.')).toBe(hidden)
    expect(close).toHaveFocus()
    expect(scrollIntoView.mock.contexts.filter((el) => el === hidden)).toHaveLength(1)
  })
})

describe('App 신고 — "신고함" 기억(R-08, F-R-9)', () => {
  it('다른 장소에 갔다 돌아와도 "✓ 신고함"이다', async () => {
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    await sendPlaceReport(user)
    expect(await screen.findByRole('button', { name: '제보 카페 장소 신고함' })).toBeInTheDocument()

    await openPlace('다른 제보 공원', user)
    expect(await screen.findByRole('button', { name: '다른 제보 공원 장소 신고' })).toBeInTheDocument()
    await openPlace('제보 카페', user)
    expect(await screen.findByRole('button', { name: '제보 카페 장소 신고함' })).toHaveTextContent('✓ 신고함')
  })

  it('전송 중에 다른 장소로 옮겨도 요청은 끝까지 가고, 접수되면 돌아왔을 때 "✓ 신고함"이다 (P-C-10)', async () => {
    await signIn()
    const user = userEvent.setup()
    let release = () => {}
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    let finished = false
    server.use(
      http.post('*/api/reports', async () => {
        await released
      }),
    )
    server.events.on('response:mocked', ({ request, response }) => {
      if (request.method === 'POST' && new URL(request.url).pathname === '/api/reports' && response.status === 201) finished = true
    })
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    await sendPlaceReport(user)
    expect(screen.getByRole('button', { name: '보내는 중…' })).toBeDisabled()

    await openPlace('다른 제보 공원', user)
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    act(() => release())
    await waitFor(() => expect(finished).toBe(true))
    // 상세 밖에서 접수됐으므로 결과 띠는 보이지 않는다.
    expect(screen.queryByText('신고가 접수됐어요.')).not.toBeInTheDocument()

    await openPlace('제보 카페', user)
    expect(await screen.findByRole('button', { name: '제보 카페 장소 신고함' })).toHaveTextContent('✓ 신고함')
  })

  it('새로고침하면 다시 "장소 신고"가 보이고, 다시 신고하면 409 안내가 나온다 (AC-F-R-9-2)', async () => {
    await signIn()
    const user = userEvent.setup()
    const first = renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    await sendPlaceReport(user)
    expect(await screen.findByRole('button', { name: '제보 카페 장소 신고함' })).toBeInTheDocument()

    first.unmount()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    await sendPlaceReport(user, '중복')
    expect(await screen.findByRole('alert')).toHaveTextContent('이미 신고한 장소예요.')
    expect(screen.getByRole('button', { name: '제보 카페 장소 신고' })).toBeInTheDocument()
  })
})

describe('App 신고 — 입력이 열린 채 다른 행동(P-C-10)', () => {
  it('지도 마커로 다른 장소를 고르면 입력이 확인 없이 사라진다', async () => {
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    await user.click(await screen.findByRole('button', { name: '제보 카페 장소 신고' }))
    expect(screen.getByRole('form', { name: '장소 신고 입력' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 장소 07' })).toBeInTheDocument()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
  })

  // 데스크톱 상세 중에는 필터가 숨으므로(명세 3.2, C2 E17) 둘째 닫기는 머리 줄 [← 목록으로]로 한다
  it('상세를 [상세 닫기]나 [← 목록으로]로 닫으면 입력이 사라지고, 다시 열면 빈 입력이다', async () => {
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    await user.click(await screen.findByRole('button', { name: '제보 카페 장소 신고' }))
    await user.click(screen.getByRole('radio', { name: '없는 곳' }))

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(screen.queryByRole('form')).not.toBeInTheDocument()

    await openPlace('제보 카페', user)
    await user.click(await screen.findByRole('button', { name: '제보 카페 장소 신고' }))
    expect(screen.getByRole('radio', { name: '없는 곳' })).not.toBeChecked()
    await user.click(screen.getByRole('radio', { name: '없는 곳' }))

    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(screen.queryByRole('form')).not.toBeInTheDocument()

    await openPlace('제보 카페', user)
    await user.click(await screen.findByRole('button', { name: '제보 카페 장소 신고' }))
    expect(screen.getByRole('radio', { name: '없는 곳' })).not.toBeChecked()
  })

  // 데스크톱 상세 중에는 검색이 숨으므로(명세 3.2, C2 E18) 떠 있는 검색 줄이 있는 모바일 폭에서 본다
  it('모바일: 검색 후보를 고르면 입력이 확인 없이 사라진다', async () => {
    setMobileViewport()
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)
    await user.click(await screen.findByRole('button', { name: '제보 카페 장소 신고' }))
    await user.click(screen.getByRole('radio', { name: '없는 곳' }))
    expect(screen.getByRole('form', { name: '장소 신고 입력' })).toBeInTheDocument()

    await user.type(screen.getByRole('combobox'), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))

    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument())
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
  })
})

describe('App 신고 — 늦게 온 응답(Codex 리뷰 2)', () => {
  it('장소 신고 응답이 늦게 와도 그사이 열어 둔 리뷰 신고 입력은 그대로 열려 있다', async () => {
    seedMockReviews([review(2, '보리아빠')])
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.post(
        '*/api/reports',
        async () => {
          await gate
          return new HttpResponse(null, { status: 201 })
        },
        { once: true },
      ),
    )
    await signIn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await openPlace('제보 카페', user)

    await sendPlaceReport(user)
    await user.click(await screen.findByRole('button', { name: '보리아빠님의 리뷰 신고' }))
    const reviewForm = screen.getByRole('form', { name: '리뷰 신고 입력' })

    await act(async () => release())
    // 장소 신고는 접수됐다(버튼이 "신고함"으로 바뀐다).
    await waitFor(() => expect(screen.queryByRole('button', { name: '제보 카페 장소 신고' })).not.toBeInTheDocument())
    expect(reviewForm).toBeInTheDocument()
    expect(screen.getByRole('form', { name: '리뷰 신고 입력' })).toBe(reviewForm)
  })
})
