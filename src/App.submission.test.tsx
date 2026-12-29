import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { postApiAuthProviderLogin, useSession, type Place } from './shared/api'
import { expireMockSession, MOCK_MEMBER, seedMockReviews, seedMockSubmittedPlace, type MockReview } from './shared/api/mocks/handlers'
import { OTHER_MEMBER_ID, SUBMISSION_CENTER, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { failOnce } from './test/mockFailures'
import { renderWithQuery } from './test/render'
import { spyScrollIntoView } from './test/scrollIntoView'
import { server } from './test/server'
import { setMobileViewport, setViewportMatches } from './test/media'
import { stubGeolocation } from './test/geolocation'

// 카카오맵 SDK는 jsdom에서 로드할 수 없다. 이 파일 안에서 대역을 따로 정의한다(다른 테스트 파일의 대역은 건드리지 않는다).
// 제보가 지도에 넘기는 계약(centerPin, pinned, selectedPosition)을 data 속성으로 드러낸다.
type MapProps = {
  places: { id: number }[]
  onSelectPlace: (id: number) => void
  centerPin?: { label: string }
  pinned?: { position: { lat: number; lng: number }; label: string }
  selectedPosition?: { lat: number; lng: number }
  viewport?: { lock?: unknown }
  clustersInert?: boolean
}
vi.mock('./features/map/KakaoMap', () => ({
  KakaoMap: ({ places, onSelectPlace, centerPin, pinned, selectedPosition, viewport, clustersInert }: MapProps) => (
    <div>
      <div
        data-testid="map"
        data-locked={viewport?.lock ? 'yes' : 'no'}
        data-center-pin={centerPin?.label ?? ''}
        data-pinned={pinned ? `${pinned.label}@${pinned.position.lat},${pinned.position.lng}` : ''}
        data-selected-position={selectedPosition ? `${selectedPosition.lat},${selectedPosition.lng}` : ''}
      >{`markers:${places.map((p) => p.id).join(',')}`}</div>
      <button type="button" onClick={() => onSelectPlace(9002)}>
        지도 마커 선택
      </button>
      {/* 묶음 동그라미. 제보 중에는 확대하지 않는 비활성 모양이다(useClusterLayer와 같은 클래스) */}
      <button type="button" className={clustersInert ? 'cluster-marker cluster-marker--inert' : 'cluster-marker'}>
        묶음 동그라미
      </button>
    </div>
  ),
}))

const [CAFE, PARK] = TEST_SUBMITTED_PLACES
const BAKERY: Place = { ...CAFE, id: 9100, name: '테스트 빵집', // 명세에 없는 카테고리가 런타임에 오는 경우(그대로 보인다)
  category: 'BAKERY' as Place['category'], lat: 37.5701, lng: 126.982 }
/** 근처 100m 안에 아무것도 없는 곳 */
const EMPTY_SPOT = { lat: 35.1, lng: 129.04 }
const C01 = "제보하려면 로그인해 주세요."

/** 목업 로그인 API로 로그인한다(/api/members/me가 401로 세션을 풀지 않도록). */
async function signIn() {
  const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
  useSession.getState().signIn(res.data.accessToken)
}

/** 요청을 메서드·경로(+검색어)로 모은다. */
function recordRequests() {
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url)
    seen.push(`${request.method} ${url.pathname}${url.search}`)
  })
  return seen
}
const submissionRequests = (seen: string[]) => seen.filter((r) => r.includes('/api/place-submissions'))

/** 다음 근처 조회 응답을 붙잡아 둔다. 놓을 때 respond가 undefined를 돌려주면 기본 목업 응답이 간다. */
function holdNearby(respond: () => Response | undefined = () => undefined) {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.get(
      '*/api/place-submissions/nearby',
      async () => {
        await gate
        return respond()
      },
      { once: true },
    ),
  )
  return () => act(() => release())
}

const map = () => screen.getByTestId('map')
/** 머리 진입점. 빈 목록이면 목록 안 보조 진입점도 같은 이름이라 첫 번째(머리)를 고른다. */
const entry = () => screen.getAllByRole('button', { name: '장소 제보' })[0]
const step = () => screen.getByRole('region', { name: '장소 제보' })
const bandOf = (text: string) => screen.getByText(text).closest('.notice-band') as HTMLElement

async function renderSignedIn(center: { lat: number; lng: number } = SUBMISSION_CENTER) {
  await signIn()
  useMapStore.setState({ center: { ...center }, focusCenter: { ...center }, explored: true })
  const user = userEvent.setup()
  renderWithQuery(<App />)
  await waitFor(() => expect(screen.queryByText('주변 장소를 찾는 중…')).not.toBeInTheDocument())
  return user
}

async function startPick(user: ReturnType<typeof userEvent.setup>) {
  await user.click(entry())
  return screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
}

async function toNearby(user: ReturnType<typeof userEvent.setup>) {
  await startPick(user)
  await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
}

beforeEach(() => {
  useMapStore.setState({ ...useMapStore.getInitialState(), mapStatus: 'ready' }, true)
  for (const place of [...TEST_SUBMITTED_PLACES, BAKERY]) seedMockSubmittedPlace(place, OTHER_MEMBER_ID)
})

afterEach(() => {
  server.events.removeAllListeners()
})

describe('제보 진입점(S-00~S-02)', () => {
  it('첫 화면에 진입점이 보이고, 로그인 상태에서 누르면 위치 고르기가 열린다 (AC-F-S-1-1, AC-F-S-2-5)', async () => {
    const user = await renderSignedIn()
    await user.click(entry())

    const title = await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    expect(title).toHaveFocus()
    expect(within(step()).getByText('단계 1/3')).toBeInTheDocument()
    expect(within(step()).getByText('지도를 움직여 핀 끝을 제보할 장소에 맞춰 주세요.')).toBeInTheDocument()
    expect(within(step()).getByText('핀은 지도 가운데에 고정돼 있어요. 지명 검색으로 지도를 옮길 수도 있어요.')).toBeInTheDocument()
    expect(screen.queryByText(C01)).not.toBeInTheDocument()
    // 지도 가운데 핀, 목록 숨김, 진입점·필터 비활성, 검색은 허용(P-C-07·08)
    expect(map()).toHaveAttribute('data-center-pin', '제보 위치')
    expect(screen.queryByRole('list', { name: '장소 목록' })).not.toBeInTheDocument()
    expect(entry()).toBeDisabled()
    expect(screen.getByRole('button', { name: '강아지' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: '지명 검색' })).toBeEnabled()
  })

  it('상세가 열려 있어도 진입점을 누를 수 있고, 누르면 상세를 닫고 선택을 해제한다 (AC-F-S-1-2, P-C-09)', async () => {
    const user = await renderSignedIn()
    await user.click(within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name: /테스트 제보 카페/ }))
    await screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })
    expect(entry()).toBeEnabled()

    await startPick(user)
    expect(screen.queryByRole('heading', { level: 2, name: '테스트 제보 카페' })).not.toBeInTheDocument()

    // 그만두면 목록으로 돌아오고 선택은 해제된 채다.
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    const list = await screen.findByRole('list', { name: '장소 목록' })
    expect(within(list).queryByRole('button', { current: true })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
  })

  it('로그인 확인 중에는 진입점이 눌리지 않고 이유가 보인다 (AC-F-S-2-3, S-01)', async () => {
    // 세션 복구 응답을 붙잡아 확인 중 상태를 유지한다.
    server.use(http.post('*/api/auth/refresh', () => new Promise<Response>(() => {})))
    renderWithQuery(<App />)

    const button = entry()
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).toHaveAccessibleDescription('로그인 확인 중…')
    expect(screen.getByText('로그인 확인 중…')).toHaveAttribute('role', 'status')
  })

  it.each([
    ['loading', '지도를 불러온 뒤 제보할 수 있어요.'],
    ['error', '지도를 불러오지 못해 지금은 제보할 수 없어요.'],
  ] as const)('지도가 %s이면 진입점이 비활성이고 이유가 보인다 (P-S-05)', async (mapStatus, reason) => {
    await signIn()
    useMapStore.setState({ mapStatus })
    renderWithQuery(<App />)
    expect(entry()).toBeDisabled()
    expect(entry()).toHaveAccessibleDescription(reason)
    expect(entry()).not.toHaveAttribute('aria-busy')
  })

  it('비로그인이면 위치 고르기를 열지 않고 요청 없이 C-01 띠로 포커스를 옮긴다 (AC-F-S-2-1·2, S-02)', async () => {
    useSession.setState({ accessToken: null, status: 'signedOut' })
    const seen = recordRequests()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await screen.findByRole('list', { name: '장소 목록' })

    await user.click(entry())
    const band = bandOf(C01)
    expect(band).toHaveAttribute('role', 'status')
    expect(band).toHaveFocus()
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.getByRole('list', { name: '장소 목록' })).toBeInTheDocument()

    // 다시 누르면 같은 띠로 포커스를 다시 옮긴다.
    act(() => entry().focus())
    await user.click(entry())
    expect(bandOf(C01)).toHaveFocus()
    expect(submissionRequests(seen)).toEqual([])

    // ✕로 닫는다.
    await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText(C01)).not.toBeInTheDocument()
  })

  it('S-02 띠는 다른 장소를 고르면 사라진다', async () => {
    useSession.setState({ accessToken: null, status: 'signedOut' })
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await screen.findByRole('list', { name: '장소 목록' })
    await user.click(entry())
    expect(screen.getByText(C01)).toBeInTheDocument()

    await user.click(within(list).getAllByRole('button')[0])
    expect(screen.queryByText(C01)).not.toBeInTheDocument()
  })
})

describe('탐색 필터와 함께(develop 병합)', () => {
  it('제보 중에는 업종·조건 칩과 필터 초기화도 반려동물 필터처럼 막고, 켠 값은 그대로 보인다', async () => {
    const user = await renderSignedIn()
    await user.click(screen.getByRole('button', { name: '카페' }))
    await user.click(entry())
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })

    expect(screen.getByRole('button', { name: '카페' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '카페' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '대형견 가능' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '켜진 필터 1개, 필터 초기화' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '강아지' })).toBeDisabled()
  })

  it('S-02 띠는 업종·조건 필터를 바꾸면 사라진다(반려동물 필터와 같은 규칙)', async () => {
    useSession.setState({ accessToken: null, status: 'signedOut' })
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await screen.findByRole('list', { name: '장소 목록' })

    await user.click(entry())
    expect(screen.getByText(C01)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '대형견 가능' }))
    expect(screen.queryByText(C01)).not.toBeInTheDocument()

    await user.click(entry())
    expect(screen.getByText(C01)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '카페' }))
    expect(screen.queryByText(C01)).not.toBeInTheDocument()
  })
})

describe('위치 고르기와 근처 확인(S-03~S-06)', () => {
  it('근처 조회 좌표는 "이 위치로 정하기" 순간의 지도 중심이고, 확인 중에는 진행 동작이 없다 (AC-F-S-3-1·2, AC-F-S-4-4, S-04)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await startPick(user)
    // 사용자가 지도를 옮겼다(지도 idle 때 중심이 갱신된다).
    act(() => useMapStore.getState().setCenter({ lat: 37.5704, lng: 126.9821 }))

    const release = holdNearby()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))

    expect(await screen.findByRole('heading', { level: 2, name: '근처 장소 확인' })).toHaveFocus()
    expect(screen.getByText('핀 근처에 등록된 장소를 확인하는 중…')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('button', { name: '위치 바꾸기' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '여기에 없어요' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '장소 정보 입력하기' })).not.toBeInTheDocument()
    expect(map()).toHaveAttribute('data-pinned', '제보 위치@37.5704,126.9821')
    expect(map()).toHaveAttribute('data-center-pin', '')
    // 근처 확인부터는 검색도 막는다(P-C-07).
    const search = screen.getByRole('combobox', { name: '지명 검색' })
    expect(search).toBeDisabled()
    expect(search).toHaveAttribute('placeholder', '제보 중에는 검색할 수 없어요')

    expect(submissionRequests(seen)).toEqual(['GET /api/place-submissions/nearby?lat=37.5704&lng=126.9821'])
    release()
    await screen.findByRole('list', { name: '근처 장소' })
  })

  it('근처 장소가 있으면 응답 순서대로 이름·카테고리·거리를 보이고 "여기에 없어요"로 입력 단계에 간다 (AC-F-S-4-1~3, AC-F-S-9-1·2)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toNearby(user)

    const list = await screen.findByRole('list', { name: '근처 장소' })
    const items = within(list).getAllByRole('button')
    expect(items.map((b) => b.getAttribute('aria-label'))).toEqual([
      '테스트 빵집, BAKERY, 핀에서 11m, 이 장소로 가기',
      '테스트 제보 카페, 카페, 핀에서 33m, 이 장소로 가기',
      '테스트 제보 공원, 공원, 핀에서 67m, 이 장소로 가기',
    ])
    expect(within(items[0]).getByText('핀에서 11m')).toBeInTheDocument()
    expect(screen.getByText('이미 지도에 있는 장소인가요?')).toBeInTheDocument()
    expect(screen.getByText('핀 근처에 등록된 장소예요. 같은 장소라면 골라 주세요. 그 장소에 리뷰를 쓸 수 있어요.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    expect(await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })).toHaveFocus()
    expect(within(step()).getByText('단계 3/3')).toBeInTheDocument()
    expect(submissionRequests(seen).filter((r) => r.startsWith('POST'))).toEqual([])
  })

  it('모르는 카테고리(BAKERY)도 원문 그대로 보이고 누를 수 있다 (v2 1.3)', async () => {
    const user = await renderSignedIn()
    await toNearby(user)

    const item = await screen.findByRole('button', { name: '테스트 빵집, BAKERY, 핀에서 11m, 이 장소로 가기' })
    expect(within(item).getByText('BAKERY')).toBeInTheDocument()
    await user.click(item)
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 빵집' })).toBeInTheDocument()
  })

  it('근처 장소가 없으면 C-03과 함께 입력 단계로 갈 수 있다 (AC-F-S-5-1·2)', async () => {
    const user = await renderSignedIn(EMPTY_SPOT)
    await toNearby(user)

    expect(await screen.findByText('근처에 등록된 장소가 없어요')).toBeInTheDocument()
    expect(screen.getByText('이 위치에 새 장소를 제보할 수 있어요.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '장소 정보 입력하기' }))
    expect(await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })).toBeInTheDocument()
  })

  it('근처 항목을 고르면 제보를 닫고 그 장소 상세를 연다. 목록에 없는 장소는 상세 좌표로 지도를 옮긴다 (AC-F-S-8-1)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    // 고양이 필터라 강아지만 받는 제보 카페는 목록에 없다.
    await user.click(screen.getByRole('button', { name: '고양이' }))
    await toNearby(user)

    await user.click(await screen.findByRole('button', { name: /^테스트 제보 카페, 카페/ }))
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    await waitFor(() => expect(map()).toHaveAttribute('data-selected-position', `${CAFE.lat},${CAFE.lng}`))
    expect(map()).toHaveAttribute('data-pinned', '')
    expect(submissionRequests(seen).filter((r) => r.startsWith('POST'))).toEqual([])
    // 제보가 끝나면 필터·검색이 다시 활성이다. 데스크톱 상세 동안은 머리가 숨으므로 상세를 닫고 본다(명세 3.2, C2 E19)
    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(screen.getByRole('button', { name: '고양이' })).toBeEnabled()
    expect(screen.getByRole('combobox', { name: '지명 검색' })).toBeEnabled()
  })

  it('"위치 바꾸기"는 마지막 확인 위치로 지도를 되돌리고, 다시 정하면 새 좌표로 근처를 다시 확인한다 (AC-F-S-7-1)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toNearby(user)
    await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })

    act(() => useMapStore.getState().setCenter({ lat: 1, lng: 2 }))
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    expect(await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toHaveFocus()
    expect(useMapStore.getState().center).toEqual(SUBMISSION_CENTER)

    act(() => useMapStore.getState().setCenter(EMPTY_SPOT))
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    expect(await screen.findByText('근처에 등록된 장소가 없어요')).toBeInTheDocument()
    expect(submissionRequests(seen)).toEqual([
      `GET /api/place-submissions/nearby?lat=${SUBMISSION_CENTER.lat}&lng=${SUBMISSION_CENTER.lng}`,
      `GET /api/place-submissions/nearby?lat=${EMPTY_SPOT.lat}&lng=${EMPTY_SPOT.lng}`,
    ])
  })

  it('위치 확정은 조회 중심(center)이 아니라 보이는 중심(focusCenter, 가운데 핀 끝)을 쓴다 (PR-C0 C0-4 ④)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await startPick(user)
    // 시트와 함께 쓰면 조회 중심(가상 틀 가운데)과 보이는 중심(초점 영역 가운데)이 다르다.
    act(() => useMapStore.setState({ center: { ...EMPTY_SPOT }, focusCenter: { ...SUBMISSION_CENTER } }))
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByRole('heading', { level: 2, name: '근처 장소 확인' })
    expect(map()).toHaveAttribute('data-pinned', `제보 위치@${SUBMISSION_CENTER.lat},${SUBMISSION_CENTER.lng}`)
    expect(submissionRequests(seen)).toEqual([`GET /api/place-submissions/nearby?lat=${SUBMISSION_CENTER.lat}&lng=${SUBMISSION_CENTER.lng}`])
  })

  it('제보 중 지도 마커를 누르면 입력이 없으므로 제보를 닫고 그 장소 상세를 연다 (P-C-06)', async () => {
    const user = await renderSignedIn()
    await startPick(user)
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { level: 2, name: PARK.name })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
  })
})

