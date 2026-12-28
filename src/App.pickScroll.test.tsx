import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { postApiAuthProviderLogin, useSession } from './shared/api'
import { seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { OTHER_MEMBER_ID, SUBMISSION_CENTER, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { setMobileViewport, setViewportMatches } from './test/media'
import { renderWithQuery } from './test/render'
import { server } from './test/server'

// C1b B-2: 모바일 위치 고르기의 본문 scrollTop 0 유지(P-1)의 경계와, 비로그인 S-03에서 서랍 여닫기.
// 로그인 상태의 되돌림과 목록·데스크톱의 기본 경우는 App.test의 P-1 묶음이 본다.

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

const C01 = '제보하려면 로그인해 주세요.'
const body = () => screen.getByTestId('panel-scroll')
const entry = () => screen.getAllByRole('button', { name: '장소 제보' })[0]
const scrollBody = (top: number) =>
  act(() => {
    body().scrollTop = top
    fireEvent.scroll(body())
  })

async function renderSignedIn() {
  const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
  useSession.getState().signIn(res.data.accessToken)
  useMapStore.setState({ center: { ...SUBMISSION_CENTER }, focusCenter: { ...SUBMISSION_CENTER }, explored: true })
  const user = userEvent.setup()
  renderWithQuery(<App />)
  await screen.findByRole('list', { name: '장소 목록' })
  await waitFor(() => expect(entry()).toBeEnabled())
  return user
}

async function toPick(user: ReturnType<typeof userEvent.setup>) {
  await user.click(entry())
  await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
}

beforeEach(() => {
  setMobileViewport()
  useMapStore.setState({ ...useMapStore.getInitialState(), mapStatus: 'ready' }, true)
  for (const place of TEST_SUBMITTED_PLACES) seedMockSubmittedPlace(place, OTHER_MEMBER_ID)
})

afterEach(() => server.events.removeAllListeners())

describe('P-1: 모바일 위치 고르기의 본문 scrollTop', () => {
  it('목록을 내려 본 채 위치 고르기에 들어서면 0으로 맞춘다(scroll 이벤트 없이도)', async () => {
    const user = await renderSignedIn()
    body().scrollTop = 40
    await toPick(user)
    expect(body().scrollTop).toBe(0)
  })

  it('로그인한 S-03에서도 스크롤되면 되돌린다', async () => {
    const user = await renderSignedIn()
    await toPick(user)
    scrollBody(40)
    expect(body().scrollTop).toBe(0)
  })

  it('다음 단계(S-06)로 넘어가면 되돌리지 않는다', async () => {
    const user = await renderSignedIn()
    await toPick(user)
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByRole('button', { name: '여기에 없어요' })
    scrollBody(40)
    expect(body().scrollTop).toBe(40)
  })

  it('위치 고르기 중 데스크톱 폭이 되면 되돌리지 않고, 모바일로 돌아오면 다시 0으로 맞춘다', async () => {
    const user = await renderSignedIn()
    await toPick(user)
    act(() => setViewportMatches(() => false))
    scrollBody(40)
    expect(body().scrollTop).toBe(40)
    act(() => setMobileViewport())
    expect(body().scrollTop).toBe(0)
  })
})

describe('Q-5: 비로그인 S-03에서 서랍 여닫기', () => {
  it('내림 단계·C-01 띠·펼친 제공자 줄이 그대로이고 요청이 없다', async () => {
    const user = await renderSignedIn()
    await toPick(user)
    act(() => useSession.getState().signOut())
    const band = (await screen.findByText(C01)).closest('.notice-band') as HTMLElement
    const login = within(band).getByRole('button', { name: '로그인' })
    await user.click(login)
    expect(login).toHaveAttribute('aria-expanded', 'true')
    await act(async () => {})
    const before = body().innerHTML
    const stop = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
    expect(stop()).toBe('peek')
    const seen: string[] = []
    server.events.on('request:start', ({ request }) => seen.push(request.url))

    await user.click(screen.getByRole('button', { name: '메뉴' }))
    await user.keyboard('{Escape}')

    expect(body().innerHTML).toBe(before)
    expect(band).toBeInTheDocument()
    expect(stop()).toBe('peek')
    expect(seen).toEqual([])
  })
})