describe('근처 조회 실패(S-07)', () => {
  it.each([
    ['네트워크 오류', 'network'],
    ['400', 400],
  ] as const)('%s면 오류 띠와 다시 시도가 보이고, 다시 시도가 성공하면 입력으로 갈 수 있다 (AC-F-S-6-1~3)', async (_, failure) => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    failOnce('get', '/api/place-submissions/nearby', failure)
    await toNearby(user)

    const band = await screen.findByRole('alert')
    expect(band).toHaveTextContent('근처 장소를 확인하지 못했어요. 다시 시도해 주세요.')
    expect(band).toHaveFocus()
    expect(screen.queryByRole('button', { name: '여기에 없어요' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '장소 정보 입력하기' })).not.toBeInTheDocument()

    await user.click(within(band).getByRole('button', { name: '다시 시도' }))
    await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
    expect(await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })).toBeInTheDocument()
    expect(submissionRequests(seen)).toHaveLength(2)
  })

  it('오류 띠를 닫아도 다시 시도·위치 바꾸기를 쓸 수 있다', async () => {
    const user = await renderSignedIn()
    failOnce('get', '/api/place-submissions/nearby', 'network')
    await toNearby(user)
    await user.click(within(await screen.findByRole('alert')).getByRole('button', { name: '안내 닫기' }))

    expect(screen.getByRole('heading', { level: 2, name: '근처 장소 확인' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByRole('list', { name: '근처 장소' })).toBeInTheDocument()
  })

  it('401이면 C-10이 보이고 다시 시도·입력 동작이 없다 (AC-F-S-6-5)', async () => {
    const user = await renderSignedIn()
    await startPick(user)
    expireMockSession()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))

    const band = await screen.findByRole('alert')
    expect(band).toHaveTextContent('로그인이 풀렸어요. 다시 로그인해 주세요.')
    expect(useSession.getState().status).toBe('signedOut')
    // 401 화면에서는 C-01 띠 대신 C-10만 보인다.
    expect(screen.queryByText(C01)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '여기에 없어요' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '위치 바꾸기' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '그만두기' })).toBeInTheDocument()
  })
})

describe('제보 중 로그인이 풀림(v2 2.2)', () => {
  it('위치 고르기 중 로그아웃되면 C-01 띠가 보이고, "이 위치로 정하기"는 요청 없이 띠로 포커스를 옮긴다', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await startPick(user)
    expect(document.querySelector('.layout')).toHaveClass('layout--picking')

    act(() => useSession.getState().signOut())
    expect(screen.getByText(C01)).toBeInTheDocument()
    // 비로그인이어도 위치 고르기 배치를 그대로 둔다. [로그인]은 아래 막대 안 C-01 띠에 있다(C1b, 명세 8.2-1 "문구 PR 병합 뒤")
    expect(document.querySelector('.layout')).toHaveClass('layout--picking')

    // ✕로 닫아도 다음 누름에서 다시 보인다.
    await user.click(screen.getByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText(C01)).not.toBeInTheDocument()

    const confirm = screen.getByRole('button', { name: '이 위치로 정하기' })
    expect(confirm).toBeEnabled()
    await user.click(confirm)
    expect(bandOf(C01)).toHaveFocus()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    expect(bandOf(C01)).toHaveFocus()
    expect(submissionRequests(seen)).toEqual([])
    expect(screen.getByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toBeInTheDocument()
  })

  it.each([
    ['근처 장소 있음(S-06)', SUBMISSION_CENTER, '여기에 없어요'],
    ['근처 장소 없음(S-05)', EMPTY_SPOT, '장소 정보 입력하기'],
  ] as const)('%s 화면에서 로그아웃되면 진행 버튼은 활성이고, 누르면 요청 없이 C-01 띠로 포커스를 옮긴다', async (_, center, label) => {
    const user = await renderSignedIn(center)
    await toNearby(user)
    const proceed = await screen.findByRole('button', { name: label })
    const seen = recordRequests()

    act(() => useSession.getState().signOut())
    expect(proceed).toBeEnabled()
    await user.click(proceed)

    expect(bandOf(C01)).toHaveFocus()
    expect(screen.getByRole('heading', { level: 2, name: '근처 장소 확인' })).toBeInTheDocument()
    expect(submissionRequests(seen)).toEqual([])
  })

  it.each([
    ['탭으로 돌아옴', () => window.dispatchEvent(new Event('visibilitychange'))],
    [
      '네트워크 다시 연결',
      () => {
        window.dispatchEvent(new Event('offline'))
        window.dispatchEvent(new Event('online'))
      },
    ],
  ] as const)('근처 확인 뒤 로그아웃되면 %s에도 근처 조회를 다시 보내지 않고 목록 화면을 지킨다 (Codex 리뷰 2 #3, 2.2절)', async (_, trigger) => {
    const user = await renderSignedIn()
    await toNearby(user)
    const list = await screen.findByRole('list', { name: '근처 장소' })
    const seen = recordRequests()

    act(() => useSession.getState().signOut())
    act(() => trigger())
    // 다시 조회가 나갔다면 401 화면으로 바뀐다. 응답을 기다릴 시간을 준다.
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(submissionRequests(seen)).toEqual([])
    expect(screen.getByRole('list', { name: '근처 장소' })).toBe(list)
    expect(screen.queryByText('로그인이 풀렸어요. 다시 로그인해 주세요.')).not.toBeInTheDocument()
    expect(screen.getByText(C01)).toBeInTheDocument()
  })

  it('근처 확인 응답을 기다리는 중 로그아웃되면 성공 응답이 와도 결과를 버린다 (S-04 비로그인)', async () => {
    const user = await renderSignedIn()
    await startPick(user)
    const release = holdNearby()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByText('핀 근처에 등록된 장소를 확인하는 중…')

    act(() => useSession.getState().signOut())
    release()

    expect(await screen.findByText(C01)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('핀 근처에 등록된 장소를 확인하는 중…')).not.toBeInTheDocument())
    expect(screen.queryByRole('list', { name: '근처 장소' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '여기에 없어요' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '장소 정보 입력하기' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '위치 바꾸기' })).toBeInTheDocument()
  })

  it('응답 대기 중 로그아웃된 뒤 네트워크 오류가 와도 다시 시도 없이 C-01과 위치 바꾸기만 보인다 (dev-lead 메모)', async () => {
    const user = await renderSignedIn()
    await startPick(user)
    const release = holdNearby(() => HttpResponse.error())
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByText('핀 근처에 등록된 장소를 확인하는 중…')

    act(() => useSession.getState().signOut())
    release()

    await waitFor(() => expect(screen.queryByText('핀 근처에 등록된 장소를 확인하는 중…')).not.toBeInTheDocument())
    expect(screen.getByText(C01)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '여기에 없어요' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '위치 바꾸기' })).toBeInTheDocument()

    // 위치 바꾸기로 다시 고를 수 있다(비로그인이라 요청은 나가지 않는다).
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    expect(await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toBeInTheDocument()
  })

  it('실패 화면(S-07)에서 로그아웃되면 오류 띠 대신 C-01이 보이고 다시 시도가 없다', async () => {
    const user = await renderSignedIn()
    failOnce('get', '/api/place-submissions/nearby', 'network')
    await toNearby(user)
    await screen.findByRole('alert')

    act(() => useSession.getState().signOut())
    expect(screen.getByText(C01)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '다시 시도' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '위치 바꾸기' })).toBeInTheDocument()
  })
})

describe('좁은 화면 배치 수정자(N-02, N-03)', () => {
  it('위치 고르기는 layout--picking, 근처 확인부터는 layout--submitting, 끝나면 수정자가 없다', async () => {
    const user = await renderSignedIn()
    const layout = () => document.querySelector('.layout')
    expect(layout()).toHaveAttribute('class', 'layout')

    await startPick(user)
    expect(layout()).toHaveAttribute('class', 'layout layout--picking')
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByRole('list', { name: '근처 장소' })
    expect(layout()).toHaveAttribute('class', 'layout layout--submitting')

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(layout()).toHaveAttribute('class', 'layout')
  })
})

// ── 제보 흐름 2-1: 입력·전송·실패(S-08~S-10, S-14 입력 단계, S-15) ──

async function toForm(user: ReturnType<typeof userEvent.setup>) {
  await toNearby(user)
  await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
  return screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
}

/** 검사를 통과하는 입력(고양이만, 실내까지, 아니요) */
async function fillValid(user: ReturnType<typeof userEvent.setup>, name = '  새 테스트 카페  ') {
  await user.type(screen.getByRole('textbox', { name: '장소 이름' }), name)
  await user.click(screen.getByRole('radio', { name: '카페' }))
  await user.click(screen.getByRole('checkbox', { name: '고양이' }))
  await user.click(screen.getByRole('radio', { name: '실내까지' }))
  await user.click(screen.getByRole('radio', { name: '아니요' }))
}

/** 다음 제보 전송 응답을 붙잡아 둔다. */
function holdSubmit() {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.post(
      '*/api/place-submissions',
      async () => {
        await gate
      },
      { once: true },
    ),
  )
  return () => act(() => release())
}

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

const submitButton = () => screen.getByRole('button', { name: /^(제보 등록|등록하는 중…)$/ })
const posts = (seen: string[]) => submissionRequests(seen).filter((r) => r.startsWith('POST'))

describe('입력 단계(S-08)', () => {
  it('위치 확인·이름·카테고리 6종·리뷰 항목·고정 안내가 있고, 지도에서 보기는 확인 위치로 지도를 옮긴다 (AC-F-S-10-1·2·5, AC-F-S-12-1)', async () => {
    const user = await renderSignedIn()
    expect(await toForm(user)).toHaveFocus()

    expect(screen.getByText('제보 위치')).toBeInTheDocument()
    expect(screen.getByText('지도에 표시한 핀 위치예요.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '장소 이름' })).toHaveValue('')
    expect(screen.getByText('0/100')).toBeInTheDocument()
    const category = screen.getByRole('group', { name: '카테고리' })
    expect(within(category).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual([
      '카페', '식당', '공원', '숙소', '관광지', '문화시설',
    ])
    expect(screen.getByRole('region', { name: '리뷰' })).toBeInTheDocument()
    for (const legend of ['함께 간 반려동물', '함께 들어간 구역', '또 가고 싶나요?']) {
      expect(screen.getByRole('group', { name: legend })).toBeInTheDocument()
    }
    expect(screen.getByRole('textbox', { name: /한 줄 후기/ })).toBeInTheDocument()
    expect(submitButton()).toHaveAccessibleDescription('등록한 뒤에는 장소 이름·카테고리·위치를 고칠 수 없어요. 리뷰는 나중에 고칠 수 있어요.')
    expect(map()).toHaveAttribute('data-pinned', `제보 위치@${SUBMISSION_CENTER.lat},${SUBMISSION_CENTER.lng}`)

    act(() => useMapStore.getState().setCenter({ lat: 1, lng: 2 }))
    await user.click(screen.getByRole('button', { name: '지도에서 보기' }))
    expect(useMapStore.getState().center).toEqual(SUBMISSION_CENTER)
  })

  it('강아지를 고르면 강아지 크기 묶음이 나타난다(기존 리뷰 폼과 같음)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    expect(screen.queryByRole('group', { name: '강아지 크기' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: '강아지' }))
    expect(screen.getByRole('group', { name: '강아지 크기' })).toBeInTheDocument()
  })
})

describe('입력 검증(S-09)', () => {
  it('아무것도 고르지 않고 누르면 확인 창 없이 요청 0건, 이름·카테고리 오류와 리뷰 첫 오류 한 줄이 함께 보이고 이름으로 포커스한다 (AC-F-S-11-1·3·5·7, AC-F-S-12-2)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await user.click(submitButton())

    const name = screen.getByRole('textbox', { name: '장소 이름' })
    expect(name).toHaveFocus()
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(name).toHaveAccessibleDescription('확인 필요: 장소 이름을 입력해 주세요.')
    expect(screen.getByRole('group', { name: '카테고리' })).toHaveAccessibleDescription('확인 필요: 카테고리를 골라 주세요.')
    const reviewAlerts = within(screen.getByRole('region', { name: '리뷰' })).getAllByRole('alert')
    expect(reviewAlerts.map((a) => a.textContent)).toEqual(['확인 필요: 함께 간 반려동물을 골라 주세요.'])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(posts(seen)).toEqual([])
  })

  it('이름이 앞뒤 공백을 뺀 뒤 101자면 오류, 리뷰만 틀리면 리뷰 첫 오류 항목으로 포커스한다 (AC-F-S-11-2·4)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    const name = screen.getByRole('textbox', { name: '장소 이름' })
    await user.click(name)
    await user.paste(`  ${'가'.repeat(101)}  `)
    await user.click(screen.getByRole('radio', { name: '카페' }))
    await user.click(submitButton())
    expect(screen.getByText('장소 이름은 100자까지 쓸 수 있어요.')).toBeInTheDocument()
    expect(name).toHaveFocus()

    await user.clear(name)
    await user.paste('가'.repeat(100))
    await user.click(screen.getByRole('checkbox', { name: '강아지' }))
    await user.click(submitButton())
    expect(screen.queryByText('장소 이름은 100자까지 쓸 수 있어요.')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('확인 필요: 함께 간 강아지 크기를 골라 주세요.')
    expect(screen.getByRole('checkbox', { name: '소형' })).toHaveFocus()
    expect(posts(seen)).toEqual([])
  })
})

describe('전송(S-10)과 결과', () => {
  it('앞뒤 공백을 뺀 이름·근처 확인 좌표·리뷰로 1건 보내고, 201이면 흐름을 닫고 그 장소 상세를 열며 목록을 다시 불러온다 (AC-F-S-10-3, 11-6, 13-1·2, 14-4)', async () => {
    const seen = recordRequests()
    const bodies = recordSubmitBodies()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)

    const release = holdSubmit()
    await user.dblClick(submitButton())
    expect(submitButton()).toHaveTextContent('등록하는 중…')
    expect(submitButton()).toBeDisabled()
    expect(submitButton()).toHaveAttribute('aria-busy', 'true')
    for (const label of ['그만두기', '위치 바꾸기', '지도에서 보기']) expect(screen.getByRole('button', { name: label })).toBeDisabled()
    // 전송 중 마커 클릭은 무시한다.
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(screen.getByRole('region', { name: '장소 제보' })).toBeInTheDocument()

    const placesBefore = seen.filter((r) => r.startsWith('GET /api/places?')).length
    release()
    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(map()).toHaveAttribute('data-pinned', '')
    expect(posts(seen)).toHaveLength(1)
    expect(bodies).toEqual([
      {
        name: '새 테스트 카페',
        category: 'CAFE',
        lat: SUBMISSION_CENTER.lat,
        lng: SUBMISSION_CENTER.lng,
        review: { pets: ['CAT'], sizes: [], visitedArea: 'INDOOR', revisit: false },
      },
    ])
    await waitFor(() => expect(seen.filter((r) => r.startsWith('GET /api/places?')).length).toBeGreaterThan(placesBefore))
  })

  it('위치를 바꿔 다시 확인하면 입력은 남고, 전송 좌표는 마지막 근처 확인 좌표다 (AC-F-S-7-2)', async () => {
    const bodies = recordSubmitBodies()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)

    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    act(() => useMapStore.getState().setCenter(EMPTY_SPOT))
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await user.click(await screen.findByRole('button', { name: '장소 정보 입력하기' }))
    expect(screen.getByRole('textbox', { name: '장소 이름' })).toHaveValue('  새 테스트 카페  ')

    await user.click(submitButton())
    await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })
    expect(bodies).toEqual([expect.objectContaining({ lat: EMPTY_SPOT.lat, lng: EMPTY_SPOT.lng })])
  })

  it('필터에 맞지 않아 목록에 없는 새 장소도 상세가 열리고 지도는 상세 좌표로 간다 (AC-F-S-14-5)', async () => {
    const user = await renderSignedIn()
    await user.click(screen.getByRole('button', { name: '강아지' }))
    await toForm(user)
    await fillValid(user) // 고양이만 → 강아지 필터에 맞지 않음

    await user.click(submitButton())
    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    await waitFor(() => expect(map()).toHaveAttribute('data-selected-position', `${SUBMISSION_CENTER.lat},${SUBMISSION_CENTER.lng}`))
  })
})

describe('전송 실패(S-15)', () => {
  it.each([
    ['400', 400, '입력한 내용을 확인해 주세요.'],
    ['네트워크 오류', 'network', '등록하지 못했어요. 잠시 후 다시 시도해 주세요.'],
  ] as const)('%s면 [제보 등록] 위 오류 띠로 포커스하고 입력을 지키며, 상세·목록 갱신 없이 다시 보낼 수 있다 (AC-F-S-17-1·3·4, AC-F-S-13-3)', async (_, failure, text) => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    const placesBefore = seen.filter((r) => r.startsWith('GET /api/places')).length
    failOnce('post', '/api/place-submissions', failure)
    await user.click(submitButton())

    const band = await screen.findByRole('alert')
    expect(band).toHaveTextContent(text)
    expect(band).toHaveFocus()
    expect(screen.getByRole('textbox', { name: '장소 이름' })).toHaveValue('  새 테스트 카페  ')
    expect(screen.getByRole('radio', { name: '카페' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '고양이' })).toBeChecked()
    expect(submitButton()).toBeEnabled()
    expect(screen.getByRole('region', { name: '장소 제보' })).toBeInTheDocument()
    expect(map()).toHaveAttribute('data-pinned', `제보 위치@${SUBMISSION_CENTER.lat},${SUBMISSION_CENTER.lng}`)
    expect(seen.filter((r) => r.startsWith('GET /api/places')).length).toBe(placesBefore)

    await user.click(submitButton())
    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    expect(posts(seen)).toHaveLength(2)
  })

  it('실패 띠가 [제보 등록] 앞에 끼어들면 버튼까지 보이도록 스크롤하고 포커스는 띠에 남긴다 (BUG-Q7-02, S-15 N-03)', async () => {
    // jsdom에는 레이아웃이 없다. 어느 요소를 보이게 하려 했는지만 확인한다.
    const scrollIntoView = spyScrollIntoView()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    failOnce('post', '/api/place-submissions', 'network')
    await user.click(submitButton())

    const band = await screen.findByRole('alert')
    expect(band).toHaveFocus()
    const submit = submitButton()
    expect(scrollIntoView.mock.contexts).toContain(submit)
    expect(scrollIntoView.mock.calls[scrollIntoView.mock.contexts.indexOf(submit)]).toEqual([{ block: 'nearest' }])
    const submitScrolls = () => scrollIntoView.mock.contexts.filter((el) => el === submitButton()).length
    const afterFirstFailure = submitScrolls()

    // 띠가 그대로인 채 다시 그려질 때(입력 한 글자)는 스크롤하지 않는다. 띠가 새로 뜰 때만 맞춘다.
    await user.type(screen.getByRole('textbox', { name: '장소 이름' }), '가')
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(submitScrolls()).toBe(afterFirstFailure)
    const beforeRetry = submitScrolls()

    // 다시 실패하면 띠가 새로 떠서 다시 맞춘다.
    failOnce('post', '/api/place-submissions', 'network')
    await user.click(submit)
    await waitFor(() => expect(submitScrolls()).toBeGreaterThan(beforeRetry))
    expect(screen.getByRole('alert')).toHaveFocus()
  })

  it('401이면 C-10과 입력을 지키고 버튼은 활성이다. 비로그인으로 다시 누르면 요청 없이 같은 자리 띠가 C-01로 바뀐다 (AC-F-S-17-2)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    expireMockSession()
    await user.click(submitButton())

    const lost = await screen.findByRole('alert')
    expect(lost).toHaveTextContent('로그인이 풀렸어요. 다시 로그인해 주세요.')
    expect(lost).toHaveFocus()
    expect(useSession.getState().status).toBe('signedOut')
    // 401 화면에서는 단계 맨 위 C-01 대신 C-10만 있다.
    expect(screen.queryByText(C01)).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '장소 이름' })).toHaveValue('  새 테스트 카페  ')
    expect(submitButton()).toBeEnabled()
    expect(posts(seen)).toHaveLength(1)

    await user.click(submitButton())
    expect(screen.queryByText('로그인이 풀렸어요. 다시 로그인해 주세요.')).not.toBeInTheDocument()
    const bands = screen.getAllByText(C01).map((p) => p.closest('.notice-band') as HTMLElement)
    // 단계 맨 위(파생)와 [제보 등록] 바로 위, 두 자리에 보이고 포커스는 등록 버튼 위 띠에 있다.
    expect(bands).toHaveLength(2)
    expect(bands[1]).toHaveFocus()
    expect(posts(seen)).toHaveLength(1)
  })

  it('입력 중 로그아웃되면 단계 맨 위 C-01이 보이고, 제보 등록은 요청 없이 등록 버튼 위 C-01로 포커스한다 (S-08 비로그인)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    act(() => useSession.getState().signOut())
    expect(screen.getByText(C01)).toBeInTheDocument()

    await user.click(submitButton())
    const bands = screen.getAllByText(C01).map((p) => p.closest('.notice-band') as HTMLElement)
    expect(bands).toHaveLength(2)
    expect(bands[1]).toHaveFocus()
    expect(posts(seen)).toEqual([])
  })
})

describe('입력 단계의 중단 확인(S-14)', () => {
  it('입력이 있으면 그만두기는 확인을 띄우고 계속 쓰기에 포커스한다. 계속 쓰기·Esc는 그대로, 버리기는 목록으로 (AC-F-S-18-1)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await user.type(screen.getByRole('textbox', { name: '장소 이름' }), '초코네')

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    const box = screen.getByRole('group', { name: '입력한 내용을 버릴까요?' })
    expect(within(box).getByRole('button', { name: '계속 쓰기' })).toHaveFocus()
    await user.click(within(box).getByRole('button', { name: '계속 쓰기' }))
    expect(screen.queryByRole('group', { name: '입력한 내용을 버릴까요?' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: '장소 이름' })).toHaveValue('초코네')

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: '입력한 내용을 버릴까요?' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await user.click(screen.getByRole('button', { name: '버리기' }))
    expect(await screen.findByRole('list', { name: '장소 목록' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
  })

  it('입력이 있을 때 마커를 누르면 확인 뒤 버리기면 그 장소 상세로 간다 (P-C-06)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await user.click(screen.getByRole('checkbox', { name: '고양이' }))

    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(screen.getByRole('group', { name: '입력한 내용을 버릴까요?' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '버리기' }))
    expect(await screen.findByRole('heading', { level: 2, name: PARK.name })).toBeInTheDocument()
  })

  it('입력이 없으면 그만두기는 묻지 않고 닫힌다 (AC-F-S-18-2)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(screen.queryByRole('group', { name: '입력한 내용을 버릴까요?' })).not.toBeInTheDocument()
    expect(await screen.findByRole('list', { name: '장소 목록' })).toBeInTheDocument()
  })
})

describe('결과를 버린 뒤 다시 로그인됨(dev-lead 결재 9.1, 디자인 팀장 조건)', () => {
  it('같은 좌표로 다시 조회해 S-04를 거치고, C-01은 바로 사라지며 포커스는 옮기지 않는다', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await startPick(user)
    const release = holdNearby()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByText('핀 근처에 등록된 장소를 확인하는 중…')
    act(() => useSession.getState().signOut())
    release()
    await screen.findByText(C01)
    await waitFor(() => expect(screen.queryByText('핀 근처에 등록된 장소를 확인하는 중…')).not.toBeInTheDocument())

    // 포커스가 어디 있든(여기서는 위치 바꾸기) 다시 로그인돼도 그대로여야 한다.
    const change = screen.getByRole('button', { name: '위치 바꾸기' })
    act(() => change.focus())
    const releaseAgain = holdNearby()
    await act(async () => {
      await signIn()
    })

    expect(screen.queryByText(C01)).not.toBeInTheDocument()
    expect(screen.getByText('핀 근처에 등록된 장소를 확인하는 중…')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('button', { name: '위치 바꾸기' })).toHaveFocus()

    releaseAgain()
    expect(await screen.findByRole('list', { name: '근처 장소' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '위치 바꾸기' })).toHaveFocus()
    const nearbyCalls = `GET /api/place-submissions/nearby?lat=${SUBMISSION_CENTER.lat}&lng=${SUBMISSION_CENTER.lng}`
    expect(submissionRequests(seen)).toEqual([nearbyCalls, nearbyCalls])
  })
})

describe('결과를 버린 뒤 다시 로그인됨 — 다시 조회가 실패', () => {
  it('실패는 alert로 알리고 포커스는 옮기지 않으며, 다시 시도·위치 바꾸기를 쓸 수 있다', async () => {
    const user = await renderSignedIn()
    await startPick(user)
    const release = holdNearby()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByText('핀 근처에 등록된 장소를 확인하는 중…')
    act(() => useSession.getState().signOut())
    release()
    await screen.findByText(C01)

    const change = screen.getByRole('button', { name: '위치 바꾸기' })
    act(() => change.focus())
    failOnce('get', '/api/place-submissions/nearby', 'network')
    await act(async () => {
      await signIn()
    })

    expect(await screen.findByRole('alert')).toHaveTextContent('근처 장소를 확인하지 못했어요. 다시 시도해 주세요.')
    expect(screen.getByRole('button', { name: '위치 바꾸기' })).toHaveFocus()
    await user.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByRole('list', { name: '근처 장소' })).toBeInTheDocument()
  })
})

describe('빈 목록 보조 진입점(S-00 빈 데이터, dev-lead 결재 9.2)', () => {
  const listEntry = async () => {
    const message = (await screen.findByText('이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.')).closest('.list-message') as HTMLElement
    expect(within(message).getByText('찾는 곳이 없나요?')).toBeInTheDocument()
    return within(message).getByRole('button', { name: '장소 제보' })
  }

  it('로그인 상태면 머리 진입점처럼 위치 고르기를 연다', async () => {
    const user = await renderSignedIn(EMPTY_SPOT)
    await user.click(await listEntry())
    expect(await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toHaveFocus()
  })

  it('비로그인이면 요청 없이 C-01 띠로 포커스를 옮기고, 다시 눌러도 같은 띠다', async () => {
    useSession.setState({ accessToken: null, status: 'signedOut' })
    useMapStore.setState({ center: { ...EMPTY_SPOT }, explored: true })
    const seen = recordRequests()
    const user = userEvent.setup()
    renderWithQuery(<App />)

    await user.click(await listEntry())
    expect(bandOf(C01)).toHaveFocus()
    await user.click(await listEntry())
    expect(bandOf(C01)).toHaveFocus()
    expect(screen.getAllByText(C01)).toHaveLength(1)
    expect(submissionRequests(seen)).toEqual([])
  })

  it('지도가 준비되지 않았으면 비활성이고 이유 줄은 머리에만 있다', async () => {
    await signIn()
    useMapStore.setState({ center: { ...EMPTY_SPOT }, explored: true, mapStatus: 'loading' })
    renderWithQuery(<App />)
    expect(await listEntry()).toBeDisabled()
    expect(screen.getAllByText('지도를 불러온 뒤 제보할 수 있어요.')).toHaveLength(1)
  })
})

// ---- 결과 착지(S-11~S-13, dev-lead 결재 9.5) ----

/** 목업 회원(나)의 리뷰. 기본은 강아지·소형·일부 구역·또 가고 싶음으로, fillValid 입력(고양이·실내까지·아니요)과 다르다. */
function myReview(placeId: number, overrides: Partial<MockReview> = {}): MockReview {
  return {
    id: 501,
    nickname: MOCK_MEMBER.nickname,
    pets: ['DOG'],
    sizes: ['SMALL'],
    visitedArea: 'PARTIAL',
    revisit: true,
    comment: '예전에 쓴 리뷰',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    hidden: false,
    placeId,
    memberId: MOCK_MEMBER.id,
    ...overrides,
  }
}

/** 다음 제보 전송에 리뷰를 만들지 않고 정해진 결과만 돌려준다(서버 리뷰 저장 실패, P-S-29). */
function answerSubmit(result: { placeId: number; linkedToExisting: boolean }) {
  server.use(http.post('*/api/place-submissions', () => HttpResponse.json(result, { status: 201 }), { once: true }))
}

/** 경로에 part가 든 목업 응답이 나간 뒤 화면이 그 응답을 반영할 틈을 준다. */
function afterResponse(part: string) {
  const sent = new Promise<void>((resolve) => {
    server.events.on('response:mocked', ({ request }) => {
      if (request.url.includes(part)) resolve()
    })
  })
  return async () => {
    await sent
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  }
}

const detailBox = () => screen.getByRole('region', { name: '장소 상세' })
const landingBands = () => Array.from(document.querySelectorAll<HTMLElement>('.notice-band--above'))
const writeForm = () => screen.queryByRole('button', { name: '등록' })
const FIX = '입력한 내용으로 내 리뷰 고치기'
const C06 = '제보한 장소가 지도에 등록됐어요.'
const C07 = '같은 장소가 이미 있어 그 장소에 연결했어요.'
const A07 = '전에 쓴 리뷰가 있었다면 그 리뷰가 그대로예요.'
const C04 = '이미 이 장소에 리뷰를 썼어요. 내 리뷰를 고칠 수 있어요.'

/** 띠는 상세 상자 밖, 바로 위에 있다(정정 C). */
function expectAboveDetail(band: HTMLElement) {
  expect(detailBox()).not.toContainElement(band)
  expect(band.compareDocumentPosition(detailBox()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
}

async function pickCafe(user: ReturnType<typeof userEvent.setup>) {
  await toNearby(user)
  await user.click(await screen.findByRole('button', { name: /^테스트 제보 카페, 카페/ }))
  return screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })
}

describe('근처 장소 선택 결과(S-12)', () => {
  it('내 리뷰가 없으면 띠 없이 리뷰 쓰기 폼이 바로 열려 있다 (AC-F-S-8-2)', async () => {
    const user = await renderSignedIn()
    await pickCafe(user)

    expect(await screen.findByRole('button', { name: '등록' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: '함께 간 반려동물' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '리뷰 쓰기' })).not.toBeInTheDocument()
    expect(landingBands()).toEqual([])
    expect(screen.queryByText(C04)).not.toBeInTheDocument()
  })

  it('내 리뷰가 있으면 쓰기 폼 없이 내 리뷰와 상세 위 정보 띠 C-04가 보이고 띠로 포커스한다. ✕로 닫으면 상세 이름으로 포커스한다 (AC-F-S-8-3)', async () => {
    seedMockReviews([myReview(CAFE.id)])
    const user = await renderSignedIn()
    await pickCafe(user)

    await screen.findByText(C04)
    const band = bandOf(C04)
    expect(band).toHaveAttribute('role', 'status')
    expect(band).toHaveClass('notice-band--info')
    await waitFor(() => expect(band).toHaveFocus())
    expectAboveDetail(band)
    expect(await screen.findByRole('article', { name: '내 리뷰' })).toBeInTheDocument()
    expect(writeForm()).not.toBeInTheDocument()
    expect(within(band).queryByRole('button', { name: FIX })).not.toBeInTheDocument()

    await user.click(within(band).getByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText(C04)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: '테스트 제보 카페' })).toHaveFocus()
  })

  it('마커로 제보를 닫고 연 장소는 결과 착지가 아니다(띠·쓰기 폼 없음)', async () => {
    seedMockReviews([myReview(PARK.id)])
    const user = await renderSignedIn()
    await startPick(user)
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 제보 공원' })).toBeInTheDocument()
    expect(await screen.findByRole('article', { name: '내 리뷰' })).toBeInTheDocument()
    expect(landingBands()).toEqual([])
  })
})

describe('결과 — 새 장소 등록(S-11)', () => {
  it('C-06 띠가 상세 위에 보이고 포커스가 가며, 상세에 사용자 제보 표시와 방금 쓴 내 리뷰가 있다 (AC-F-S-14-1~3)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    await user.click(submitButton())

    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    const band = bandOf(C06)
    expect(band).toHaveAttribute('role', 'status')
    expect(band).toHaveClass('notice-band--success')
    expect(within(band).getByText('완료')).toBeInTheDocument()
    await waitFor(() => expect(band).toHaveFocus())
    expectAboveDetail(band)
    expect(screen.queryByText(C07)).not.toBeInTheDocument()
    expect(within(detailBox()).getByText('사용자 제보')).toBeInTheDocument()
    const mine = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(mine).getByText(/고양이/)).toBeInTheDocument()
    expect(writeForm()).not.toBeInTheDocument()
    expect(within(band).queryByRole('button', { name: FIX })).not.toBeInTheDocument()
  })

  it('서버가 리뷰를 저장하지 못해 내 리뷰가 없으면 띠는 그대로 두고 리뷰 쓰기 폼을 바로 연다 (P-S-29)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    answerSubmit({ placeId: CAFE.id, linkedToExisting: false })
    await user.click(submitButton())

    expect(await screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: '등록' })).toBeInTheDocument()
    expect(bandOf(C06)).toBeInTheDocument()
  })

  it('상세를 불러오지 못하면 기존 상세 오류를 보이고 띠는 그대로다 (P-S-23)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    answerSubmit({ placeId: 9999, linkedToExisting: false })
    server.use(http.get('*/api/places/9999', () => HttpResponse.json({ status: 404, title: 'Not Found' }, { status: 404 })))
    await user.click(submitButton())

    expect(await screen.findByText('장소를 찾을 수 없어요.')).toBeInTheDocument()
    expect(bandOf(C06)).toBeInTheDocument()
  })

  it.each([
    ['다른 장소 선택(마커)', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: '지도 마커 선택' }))],
    ['상세 닫기', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: '상세 닫기' }))],
  ])('%s이면 결과 띠가 사라진다', async (_label, act) => {
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    await user.click(submitButton())
    await screen.findByText(C06)

    await act(user)
    await waitFor(() => expect(screen.queryByText(C06)).not.toBeInTheDocument())
    expect(landingBands()).toEqual([])
  })

  // 착지는 상세가 열린 동안만 산다. 그동안 필터 칩은 두 폭 모두 화면에 없어 필터 변경 경로가 없다(명세 3.2, C2 E42)
  it('등록 착지 상세가 열린 동안 필터 칩은 접근성 트리에 없다(화면에 필터 변경 경로 없음). 결과 띠는 그대로다', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    await user.click(submitButton())
    await screen.findByText(C06)

    expect(screen.queryByRole('button', { name: '고양이' })).not.toBeInTheDocument()
    expect(screen.getByText(C06)).toBeInTheDocument()
  })
})

describe('결과 띠 — 진입점', () => {
  // 착지 상세가 열린 동안 데스크톱 머리 [장소 제보]는 숨는다(명세 3.2). 상세 중 진입은 모바일 메뉴 [장소 제보]로 본다(C2 E43)
  it('진입점을 누르면 결과 띠를 내린다. 제보 중 마커로 같은 장소를 다시 열어도 띠가 다시 나오지 않는다', async () => {
    setMobileViewport()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    answerSubmit({ placeId: PARK.id, linkedToExisting: false })
    await user.click(submitButton())
    await screen.findByText(C06)

    await user.click(screen.getByRole('button', { name: '메뉴' }))
    await user.click(within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', { name: '장소 제보' }))
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    // 마커(9002 = 방금 등록 결과 장소)로 제보를 닫고 그 장소를 연다.
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 제보 공원' })).toBeInTheDocument()
    expect(screen.queryByText(C06)).not.toBeInTheDocument()
    expect(landingBands()).toEqual([])
  })
})

describe('결과 — 기존 장소에 연결(S-13, D-7 A안)', () => {
  it.each([
    ['보이는 내 리뷰', false],
    ['숨김인 내 리뷰(v2 4절)', true],
  ])('%s가 있으면 C-07과 A-07, 고치기 버튼이 보이고, 누르면 띠가 닫히며 입력값이 채워진 수정 폼과 W-24가 보인다 (AC-F-S-15-1·2, AC-F-S-16-1)', async (_label, hidden) => {
    seedMockReviews([myReview(CAFE.id, { hidden })])
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user, '테스트 제보 카페')
    await user.click(submitButton())

    expect(await screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })).toBeInTheDocument()
    const band = bandOf(C07)
    expect(band).toHaveAttribute('role', 'status')
    expect(within(band).getByText(A07)).toBeInTheDocument()
    expect(screen.queryByText(C06)).not.toBeInTheDocument()
    await waitFor(() => expect(band).toHaveFocus())
    expectAboveDetail(band)
    // 예전 리뷰가 그대로다(서버는 새 리뷰를 만들지 않았다).
    const mine = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(mine).getByText('예전에 쓴 리뷰')).toBeInTheDocument()

    await user.click(await within(band).findByRole('button', { name: FIX }))
    expect(screen.queryByText(C07)).not.toBeInTheDocument()
    expect(screen.getByText("방금 입력한 내용을 채워 두었어요. '수정 완료'를 눌러야 내 리뷰가 바뀌어요.")).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '고양이' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '강아지' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: '실내까지' })).toBeChecked()
    expect(screen.getByRole('radio', { name: '아니요' })).toBeChecked()
    // 수정 완료를 누르기 전에는 바꾸지 않는다.
    expect(seen.filter((r) => r.startsWith('PUT '))).toEqual([])

    await user.click(screen.getByRole('button', { name: '수정 완료' }))
    await waitFor(() => expect(seen.filter((r) => r.startsWith('PUT '))).toEqual(['PUT /api/reviews/501']))
  })

  it('전송 중 리뷰를 고쳐도 고치기 폼에는 실제로 보낸 값이 채워진다 (Codex 리뷰 2 #4, S-13)', async () => {
    seedMockReviews([myReview(CAFE.id)])
    const bodies = recordSubmitBodies()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user, '테스트 제보 카페')
    const release = holdSubmit()
    await user.click(submitButton())
    expect(submitButton()).toHaveTextContent('등록하는 중…')
    // 전송 중에도 입력은 잠기지 않는다(S-10). 보낸 뒤에 리뷰 항목을 바꾼다.
    await user.click(screen.getByRole('checkbox', { name: '강아지' }))
    await user.click(screen.getByRole('radio', { name: '예' }))
    release()

    expect(await screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })).toBeInTheDocument()
    await user.click(await within(bandOf(C07)).findByRole('button', { name: FIX }))
    expect(bodies).toHaveLength(1)
    expect(screen.getByRole('checkbox', { name: '고양이' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '강아지' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: '아니요' })).toBeChecked()
  })

  it('고치기 폼에서 취소하면 예전 리뷰가 그대로다', async () => {
    seedMockReviews([myReview(CAFE.id)])
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user, '테스트 제보 카페')
    await user.click(submitButton())
    await user.click(await screen.findByRole('button', { name: FIX }))
    await user.click(await screen.findByRole('button', { name: '취소' }))

    const mine = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(mine).getByText('예전에 쓴 리뷰')).toBeInTheDocument()
    expect(seen.filter((r) => r.startsWith('PUT '))).toEqual([])
  })

  it('내 리뷰가 없으면 둘째 줄과 고치기 버튼 없이 리뷰 쓰기 폼을 연다 (AC-F-S-15-3, S-13 빈 데이터)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user, '테스트 제보 카페')
    answerSubmit({ placeId: CAFE.id, linkedToExisting: true })
    await user.click(submitButton())

    expect(await screen.findByRole('button', { name: '등록' })).toBeInTheDocument()
    const band = bandOf(C07)
    expect(within(band).queryByText(A07)).not.toBeInTheDocument()
    expect(within(band).queryByRole('button', { name: FIX })).not.toBeInTheDocument()
  })

  it('상세를 불러오지 못하면 기존 오류, 띠 유지, 고치기 버튼 없음 (P-S-23)', async () => {
    seedMockReviews([myReview(CAFE.id)])
    server.use(http.get(`*/api/places/${CAFE.id}`, () => HttpResponse.json({ status: 404, title: 'Not Found' }, { status: 404 })))
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user, '테스트 제보 카페')
    answerSubmit({ placeId: CAFE.id, linkedToExisting: true })
    // 내 리뷰는 있다고 확인된 뒤에도 버튼이 없어야 한다.
    const myReviewSettled = afterResponse(`/api/members/me/reviews?placeId=${CAFE.id}`)
    await user.click(submitButton())

    expect(await screen.findByText('장소를 찾을 수 없어요.')).toBeInTheDocument()
    await myReviewSettled()
    const band = bandOf(C07)
    expect(within(band).getByText(A07)).toBeInTheDocument()
    expect(within(band).queryByRole('button', { name: FIX })).not.toBeInTheDocument()
  })
})

// ---- 근처 확인 status 영역(디자인 팀장 결정: 영역 하나를 S-04부터 두고 글만 바꾼다) ----

const CHECKING = '핀 근처에 등록된 장소를 확인하는 중…'

/** S-04를 붙잡아 둔 채 status 영역을 돌려준다. */
async function holdAtChecking(user: ReturnType<typeof userEvent.setup>, respond?: () => Response | undefined) {
  await startPick(user)
  const release = holdNearby(respond)
  await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
  const region = await screen.findByText(CHECKING)
  expect(region).toHaveAttribute('role', 'status')
  return { region, release }
}

describe('근처 확인 status 영역', () => {
  it('S-04 → S-06: 같은 영역의 글만 바뀌고, 근처 목록은 영역 밖에 있다', async () => {
    const user = await renderSignedIn()
    const { region, release } = await holdAtChecking(user)

    release()
    const list = await screen.findByRole('list', { name: '근처 장소' })
    expect(region).toBeInTheDocument()
    expect(region).toHaveAttribute('role', 'status')
    expect(region).toHaveTextContent(/^이미 지도에 있는 장소인가요\?$/)
    expect(region).not.toContainElement(list)
    expect(within(step()).getAllByRole('status')).toEqual([region])
  })

  it('S-04 → S-05: 같은 영역의 글만 바뀐다', async () => {
    const user = await renderSignedIn(EMPTY_SPOT)
    const { region, release } = await holdAtChecking(user)

    release()
    await screen.findByRole('button', { name: '장소 정보 입력하기' })
    expect(region).toBeInTheDocument()
    expect(region).toHaveAttribute('role', 'status')
    expect(region).toHaveTextContent(/^근처에 등록된 장소가 없어요$/)
  })

  it('S-07이면 영역은 남되 글이 비고, 실패는 alert 띠가 알린다', async () => {
    const user = await renderSignedIn()
    const { region, release } = await holdAtChecking(user, () => HttpResponse.error())

    release()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('근처 장소를 확인하지 못했어요. 다시 시도해 주세요.')
    expect(region).toBeInTheDocument()
    expect(region).toHaveAttribute('role', 'status')
    expect(region).toHaveTextContent(/^$/)
  })

  it('자동 재조회(결과를 버린 뒤 다시 로그인)에서도 같은 영역이 비었다가 S-04 → S-06 글로 바뀐다', async () => {
    const user = await renderSignedIn()
    const { region, release } = await holdAtChecking(user)
    act(() => useSession.getState().signOut())
    release()
    await screen.findByText(C01)
    await waitFor(() => expect(region).toHaveTextContent(/^$/))

    const releaseAgain = holdNearby()
    await act(async () => {
      await signIn()
    })
    expect(region).toHaveTextContent(CHECKING)

    releaseAgain()
    const list = await screen.findByRole('list', { name: '근처 장소' })
    expect(region).toBeInTheDocument()
    expect(region).toHaveTextContent(/^이미 지도에 있는 장소인가요\?$/)
    expect(region).not.toContainElement(list)
  })

  it('자동 재조회가 실패하면 같은 영역이 비고 alert 띠가 알린다', async () => {
    const user = await renderSignedIn()
    const { region, release } = await holdAtChecking(user)
    act(() => useSession.getState().signOut())
    release()
    await screen.findByText(C01)

    const releaseAgain = holdNearby(() => HttpResponse.error())
    await act(async () => {
      await signIn()
    })
    expect(region).toHaveTextContent(CHECKING)
    releaseAgain()
    expect(await screen.findByRole('alert')).toHaveTextContent('근처 장소를 확인하지 못했어요. 다시 시도해 주세요.')
    expect(region).toBeInTheDocument()
    expect(region).toHaveTextContent(/^$/)
  })
})

// ---- 고치기 폼(F-S-16)의 포커스(디자인 팀장 결정 (가)) ----

describe('고치기 폼의 포커스', () => {
  async function openFixForm() {
    seedMockReviews([myReview(CAFE.id)])
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user, '테스트 제보 카페')
    await user.click(submitButton())
    await screen.findByRole('article', { name: '내 리뷰' })
    await user.click(await screen.findByRole('button', { name: FIX }))
    return user
  }
  const W24 = "방금 입력한 내용을 채워 두었어요. '수정 완료'를 눌러야 내 리뷰가 바뀌어요."

  it('폼이 열리면 W-24 문단으로 포커스가 가고, 폼은 aria-describedby로 W-24와 이어지며, Tab은 첫 입력으로 간다', async () => {
    const user = await openFixForm()
    const notice = screen.getByText(W24)
    await waitFor(() => expect(notice).toHaveFocus())
    expect(notice).toHaveAttribute('tabindex', '-1')
    const form = notice.closest('form') as HTMLFormElement
    expect(form).toHaveAccessibleDescription(W24)
    expect(form.getAttribute('aria-describedby')).toBe(notice.id)

    await user.tab()
    expect(screen.getByRole('checkbox', { name: '강아지' })).toHaveFocus()
  })

  it('취소하면 포커스가 내 리뷰의 [수정] 버튼으로 돌아간다', async () => {
    const user = await openFixForm()
    await user.click(screen.getByRole('button', { name: '취소' }))
    const mine = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(mine).getByRole('button', { name: '수정' })).toHaveFocus()
    expect(screen.queryByText(W24)).not.toBeInTheDocument()
  })
})

// ── 제보 테스트 보강(#12): 경계값, 미전송, 오류, 연속 클릭, 핀 이동, 반목표 1·2 ──

/** 이름 칸에 붙여 넣는다(긴 글을 빠르게 넣기 위해 type 대신 paste). */
async function pasteName(user: ReturnType<typeof userEvent.setup>, name: string) {
  const input = screen.getByRole('textbox', { name: '장소 이름' })
  await user.click(input)
  if (name !== '') await user.paste(name)
}

/** 이름 말고 카테고리와 리뷰를 검사를 통과하게 채운다. */
async function fillRest(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: '카페' }))
  await user.click(screen.getByRole('checkbox', { name: '고양이' }))
  await user.click(screen.getByRole('radio', { name: '실내까지' }))
  await user.click(screen.getByRole('radio', { name: '아니요' }))
}

describe('이름 경계값(AC-F-S-11-1·2·6, 반목표 2)', () => {
  it.each([
    ['0자', ''],
    ['공백만', '   \t  '],
    ['전각 공백만', '　　'],
  ])('%s면 이름 오류이고 요청이 0건이다. 다른 항목은 맞아도 보내지 않는다', async (_label, name) => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await pasteName(user, name)
    await fillRest(user)
    await user.click(submitButton())

    const input = screen.getByRole('textbox', { name: '장소 이름' })
    expect(input).toHaveAccessibleDescription('확인 필요: 장소 이름을 입력해 주세요.')
    expect(input).toHaveFocus()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(posts(seen)).toEqual([])
  })

  it('101자(공백 없이)면 이름 오류이고 요청이 0건이다', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await pasteName(user, '가'.repeat(101))
    await fillRest(user)
    await user.click(submitButton())

    expect(screen.getByRole('textbox', { name: '장소 이름' })).toHaveAccessibleDescription('확인 필요: 장소 이름은 100자까지 쓸 수 있어요.')
    expect(posts(seen)).toEqual([])
  })

  it.each([
    ['1자', '가', '가'],
    ['100자', '가'.repeat(100), '가'.repeat(100)],
    ['앞뒤 공백을 빼면 100자', `  ${'나'.repeat(100)}  `, '나'.repeat(100)],
  ])('%s는 통과해 1건 보내고, 보내는 이름은 앞뒤 공백을 뺀 값이다', async (_label, typed, sent) => {
    const seen = recordRequests()
    const bodies = recordSubmitBodies()
    const user = await renderSignedIn()
    await toForm(user)
    await pasteName(user, typed)
    await fillRest(user)
    await user.click(submitButton())

    expect(await screen.findByRole('region', { name: '장소 상세' })).toBeInTheDocument()
    expect(posts(seen)).toHaveLength(1)
    expect(bodies).toEqual([expect.objectContaining({ name: sent })])
  })
})

describe('리뷰 검증 실패는 전송하지 않는다(AC-F-S-11-4·5, 반목표 2)', () => {
  const NAME = '검증 테스트 카페'
  // 이름·카테고리는 맞고, 리뷰의 한 항목만 틀린 입력을 만든다.
  const cases: [string, (user: ReturnType<typeof userEvent.setup>) => Promise<void>, string, string][] = [
    [
      '반려동물을 고르지 않음',
      async (user) => {
        await user.click(screen.getByRole('radio', { name: '실내까지' }))
        await user.click(screen.getByRole('radio', { name: '아니요' }))
      },
      '확인 필요: 함께 간 반려동물을 골라 주세요.',
      '고양이',
    ],
    [
      '강아지인데 크기를 고르지 않음',
      async (user) => {
        await user.click(screen.getByRole('checkbox', { name: '강아지' }))
        await user.click(screen.getByRole('radio', { name: '실내까지' }))
        await user.click(screen.getByRole('radio', { name: '아니요' }))
      },
      '확인 필요: 함께 간 강아지 크기를 골라 주세요.',
      '소형',
    ],
    [
      '구역을 고르지 않음',
      async (user) => {
        await user.click(screen.getByRole('checkbox', { name: '고양이' }))
        await user.click(screen.getByRole('radio', { name: '아니요' }))
      },
      '확인 필요: 함께 들어간 구역을 골라 주세요.',
      '실내까지',
    ],
    [
      '재방문을 고르지 않음',
      async (user) => {
        await user.click(screen.getByRole('checkbox', { name: '고양이' }))
        await user.click(screen.getByRole('radio', { name: '실내까지' }))
      },
      '확인 필요: 또 가고 싶은지 골라 주세요.',
      '네',
    ],
    [
      '한 줄 후기가 201자',
      async (user) => {
        await user.click(screen.getByRole('checkbox', { name: '고양이' }))
        await user.click(screen.getByRole('radio', { name: '실내까지' }))
        await user.click(screen.getByRole('radio', { name: '아니요' }))
        await user.click(screen.getByRole('textbox', { name: /한 줄 후기/ }))
        await user.paste('가'.repeat(201))
      },
      '확인 필요: 한 줄 후기는 200자까지 쓸 수 있어요.',
      '',
    ],
  ]

  it.each(cases)('%s이면 첫 오류 한 줄만 보이고 요청이 0건이다', async (_label, fill, message) => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await pasteName(user, NAME)
    await user.click(screen.getByRole('radio', { name: '카페' }))
    await fill(user)
    await user.click(submitButton())

    const alerts = within(screen.getByRole('region', { name: '리뷰' })).getAllByRole('alert')
    expect(alerts.map((a) => a.textContent)).toEqual([message])
    // 이름·카테고리는 맞으니 그 오류는 없다.
    expect(screen.getByRole('textbox', { name: '장소 이름' })).not.toHaveAttribute('aria-invalid')
    expect(submitButton()).toBeEnabled()
    expect(posts(seen)).toEqual([])
  })

  it('고친 뒤 다시 누르면 그때 1건 보낸다', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await pasteName(user, NAME)
    await user.click(screen.getByRole('radio', { name: '카페' }))
    await user.click(submitButton())
    expect(posts(seen)).toEqual([])

    await user.click(screen.getByRole('checkbox', { name: '고양이' }))
    await user.click(screen.getByRole('radio', { name: '실내까지' }))
    await user.click(screen.getByRole('radio', { name: '아니요' }))
    await user.click(submitButton())
    expect(await screen.findByRole('region', { name: '장소 상세' })).toBeInTheDocument()
    expect(posts(seen)).toHaveLength(1)
  })
})

describe('전송 오류 — 401 뒤 다시 로그인하면 보낼 수 있다(AC-F-S-17-2)', () => {
  it('401로 로그인이 풀려도 입력을 지키고, 다시 로그인한 뒤 누르면 같은 입력을 1건 보낸다', async () => {
    const seen = recordRequests()
    const bodies = recordSubmitBodies()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    expireMockSession()
    await user.click(submitButton())
    await screen.findByText('로그인이 풀렸어요. 다시 로그인해 주세요.')
    expect(posts(seen)).toHaveLength(1)

    await signIn()
    // 추가 리뷰 1(T-8): 다시 누르기 전에 C-10 띠와 양식 안 [로그인]이 사라진다.
    await waitFor(() => expect(screen.queryByText('로그인이 풀렸어요. 다시 로그인해 주세요.')).not.toBeInTheDocument())
    expect(within(document.querySelector('.submission-form') as HTMLElement).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    await user.click(submitButton())
    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    expect(bodies).toHaveLength(2)
    expect(bodies[1]).toMatchObject({ name: '새 테스트 카페', category: 'CAFE' })
  })
})

describe('연속 클릭(AC-F-S-13-1, S-10)', () => {
  it('버튼이 비활성이 되기 전, 같은 틱에 제출이 두 번 와도 1건만 보낸다(ref 차단)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    const form = submitButton().closest('form') as HTMLFormElement
    const release = holdSubmit()

    // 바깥 act 안에서 두 번 보내면 React가 그 사이에 다시 그리지 않는다. 두 번째는 disabled 이전의 값(submitting=false)으로 들어온다.
    act(() => {
      fireEvent.submit(form)
      fireEvent.submit(form)
    })
    release()
    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    expect(posts(seen)).toHaveLength(1)
  })

  it('전송 중에 폼 제출 이벤트가 또 와도(비활성 버튼을 거치지 않아도) 1건만 보낸다', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    const release = holdSubmit()
    await user.click(submitButton())
    expect(submitButton()).toBeDisabled()

    fireEvent.submit(submitButton().closest('form') as HTMLFormElement)
    release()
    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    expect(posts(seen)).toHaveLength(1)
  })

  it('실패로 끝나면 다시 보낼 수 있다(차단이 풀린다)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    failOnce('post', '/api/place-submissions', 'network')
    await user.click(submitButton())
    await screen.findByRole('alert')

    await user.click(submitButton())
    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    expect(posts(seen)).toHaveLength(2)
  })
})

describe('핀을 옮긴 뒤 근처 재확인(AC-F-S-7-1, 반목표 1)', () => {
  it('근처 확인 화면에서 위치 바꾸기 → 다른 곳을 정하면 이전 결과 없이 새 좌표로 다시 확인한다', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toNearby(user)
    expect(await screen.findByRole('list', { name: '근처 장소' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    expect(useMapStore.getState().center).toEqual(SUBMISSION_CENTER)
    act(() => useMapStore.getState().setCenter(EMPTY_SPOT))
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))

    expect(await screen.findByText('근처에 등록된 장소가 없어요')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: '근처 장소' })).not.toBeInTheDocument()
    expect(map()).toHaveAttribute('data-pinned', `제보 위치@${EMPTY_SPOT.lat},${EMPTY_SPOT.lng}`)
    expect(submissionRequests(seen)).toEqual([
      `GET /api/place-submissions/nearby?lat=${SUBMISSION_CENTER.lat}&lng=${SUBMISSION_CENTER.lng}`,
      `GET /api/place-submissions/nearby?lat=${EMPTY_SPOT.lat}&lng=${EMPTY_SPOT.lng}`,
    ])
  })

  it('같은 자리를 다시 정해도 캐시를 쓰지 않고 다시 확인한다(그 사이 생긴 장소가 보인다)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toNearby(user)
    await screen.findByRole('list', { name: '근처 장소' })
    expect(screen.queryByText('테스트 새 근처 장소')).not.toBeInTheDocument()

    seedMockSubmittedPlace({ ...CAFE, id: 9300, name: '테스트 새 근처 장소', lat: SUBMISSION_CENTER.lat + 0.0001 }, OTHER_MEMBER_ID)
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))

    expect(await screen.findByText(/테스트 새 근처 장소/)).toBeInTheDocument()
    expect(submissionRequests(seen)).toHaveLength(2)
  })

  it('새 위치의 근처 조회가 실패하면 입력으로 갈 수 없고 전송도 0건이다(반목표 1)', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    act(() => useMapStore.getState().setCenter(EMPTY_SPOT))
    failOnce('get', '/api/place-submissions/nearby', 'network')
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))

    await screen.findByText('근처 장소를 확인하지 못했어요. 다시 시도해 주세요.')
    expect(screen.queryByRole('button', { name: '여기에 없어요' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '장소 정보 입력하기' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '제보 등록' })).not.toBeInTheDocument()
    expect(posts(seen)).toEqual([])
  })
})

describe('근처 확인 없이는 입력·전송으로 가지 못한다(AC-F-S-6-4, 반목표 1)', () => {
  it.each([
    ['확인 중', 'loading'],
    ['400', 400],
    ['네트워크 오류', 'network'],
  ] as const)('근처 조회가 %s이면 입력 단계 동작이 없고 POST도 0건이다', async (_label, mode) => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    let release = () => {}
    if (mode === 'loading') release = holdNearby()
    else failOnce('get', '/api/place-submissions/nearby', mode)
    await toNearby(user)

    if (mode !== 'loading') await screen.findByRole('alert')
    expect(screen.queryByRole('button', { name: '여기에 없어요' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '장소 정보 입력하기' })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '장소 이름' })).not.toBeInTheDocument()
    expect(posts(seen)).toEqual([])
    release()
  })

  it('근처 조회가 401이면 입력 단계 동작이 없고 POST도 0건이다', async () => {
    const seen = recordRequests()
    const user = await renderSignedIn()
    await startPick(user)
    expireMockSession()
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))

    await screen.findByText('로그인이 풀렸어요. 다시 로그인해 주세요.')
    expect(screen.queryByRole('button', { name: '여기에 없어요' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '장소 정보 입력하기' })).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: '장소 이름' })).not.toBeInTheDocument()
    expect(posts(seen)).toEqual([])
  })
})

// 데스크톱 상세 중에는 검색이 숨으므로(명세 3.2, C2 E20·E21) 떠 있는 검색 줄이 있는 모바일 폭에서 본다
describe('결과 착지는 검색 후보를 고르면 지워진다(디자인 2.3 사라지는 때)', () => {
  it('모바일: 새 장소 등록 뒤 검색 후보를 고르면 C-06 띠와 상세가 사라지고 지도가 후보로 간다', async () => {
    setMobileViewport()
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    await user.click(submitButton())
    await screen.findByText(C06)

    await user.type(screen.getByRole('combobox', { name: '지명 검색' }), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))

    await waitFor(() => expect(screen.queryByText(C06)).not.toBeInTheDocument())
    expect(landingBands()).toEqual([])
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(useMapStore.getState().center).toEqual({ lat: 37.5636, lng: 126.9826 })
  })

  it('모바일: 근처 장소를 골라 연 상세의 착지(쓰기 폼)도 검색 후보를 고르면 사라진다', async () => {
    setMobileViewport()
    const user = await renderSignedIn()
    await pickCafe(user)
    expect(await screen.findByRole('button', { name: '등록' })).toBeInTheDocument()

    await user.type(screen.getByRole('combobox', { name: '지명 검색' }), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))

    await waitFor(() => expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument())
    expect(writeForm()).not.toBeInTheDocument()
  })
})

// ---- #15 재작업(fe-manager #14 리뷰) ----

describe('고치기 초안은 한 번만 쓴다(fe-manager #14 지적 1)', () => {
  it('고치기 폼을 취소한 뒤 [수정]을 누르면 예전 리뷰 값으로 열리고 W-24가 없다', async () => {
    seedMockReviews([myReview(CAFE.id)])
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user, '테스트 제보 카페')
    await user.click(submitButton())
    await screen.findByRole('article', { name: '내 리뷰' })
    await user.click(await screen.findByRole('button', { name: FIX }))
    await user.click(await screen.findByRole('button', { name: '취소' }))

    const mine = await screen.findByRole('article', { name: '내 리뷰' })
    await user.click(within(mine).getByRole('button', { name: '수정' }))
    expect(screen.queryByText("방금 입력한 내용을 채워 두었어요. '수정 완료'를 눌러야 내 리뷰가 바뀌어요.")).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: '강아지' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: '고양이' })).not.toBeChecked()
    expect(screen.getByRole('radio', { name: '일부 구역' })).toBeChecked()
    expect(screen.getByDisplayValue('예전에 쓴 리뷰')).toBeInTheDocument()
  })
})

describe('취소·닫기 뒤 포커스(fe-manager #14 지적 3·7)', () => {
  it('일반 [수정] 폼을 취소해도 포커스가 [수정] 버튼으로 돌아간다', async () => {
    seedMockReviews([myReview(CAFE.id)])
    const user = await renderSignedIn()
    await pickCafe(user)
    const mine = await screen.findByRole('article', { name: '내 리뷰' })
    await user.click(within(mine).getByRole('button', { name: '수정' }))
    await user.click(screen.getByRole('button', { name: '취소' }))

    const after = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(after).getByRole('button', { name: '수정' })).toHaveFocus()
  })

  it('상세를 불러오지 못해 이름이 없으면 결과 띠 ✕는 포커스를 [상세 닫기]로 돌려준다 (P-S-23)', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    answerSubmit({ placeId: 9999, linkedToExisting: false })
    server.use(http.get('*/api/places/9999', () => HttpResponse.json({ status: 404, title: 'Not Found' }, { status: 404 })))
    await user.click(submitButton())
    await screen.findByText('장소를 찾을 수 없어요.')

    await user.click(within(bandOf(C06)).getByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText(C06)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '상세 닫기' })).toHaveFocus()
  })

  // 데스크톱 상세 동안은 머리 [장소 제보]가 숨으므로(명세 3.2, C2 E40) 상세 중 S-02는 모바일 메뉴 [장소 제보]로 띄운다
  it('S-02 띠 ✕: 상세가 없으면 머리 진입점, 상세가 열려 있으면(모바일 메뉴로 띄움) 상세 이름으로 포커스를 돌려준다', async () => {
    useSession.setState({ accessToken: null, status: 'signedOut' })
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await screen.findByRole('list', { name: '장소 목록' })

    await user.click(entry())
    await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText(C01)).not.toBeInTheDocument()
    expect(entry()).toHaveFocus()

    act(() => setMobileViewport())
    const card = within(screen.getByRole('list', { name: '장소 목록' })).getAllByRole('button')[0]
    await user.click(card)
    const name = await screen.findByRole('heading', { level: 2 })
    await user.click(screen.getByRole('button', { name: '메뉴' }))
    await user.click(within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', { name: '장소 제보' }))
    await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
    expect(name).toHaveFocus()
  })
})

describe('선택이 바뀌면 착지를 버린다(fe-manager #14 지적 5)', () => {
  it('다른 장소를 열었다가 결과 장소로 돌아와도 결과 띠가 다시 나오지 않는다', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user)
    answerSubmit({ placeId: PARK.id, linkedToExisting: false })
    await user.click(submitButton())
    await screen.findByText(C06)

    await user.click(within(await screen.findByRole('list', { name: '장소 목록' })).getByRole('button', { name: /테스트 제보 카페/ }))
    await screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })
    // 마커(9002 = 결과 장소)로 돌아온다.
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 제보 공원' })).toBeInTheDocument()
    expect(screen.queryByText(C06)).not.toBeInTheDocument()
    expect(landingBands()).toEqual([])
  })
})

describe('고치기 버튼은 상세를 불러온 뒤에만(디자인 ⑨)', () => {
  it('상세를 불러오는 중에는 내 리뷰가 확인돼도 버튼이 없고, 상세가 오면 나온다', async () => {
    seedMockReviews([myReview(CAFE.id)])
    const user = await renderSignedIn()
    await toForm(user)
    await fillValid(user, '테스트 제보 카페')
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    server.use(
      http.get(
        `*/api/places/${CAFE.id}`,
        async () => {
          await gate
          return undefined
        },
        { once: true },
      ),
    )
    answerSubmit({ placeId: CAFE.id, linkedToExisting: true })
    const myReviewSettled = afterResponse(`/api/members/me/reviews?placeId=${CAFE.id}`)
    await user.click(submitButton())

    const band = await screen.findByText(C07).then(() => bandOf(C07))
    expect(screen.getByText('상세 정보를 불러오는 중…')).toBeInTheDocument()
    await myReviewSettled()
    expect(within(band).getByText(A07)).toBeInTheDocument()
    expect(within(band).queryByRole('button', { name: FIX })).not.toBeInTheDocument()

    await act(async () => release())
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 제보 카페' })).toBeInTheDocument()
    expect(await within(bandOf(C07)).findByRole('button', { name: FIX })).toBeInTheDocument()
  })
})

describe('모바일 제보 중 시트(PR-C C1-0 v3 5절 제보 중 시트 표)', () => {
  // 움직임 줄이기를 켜 두면 단계를 바꾸자마자 멈춤을 알린다(jsdom에는 transitionend가 없다)
  beforeEach(() => setViewportMatches((query) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)'))

  const stopNow = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
  const handle = () => screen.queryByRole('button', { name: /높이 조절/ })
  const announcement = () => screen.getByTestId('sheet-announcement').textContent

  it('위치 고르기는 내림 고정(손잡이·머리 없음), 근처 확인·입력은 올림 고정(잠금 막), 그만두면 시작 전 단계로 돌아가고 알리지 않는다', async () => {
    const user = await renderSignedIn()
    // 시작 전에 사용자가 올림으로 바꿔 둔다
    handle()!.focus()
    await user.keyboard('{ArrowUp}')
    expect(stopNow()).toBe('full')
    const before = announcement()

    await startPick(user)
    expect(stopNow()).toBe('peek')
    expect(handle()).not.toBeInTheDocument()
    expect(document.querySelector('.sheet-head')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByRole('list', { name: '근처 장소' })
    expect(stopNow()).toBe('full')
    expect(handle()).not.toBeInTheDocument()
    expect(map()).toHaveAttribute('data-locked', 'yes')

    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
    expect(stopNow()).toBe('full')

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await screen.findByRole('list', { name: '장소 목록' })
    expect(stopNow()).toBe('full')
    expect(handle()).toHaveAccessibleName('목록 높이 조절, 지금 모두 펼침')
    expect(announcement()).toBe(before)
  })

  it('위치 고르기 중 로그아웃돼도 내림 고정·손잡이 없음이고, C-01 띠([로그인])는 아래 막대 안에 있다. 다시 로그인해도 내림 그대로다', async () => {
    const user = await renderSignedIn()
    await startPick(user)
    expect(stopNow()).toBe('peek')

    act(() => useSession.getState().signOut())
    expect(stopNow()).toBe('peek')
    expect(handle()).not.toBeInTheDocument()
    expect(document.querySelector('.layout')).toHaveClass('layout--picking')
    const band = bandOf(C01)
    expect(band).toHaveClass('submission-panel__signin-band')
    expect(document.querySelector('.submission-step--pick')).toContainElement(band)
    expect(within(band).getByRole('button', { name: '로그인' })).toBeInTheDocument()
    expect(announcement()).toBe('')

    await signIn()
    await waitFor(() => expect(screen.queryByText(C01)).not.toBeInTheDocument())
    expect(stopNow()).toBe('peek')
  })

  it('새 장소 등록 결과(S-11)는 상세를 올림으로 열고, 닫으면 제보 시작 전 단계로 돌아간다', async () => {
    const user = await renderSignedIn()
    expect(stopNow()).toBe('mid')
    await toForm(user)
    await fillValid(user)
    await user.click(submitButton())

    expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
    expect(stopNow()).toBe('full')
    expect(handle()).toHaveAccessibleName('상세 높이 조절, 지금 모두 펼침')

    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(stopNow()).toBe('mid')
    expect(announcement()).toBe('')
  })

  it('근처 항목을 골라 연 상세(S-12)도 올림이고, 닫으면 제보 시작 전 단계(내림)로 돌아간다', async () => {
    const user = await renderSignedIn()
    handle()!.focus()
    await user.keyboard('{ArrowDown}')
    expect(stopNow()).toBe('peek')

    await toNearby(user)
    const nearby = await screen.findByRole('list', { name: '근처 장소' })
    await user.click(within(nearby).getAllByRole('button')[0])
    await screen.findByRole('region', { name: '장소 상세' })
    expect(stopNow()).toBe('full')

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(stopNow()).toBe('peek')
  })
})

// 위치 고르기(S-03) 안의 [내 위치] 실패 안내 S-5b(pickNotice, C1-0 v3 10절, E-10). 모바일에서만 이 단계 안에 들어간다.
describe('위치 고르기의 [내 위치] 실패 안내 S-5b(PR-C C1-6)', () => {
  const MOBILE = (query: string) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)'
  const FAILED = '현재 위치를 쓸 수 없어요. 위치 권한을 확인하고 다시 시도해 주세요.'
  let geo: ReturnType<typeof stubGeolocation>
  beforeEach(() => {
    geo = stubGeolocation()
  })
  afterEach(() => geo.restore())

  const notices = () => screen.queryAllByText(FAILED)
  /** 위치 고르기 본문(안내문 → [보조 안내] → [S-5b] → 버튼 줄)의 직계 자식을 대표 클래스 이름으로 본다 */
  const pickChildren = () =>
    Array.from(pickBody().parentElement!.children)
      .map((el) => ['submission-pick__guide', 'submission-pick__hint', 'locate-notice', 'submission-pick__actions'].find((c) => el.classList.contains(c)))
      .filter(Boolean)
  const pickBody = () => screen.getByRole('button', { name: '이 위치로 정하기' }).closest('.submission-pick__actions') as HTMLElement

  it.each([
    ['모바일', MOBILE],
    ['데스크톱', () => false],
  ])('안내가 없으면 위치 고르기 단계에는 안내 칸이 생기지 않고 본문은 안내문 → 보조 안내 → 버튼 줄뿐이다(%s)', async (_label, matches) => {
    setViewportMatches(matches)
    const user = await renderSignedIn()
    await startPick(user)
    expect(notices()).toHaveLength(0)
    expect(document.querySelector('.locate-notice')).not.toBeInTheDocument()
    expect(pickChildren()).toEqual(['submission-pick__guide', 'submission-pick__hint', 'submission-pick__actions'])
  })

  it('모바일에서 [내 위치]가 실패하면 안내가 위치 고르기 단계 안의 안내와 버튼 줄 사이에 한 줄로 들어가고, 시트 머리에는 없다', async () => {
    setViewportMatches(MOBILE)
    const user = await renderSignedIn()
    await startPick(user)

    await user.click(screen.getByRole('button', { name: '내 위치' }))
    await act(async () => geo.fail())
    expect(notices()).toHaveLength(1)
    const notice = document.querySelector('.locate-notice') as HTMLElement
    expect(notice).toHaveAttribute('role', 'status')
    expect(step()).toContainElement(notice)
    // 안내(또는 보조 안내) 바로 뒤, 버튼 줄 바로 앞: 단계 본문의 직계 자식이다
    expect(notice.parentElement).toBe(pickBody().parentElement)
    expect(notice.nextElementSibling).toBe(pickBody())
    expect(pickChildren()).toEqual(['submission-pick__guide', 'submission-pick__hint', 'locate-notice', 'submission-pick__actions'])
    expect(document.querySelector('.sheet__head')).not.toContainElement(notice)

    // 다시 실패해도 한 줄이다
    await user.click(screen.getByRole('button', { name: '내 위치' }))
    await act(async () => geo.fail())
    expect(notices()).toHaveLength(1)
  })

  it('안내가 떠 있는 채 데스크톱 폭으로 넘어가면 위치 고르기 단계에서 사라지고 단계는 그대로 이어진다', async () => {
    setViewportMatches(MOBILE)
    const user = await renderSignedIn()
    await startPick(user)
    await user.click(screen.getByRole('button', { name: '내 위치' }))
    await act(async () => geo.fail())
    expect(notices()).toHaveLength(1)
    const confirm = screen.getByRole('button', { name: '이 위치로 정하기' })

    act(() => setViewportMatches(() => false))
    expect(notices()).toHaveLength(0)
    expect(document.querySelector('.locate-notice')).not.toBeInTheDocument()
    expect(within(step()).getByRole('heading', { level: 2, name: '제보할 위치 정하기' })).toBeInTheDocument()
    // 다시 마운트되지 않았다
    expect(screen.getByRole('button', { name: '이 위치로 정하기' })).toBe(confirm)
    expect(pickChildren()).toEqual(['submission-pick__guide', 'submission-pick__hint', 'submission-pick__actions'])
  })
})

describe('모바일 보강(C1-R 지적 1·2)', () => {
  const MOBILE = (query: string) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)'
  const FAILED = '현재 위치를 쓸 수 없어요. 위치 권한을 확인하고 다시 시도해 주세요.'
  const stopNow = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
  const headClose = () => within(document.querySelector('.sheet__head') as HTMLElement).getByRole('button', { name: '상세 닫기' })
  const notices = () => screen.queryAllByText(FAILED)

  /** 새 장소 등록 결과로 가되, 그 장소 상세 응답을 respond로 정한다(이름 없는 상세) */
  async function landOnNamelessDetail(user: ReturnType<typeof userEvent.setup>, respond: () => Response) {
    await toForm(user)
    await fillValid(user)
    answerSubmit({ placeId: 9999, linkedToExisting: false })
    server.use(http.get('*/api/places/9999', respond))
    await user.click(submitButton())
    await screen.findByText(C06)
  }

  it.each([
    ['404', () => HttpResponse.json({ status: 404, title: 'Not Found' }, { status: 404 }), '장소를 찾을 수 없어요.'],
    ['오류', () => HttpResponse.json({ status: 500, title: 'Server Error' }, { status: 500 }), '상세 정보를 불러오지 못했어요.'],
  ])('이름 없는 상세(%s)에서 결과 띠 ✕를 누르면 포커스가 시트 머리 줄 [✕]로 간다', async (_label, respond, message) => {
    setViewportMatches(MOBILE)
    const user = await renderSignedIn()
    await landOnNamelessDetail(user, respond)
    await screen.findByText(message)
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()

    await user.click(within(bandOf(C06)).getByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText(C06)).not.toBeInTheDocument()
    expect(headClose()).toHaveFocus()
  })

  it('이름 없는 상세(불러오는 중)에서 S-02 띠 ✕를 누르면 포커스가 시트 머리 줄 [✕]로 간다', async () => {
    // 모바일 상세 머리에는 진입점이 없어 S-02는 메뉴 [장소 제보]로 띄운다(C2 E41: 데스크톱 상세 동안 머리 [장소 제보]는 숨음)
    setViewportMatches(MOBILE)
    useSession.setState({ accessToken: null, status: 'signedOut' })
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.get('*/api/places/:id', async () => {
        await gate
      }),
    )
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await screen.findByRole('list', { name: '장소 목록' })
    await user.click(within(list).getAllByRole('button')[0])
    await user.click(screen.getByRole('button', { name: '메뉴' }))
    await user.click(within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', { name: '장소 제보' }))
    expect(screen.getByText(C01)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()

    expect(within(document.querySelector('.sheet__head') as HTMLElement).queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
    await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText(C01)).not.toBeInTheDocument()
    expect(headClose()).toHaveFocus()
    release()
  })

  it('넘나듦: 데스크톱에서 이름 없이 연 상세를 모바일 폭으로 줄인 뒤 결과 띠 ✕를 누르면 머리 줄 [✕]로 가고, 상세는 다시 마운트되지 않는다(E-6)', async () => {
    const user = await renderSignedIn()
    await landOnNamelessDetail(user, () => HttpResponse.json({ status: 404, title: 'Not Found' }, { status: 404 }))
    await screen.findByText('장소를 찾을 수 없어요.')
    const detail = document.querySelector('.place-detail')
    // 데스크톱도 상세 상자 안 [✕]가 없다. [상세 닫기]는 머리 줄 하나다(G-1 6, C2 E35)
    expect(detail?.querySelector('.place-detail__close')).not.toBeInTheDocument()

    act(() => setViewportMatches(MOBILE))
    expect(document.querySelector('.place-detail__close')).not.toBeInTheDocument()
    await user.click(within(bandOf(C06)).getByRole('button', { name: '안내 닫기' }))
    expect(headClose()).toHaveFocus()
    expect(document.querySelector('.place-detail')).toBe(detail)
  })

  it.each([
    ['404', () => HttpResponse.json({ status: 404, title: 'Not Found' }, { status: 404 }), '장소를 찾을 수 없어요.'],
    ['오류', () => HttpResponse.json({ status: 500, title: 'Server Error' }, { status: 500 }), '상세 정보를 불러오지 못했어요.'],
  ])('데스크톱: 이름 없는 상세(%s)에서 결과 띠 ✕를 누르면 포커스가 머리 줄 [상세 닫기]로 간다', async (_label, respond, message) => {
    const user = await renderSignedIn()
    await landOnNamelessDetail(user, respond)
    await screen.findByText(message)
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()

    await user.click(within(bandOf(C06)).getByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText(C06)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '상세 닫기' })).toHaveFocus()
  })

  it('R-8: 로그인 뒤 서랍 [로그아웃]을 눌러도 단계는 그대로다', async () => {
    setViewportMatches(MOBILE)
    const user = await renderSignedIn()
    screen.getByRole('button', { name: /높이 조절/ }).focus()
    await user.keyboard('{ArrowDown}')
    expect(stopNow()).toBe('peek')

    await user.click(screen.getByRole('button', { name: '메뉴' }))
    await user.click(await within(screen.getByRole('dialog', { name: '메뉴' })).findByRole('button', { name: '로그아웃' }))
    await within(screen.getByRole('dialog', { name: '메뉴' })).findByRole('button', { name: '로그인' })
    expect(stopNow()).toBe('peek')
  })

  describe('[내 위치]', () => {
    let geo: ReturnType<typeof stubGeolocation>
    beforeEach(() => {
      setViewportMatches(MOBILE)
      geo = stubGeolocation()
    })
    afterEach(() => geo.restore())

    it('제보 중 비활성 묶음 동그라미를 누른 것은 지도 조작 신호가 아니라 S-5b가 남는다. 휠은 신호다', async () => {
      const user = await renderSignedIn()
      await startPick(user)
      await user.click(screen.getByRole('button', { name: '내 위치' }))
      await act(async () => geo.fail())
      expect(notices()).toHaveLength(1)

      const cluster = screen.getByRole('button', { name: '묶음 동그라미' })
      expect(cluster).toHaveClass('cluster-marker--inert')
      await user.click(cluster)
      const moved = { lat: SUBMISSION_CENTER.lat + 0.001, lng: SUBMISSION_CENTER.lng }
      act(() => useMapStore.getState().setView({ center: moved, radius: 3000, radiusClamped: false, focusCenter: moved }))
      expect(notices()).toHaveLength(1)

      fireEvent.wheel(document.querySelector('.map-area') as HTMLElement)
      const again = { lat: SUBMISSION_CENTER.lat + 0.002, lng: SUBMISSION_CENTER.lng }
      act(() => useMapStore.getState().setView({ center: again, radius: 3000, radiusClamped: false, focusCenter: again }))
      expect(notices()).toHaveLength(0)
    })

    it('목록에서 누른 위치 찾기가 위치 고르기로 넘어간 뒤 실패하면 S-5b는 응답이 온 자리(위치 고르기)에 뜬다', async () => {
      const user = await renderSignedIn()
      await user.click(screen.getByRole('button', { name: '내 위치' }))
      await startPick(user)

      await act(async () => geo.fail())
      expect(notices()).toHaveLength(1)
      expect(step()).toContainElement(notices()[0])
    })
  })
})

describe('모바일 교차 리뷰 반영(C1-X 1·2·8)', () => {
  const MOBILE = (query: string) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)'
  const FAILED = '현재 위치를 쓸 수 없어요. 위치 권한을 확인하고 다시 시도해 주세요.'
  const stopNow = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
  const handle = () => screen.getByRole('button', { name: /높이 조절/ })
  beforeEach(() => setViewportMatches(MOBILE))

  it('1. 키보드(Enter)로 제보를 시작해 단계 제목에 포커스가 가도 위치 고르기는 내림 그대로이고, Tab으로 본문 버튼에 가도 그대로다', async () => {
    const user = await renderSignedIn()
    expect(stopNow()).toBe('mid')
    entry().focus()
    await user.keyboard('{Enter}')
    const title = await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    expect(title).toHaveFocus()
    expect(stopNow()).toBe('peek')

    await user.tab()
    expect(step()).toContainElement(document.activeElement as HTMLElement)
    expect(stopNow()).toBe('peek')
  })

  describe('2. 내림에서 S-02 띠가 생기면 중간으로(명세 밖 동작, 디자인팀장 c1x_item2)', () => {
    const announcement = () => screen.getByTestId('sheet-announcement').textContent
    const body = () => screen.getByTestId('panel-scroll')

    async function signedOutAtPeek() {
      useSession.setState({ accessToken: null, status: 'signedOut' })
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await screen.findByRole('list', { name: '장소 목록' })
      handle().focus()
      await user.keyboard('{ArrowDown}')
      expect(stopNow()).toBe('peek')
      // 목록이 스크롤된 채다. 띠는 본문 맨 앞이라 본문 위끝보다 300px 위에 있다
      body().scrollTop = 300
      const realRect = Element.prototype.getBoundingClientRect
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.matches('[data-testid="panel-scroll"]')) return new DOMRect(0, 40, 360, 400)
        if (this.matches('.notice-band')) return new DOMRect(0, 40 - body().scrollTop, 360, 60)
        return realRect.call(this)
      })
      return user
    }
    afterEach(() => vi.restoreAllMocks())

    it.each([
      ['터치', async (user: ReturnType<typeof userEvent.setup>) => user.click(entry())],
      [
        // 내림에서 목록 끝 진입점은 화면 밖이다(키보드로 가면 1.2 규칙으로 먼저 올라간다). 키보드로 내림에서 여는 길은 메뉴다(C1b)
        'Enter(메뉴)',
        async (user: ReturnType<typeof userEvent.setup>) => {
          screen.getByRole('button', { name: '메뉴' }).focus()
          await user.keyboard('{Enter}')
          within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', { name: '장소 제보' }).focus()
          await user.keyboard('{Enter}')
        },
      ],
    ])('%s로 누르면 중간 + 띠 보임(본문을 띠까지 스크롤) + 띠에 포커스이고 단계 알림은 내지 않는다', async (_label, press) => {
      const user = await signedOutAtPeek()
      const before = announcement()

      await press(user)
      expect(stopNow()).toBe('mid')
      expect(body().scrollTop).toBe(0)
      await waitFor(() => expect(bandOf(C01)).toHaveFocus())
      expect(announcement()).toBe(before)
    })

    it('다시 누르면 중간 그대로이고 띠를 다시 읽힌다(내용 노드가 새로 붙고 띠에 포커스). ✕로 닫아도 단계는 그대로이고 포커스는 [장소 제보]로', async () => {
      const user = await signedOutAtPeek()
      await user.click(entry())
      expect(stopNow()).toBe('mid')
      const firstLine = screen.getByText(C01)

      await user.click(entry())
      expect(stopNow()).toBe('mid')
      expect(screen.getByText(C01)).not.toBe(firstLine)
      await waitFor(() => expect(bandOf(C01)).toHaveFocus())

      await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
      expect(stopNow()).toBe('mid')
      expect(entry()).toHaveFocus()
    })

    it('중간·올림에서 띠가 생기면 단계를 바꾸지 않는다', async () => {
      useSession.setState({ accessToken: null, status: 'signedOut' })
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await screen.findByRole('list', { name: '장소 목록' })
      handle().focus()
      await user.keyboard('{ArrowUp}')
      expect(stopNow()).toBe('full')

      await user.click(entry())
      expect(screen.getByText(C01)).toBeInTheDocument()
      expect(stopNow()).toBe('full')
    })
  })

  describe('8. [내 위치] 실패 안내 자리', () => {
    let geo: ReturnType<typeof stubGeolocation>
    beforeEach(() => {
      geo = stubGeolocation()
    })
    afterEach(() => geo.restore())

    it('위치 고르기에서 누른 위치 찾기가 근처 확인·입력 단계로 넘어간 뒤 실패하면 저장하지 않아, 제보를 마쳐도 목록에 안내가 없다', async () => {
      const user = await renderSignedIn()
      await startPick(user)
      await user.click(screen.getByRole('button', { name: '내 위치' }))
      await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
      await screen.findByRole('list', { name: '근처 장소' })

      await act(async () => geo.fail())
      expect(screen.queryAllByText(FAILED)).toHaveLength(0)

      await user.click(screen.getByRole('button', { name: '그만두기' }))
      await screen.findByRole('list', { name: '장소 목록' })
      expect(screen.queryAllByText(FAILED)).toHaveLength(0)
    })

    it('위치 고르기에서 뜬 안내는 근처 확인으로 넘어가면 지우고, 그만두고 돌아와도 다시 나타나지 않는다', async () => {
      const user = await renderSignedIn()
      await startPick(user)
      await user.click(screen.getByRole('button', { name: '내 위치' }))
      await act(async () => geo.fail())
      expect(screen.queryAllByText(FAILED)).toHaveLength(1)

      await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
      await screen.findByRole('list', { name: '근처 장소' })
      expect(screen.queryAllByText(FAILED)).toHaveLength(0)
      await user.click(screen.getByRole('button', { name: '그만두기' }))
      await screen.findByRole('list', { name: '장소 목록' })
      expect(screen.queryAllByText(FAILED)).toHaveLength(0)
    })
  })
})

// C1b 포커스 복귀(설계 v2 2.8절, 디자인팀장 D-b). 연 버튼으로 돌려주는 것은 제보 전 화면(S-00)으로 돌아갈 때뿐이다.
describe('제보를 닫은 뒤 포커스(C1b 2.8)', () => {
  const listEndButton = () =>
    within(screen.getByRole('list', { name: '장소 목록' }).nextElementSibling as HTMLElement).getByRole('button', { name: '장소 제보' })
  const emptyButton = async () => {
    const message = (await screen.findByText('이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.')).closest('.list-message') as HTMLElement
    return within(message).getByRole('button', { name: '장소 제보' })
  }
  const menuButton = () => screen.getByRole('button', { name: '메뉴' })
  const pickTitle = () => screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
  const quit = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await screen.findByRole('list', { name: '장소 목록' })
  }
  const signedOut = () => useSession.setState({ accessToken: null, status: 'signedOut' })

  describe('데스크톱', () => {
    it('머리 [장소 제보]로 열고 [그만두기]면 머리 진입점으로 돌아온다', async () => {
      const user = await renderSignedIn()
      await startPick(user)
      await quit(user)
      await waitFor(() => expect(entry()).toHaveFocus())
    })

    it('목록 끝으로 열고 [그만두기]면 목록 끝 [장소 제보]로 돌아온다', async () => {
      const user = await renderSignedIn()
      await user.click(listEndButton())
      await pickTitle()
      await quit(user)
      await waitFor(() => expect(listEndButton()).toHaveFocus())
    })

    it('빈 결과로 열고 S-14 [버리기](목적지 S-00)면 빈 결과 [장소 제보]로 돌아온다', async () => {
      const user = await renderSignedIn(EMPTY_SPOT)
      await user.click(await emptyButton())
      await pickTitle()
      await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
      await user.click(await screen.findByRole('button', { name: '장소 정보 입력하기' }))
      await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
      await user.type(screen.getByRole('textbox', { name: '장소 이름' }), '초코네')
      await user.click(screen.getByRole('button', { name: '그만두기' }))
      await user.click(screen.getByRole('button', { name: '버리기' }))
      await waitFor(async () => expect(await emptyButton()).toHaveFocus())
    })

    it('S-14 [버리기]의 목적지가 장소 상세면 연 버튼으로 돌려보내지 않는다', async () => {
      const user = await renderSignedIn()
      await user.click(listEndButton())
      await pickTitle()
      await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
      await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
      await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
      await user.click(screen.getByRole('checkbox', { name: '고양이' }))
      await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
      await user.click(screen.getByRole('button', { name: '버리기' }))
      expect(await screen.findByRole('heading', { level: 2, name: PARK.name })).toBeInTheDocument()
      await act(async () => {})
      expect(listEndButton()).not.toHaveFocus()
      // 받은 요소로 단언한다(보충 결재 E44 3절, b3 결재 1절): 여는 순간 이름이 없어 머리 줄 [상세 닫기]다
      expect(screen.getByRole('button', { name: '상세 닫기' })).toHaveFocus()
    })

    it('등록 성공이면 연 버튼이 아니라 결과 띠에 포커스가 있다', async () => {
      const user = await renderSignedIn()
      await user.click(listEndButton())
      await pickTitle()
      await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
      await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
      await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
      await fillValid(user)
      await user.click(submitButton())
      expect(await screen.findByRole('heading', { level: 2, name: '새 테스트 카페' })).toBeInTheDocument()
      await waitFor(() => expect(bandOf(C06)).toHaveFocus())
      await act(async () => {})
      expect(bandOf(C06)).toHaveFocus()
    })

    it('빈 목록에서 연 S-02 띠를 ✕로 닫으면 빈 결과 [장소 제보]로 돌아온다(머리 진입점이 아님)', async () => {
      signedOut()
      useMapStore.setState({ center: { ...EMPTY_SPOT }, explored: true })
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await user.click(await emptyButton())
      expect(bandOf(C01)).toHaveFocus()
      await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
      expect(await emptyButton()).toHaveFocus()
    })

    // 대체 자리는 두 폭 모두 결과 줄이다(G-1 1, C2 E34)
    it('연 버튼이 사라졌으면(빈 결과 → 목록) 결과 줄로 간다', async () => {
      const user = await renderSignedIn(EMPTY_SPOT)
      await user.click(await emptyButton())
      await pickTitle()
      // 위치 고르기 중 지도를 장소가 있는 곳으로 옮긴다. 돌아오면 빈 결과가 아니라 목록이다
      act(() => useMapStore.setState({ center: { ...SUBMISSION_CENTER }, focusCenter: { ...SUBMISSION_CENTER } }))
      await waitFor(() => expect(screen.queryByText('이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.')).not.toBeInTheDocument())
      await quit(user)
      const result = document.querySelector('.sidebar__result') as HTMLElement
      expect(result).toHaveAttribute('tabindex', '-1')
      await waitFor(() => expect(result).toHaveFocus())
    })
  })

  describe('모바일', () => {
    beforeEach(() => setMobileViewport())

    it('메뉴 "장소 제보"로 열고 [그만두기]면 메뉴 버튼으로 돌아온다(서랍은 닫힌 채)', async () => {
      const user = await renderSignedIn()
      await user.click(menuButton())
      await user.click(within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', { name: '장소 제보' }))
      await pickTitle()
      await quit(user)
      await waitFor(() => expect(menuButton()).toHaveFocus())
      expect(screen.queryByRole('dialog', { name: '메뉴' })).not.toBeInTheDocument()
    })

    it('목록 끝으로 열고 [그만두기]면 목록 끝 [장소 제보]로 돌아온다', async () => {
      const user = await renderSignedIn()
      await user.click(listEndButton())
      await pickTitle()
      await quit(user)
      await waitFor(() => expect(listEndButton()).toHaveFocus())
    })

    it('연 버튼이 사라졌으면(빈 결과 → 목록) 결과 줄로 간다', async () => {
      const user = await renderSignedIn(EMPTY_SPOT)
      await user.click(await emptyButton())
      await pickTitle()
      act(() => useMapStore.setState({ center: { ...SUBMISSION_CENTER }, focusCenter: { ...SUBMISSION_CENTER } }))
      await waitFor(() => expect(screen.queryByText('이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.')).not.toBeInTheDocument())
      await quit(user)
      const result = document.querySelector('.sheet-head__result') as HTMLElement
      expect(result).toHaveAttribute('tabindex', '-1')
      await waitFor(() => expect(result).toHaveFocus())
    })

    it('메뉴에서 연 S-02 띠를 ✕로 닫으면 메뉴 버튼으로, 목록 끝에서 열었으면 목록 끝으로 돌아온다', async () => {
      signedOut()
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await screen.findByRole('list', { name: '장소 목록' })
      await user.click(menuButton())
      await user.click(within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', { name: '장소 제보' }))
      await waitFor(() => expect(bandOf(C01)).toHaveFocus())
      await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
      expect(menuButton()).toHaveFocus()

      await user.click(listEndButton())
      expect(bandOf(C01)).toHaveFocus()
      await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
      expect(listEndButton()).toHaveFocus()
    })
  })
})

// C1b BUG-1·2(dev-lead 결재 MA-10·MA-12, 디자인팀장 C-1·C-2): 제보 중 마커·근처 항목으로 제보를 닫고 상세를 열면
// 모바일은 카드·핀으로 열 때와 같은 "열 때 포커스"(이름 제목, 아직 없으면 [상세 닫기])를 한 번만 준다. C-04 띠가 뜨면 띠가 가진다.
describe('제보 중 상세로 닫힐 때 포커스(C1b BUG-1·2)', () => {
  const closeDetail = () => screen.getByRole('button', { name: '상세 닫기' })

  /** 입력 단계에서 이름을 쓰고 [위치 바꾸기]로 S-03에 돌아간다(입력 유지) */
  async function toPickWithInput(user: ReturnType<typeof userEvent.setup>) {
    await toForm(user)
    await user.type(screen.getByRole('textbox', { name: '장소 이름' }), '초코네')
    await user.click(screen.getByRole('button', { name: '위치 바꾸기' }))
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
  }

  /** 입력을 들고 S-06에서 근처 항목(테스트 제보 카페)을 누르고 S-14 [버리기] */
  async function discardToCafe(user: ReturnType<typeof userEvent.setup>) {
    await toPickWithInput(user)
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await user.click(await screen.findByRole('button', { name: /^테스트 제보 카페, 카페/ }))
    await user.click(screen.getByRole('button', { name: '버리기' }))
  }

  describe('모바일', () => {
    beforeEach(() => setMobileViewport())

    it('T-1 S-03 마커 → S-14 [버리기]: 상세를 연 순간 [상세 닫기]에 포커스하고, 이름이 불러와져도 옮기지 않는다', async () => {
      const user = await renderSignedIn()
      await toPickWithInput(user)
      await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
      await user.click(screen.getByRole('button', { name: '버리기' }))
      expect(closeDetail()).toHaveFocus()
      expect(await screen.findByRole('heading', { level: 2, name: PARK.name })).not.toHaveFocus()
      expect(closeDetail()).toHaveFocus()
    })

    it('T-2 S-06 항목 → S-14 [버리기], 내 리뷰 없음: S-12를 연 순간 [상세 닫기]에 포커스하고 자동으로 열린 쓰기 폼에는 주지 않는다', async () => {
      const user = await renderSignedIn()
      await discardToCafe(user)
      expect(closeDetail()).toHaveFocus()
      expect(await screen.findByRole('heading', { level: 2, name: CAFE.name })).not.toHaveFocus()
      expect(await screen.findByRole('button', { name: '등록' })).toBeInTheDocument()
      expect(closeDetail()).toHaveFocus()
      expect(screen.queryByText(C04)).not.toBeInTheDocument()
    })

    it('T-2b S-06 항목을 입력 없이 누름, 내 리뷰 없음: T-2와 같이 [상세 닫기]에 포커스한다', async () => {
      const user = await renderSignedIn()
      await toNearby(user)
      await user.click(await screen.findByRole('button', { name: /^테스트 제보 카페, 카페/ }))
      expect(closeDetail()).toHaveFocus()
      expect(await screen.findByRole('heading', { level: 2, name: CAFE.name })).not.toHaveFocus()
      expect(closeDetail()).toHaveFocus()
    })

    it('T-3 S-06 항목 → S-14 [버리기], 내 리뷰 있음: C-04 띠가 포커스를 가진다', async () => {
      seedMockReviews([myReview(CAFE.id)])
      const user = await renderSignedIn()
      await discardToCafe(user)
      await screen.findByText(C04)
      await waitFor(() => expect(bandOf(C04)).toHaveFocus())
    })
  })

  // C2-1·C2-2: 데스크톱도 모바일 T-1과 같은 모양이다(머리 줄 [상세 닫기]는 브랜드 줄 아래)
  it('T-4 데스크톱 S-08 마커 → S-14 [버리기]로 연 상세는 [상세 닫기]에 포커스하고 이름이 불러와져도 옮기지 않는다', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await user.type(screen.getByRole('textbox', { name: '장소 이름' }), '초코네')
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    await user.click(screen.getByRole('button', { name: '버리기' }))
    expect(closeDetail()).toHaveFocus()
    expect(await screen.findByRole('heading', { level: 2, name: PARK.name })).not.toHaveFocus()
    expect(closeDetail()).toHaveFocus()
  })

  it('데스크톱 S-06 항목을 입력 없이 누름(S-12): 상세를 연 순간 [상세 닫기]에 포커스하고 이름이 불러와져도 옮기지 않는다', async () => {
    const user = await renderSignedIn()
    await toNearby(user)
    await user.click(await screen.findByRole('button', { name: /^테스트 제보 카페, 카페/ }))
    expect(closeDetail()).toHaveFocus()
    expect(await screen.findByRole('heading', { level: 2, name: CAFE.name })).not.toHaveFocus()
    expect(closeDetail()).toHaveFocus()
  })
})
