import { act, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStore } from './features/map/useMapStore'
import { seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { OTHER_MEMBER_ID, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { resetDepartures, returnFromLogin } from './test/loginRoundTrip'
import { setMobileViewport, setViewportMatches } from './test/media'
import { server } from './test/server'
import { accountLogin, bandOf, C01, entry, fillForm, leaveThrough, loseSessionElsewhere, openMap, toForm, toPick, waitSession, type User } from './test/signinScenes'

// C1b B-2: 제보를 닫은 뒤 포커스의 남은 경계(출처 없음, 출처 버튼을 못 쓰는 경우, 폭 변화, 시트 단계).
// 기본 경우(출처별 복귀, 상세로 버림, 등록 성공)는 App.submission.test의 2.8 묶음이 본다.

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

const resultLine = () => document.querySelector('.sheet-head__result') as HTMLElement
// 데스크톱 결과 줄(C2). 연 버튼을 못 쓸 때의 대체 자리는 두 폭 모두 결과 줄이다(G-1 1)
const desktopResultLine = () => document.querySelector('.sidebar__result') as HTMLElement
const listEnd = () =>
  within(screen.getByRole('list', { name: '장소 목록' }).nextElementSibling as HTMLElement).getByRole('button', { name: '장소 제보' })
const stop = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')

/** [그만두기]. 입력이 있어 중단 확인이 뜨면 [버리기]까지 누른다. */
async function quit(user: User) {
  await user.click(screen.getByRole('button', { name: '그만두기' }))
  const discard = screen.queryByRole('button', { name: '버리기' })
  if (discard) await user.click(discard)
  await screen.findByRole('list', { name: '장소 목록' })
  await act(async () => {})
}

async function openFromMenu(user: User) {
  await user.click(screen.getByRole('button', { name: '메뉴' }))
  await user.click(within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', { name: '장소 제보' }))
  await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
}

beforeEach(() => {
  resetDepartures()
  useMapStore.setState(useMapStore.getInitialState(), true)
  for (const place of TEST_SUBMITTED_PLACES) seedMockSubmittedPlace(place, OTHER_MEMBER_ID)
})

afterEach(() => {
  server.events.removeAllListeners()
  window.history.replaceState(null, '', '/')
})

describe('출처 없는 제보(로그인 복귀로 되살림, 구현 보고 9절 6번)', () => {
  it.each([
    ['모바일: 결과 줄', true, resultLine],
    ['데스크톱: 결과 줄', false, desktopResultLine],
  ] as const)('%s로 간다', async (_label, mobile, target) => {
    if (mobile) setMobileViewport()
    const { user } = await openMap({ signedIn: true })
    await toForm(user)
    await fillForm(user)
    await loseSessionElsewhere()
    await leaveThrough(user, await accountLogin(user))
    await returnFromLogin()
    await waitSession('signedIn')
    await screen.findByRole('button', { name: '여기에 없어요' })
    await quit(user)
    await waitFor(() => expect(target()).toHaveFocus())
  })
})

describe('연 버튼을 못 쓰는 경우', () => {
  it('모바일: 연 버튼이 비활성(지도 오류)이면 결과 줄로 간다', async () => {
    setMobileViewport()
    const { user } = await openMap({ signedIn: true })
    await user.click(listEnd())
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    act(() => useMapStore.getState().setMapStatus('error'))
    await quit(user)
    expect(listEnd()).toBeDisabled()
    expect(resultLine()).toHaveFocus()
  })

  // L-3(대체 자리도 못 쓰면 옮기지 않음)은 결과 줄이 비활성이 되지 않아 도달 장면이 없다(G-1 1, C2 E32)
  it('데스크톱: 연 버튼이 비활성(지도 오류)이면 결과 줄로 간다', async () => {
    const { user } = await openMap({ signedIn: true })
    await toPick(user)
    act(() => useMapStore.getState().setMapStatus('error'))
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await act(async () => {})
    expect(entry()).toBeDisabled()
    expect(desktopResultLine()).toHaveFocus()
  })

  it('메뉴에서 열고 데스크톱 폭으로 바꾼 뒤 그만두면 결과 줄로 간다', async () => {
    setMobileViewport()
    const { user } = await openMap({ signedIn: true })
    await openFromMenu(user)
    act(() => setViewportMatches(() => false))
    await quit(user)
    expect(desktopResultLine()).toHaveFocus()
  })

  it('데스크톱 머리에서 열고 모바일 폭으로 바꾼 뒤 그만두면 결과 줄로 간다', async () => {
    const { user } = await openMap({ signedIn: true })
    await toPick(user)
    act(() => setMobileViewport())
    await quit(user)
    expect(resultLine()).toHaveFocus()
  })
})

// C2 W-2: 연 버튼과 옛 대체 자리(머리 [장소 제보])가 함께 비활성이어도 지금 대체 자리(결과 줄)로 간다
describe('대체 자리 경계: 데스크톱 진입점이 모두 비활성(C2 W-2)', () => {
  it('목록 끝에서 열고 지도 오류가 난 뒤 그만두면 결과 줄로 간다', async () => {
    const { user } = await openMap({ signedIn: true })
    await screen.findByRole('list', { name: '장소 목록' })
    await user.click(listEnd())
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    act(() => useMapStore.getState().setMapStatus('error'))
    await quit(user)
    expect(listEnd()).toBeDisabled()
    expect(entry()).toBeDisabled()
    expect(desktopResultLine()).toHaveFocus()
  })

  it('목록 끝에서 띄운 S-02 띠를 지도 오류가 난 뒤 ✕로 닫으면 결과 줄로 간다', async () => {
    const { user } = await openMap({ signedIn: false })
    await screen.findByRole('list', { name: '장소 목록' })
    await user.click(listEnd())
    expect(bandOf(C01)).toHaveFocus()
    act(() => useMapStore.getState().setMapStatus('error'))
    expect(listEnd()).toBeDisabled()
    expect(entry()).toBeDisabled()
    await user.click(within(bandOf(C01)).getByRole('button', { name: '안내 닫기' }))
    expect(desktopResultLine()).toHaveFocus()
  })
})

describe('모바일 복귀와 시트 단계(구현 보고 9절 8번)', () => {
  it('내림에서 목록 끝으로 열고 그만두면 포커스는 목록 끝으로 가고 시트는 내림 그대로다', async () => {
    setMobileViewport()
    const { user } = await openMap({ signedIn: true })
    screen.getByRole('button', { name: /높이 조절/ }).focus()
    await user.keyboard('{ArrowDown}')
    expect(stop()).toBe('peek')
    await user.click(listEnd())
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    await quit(user)
    expect(listEnd()).toHaveFocus()
    expect(stop()).toBe('peek')
  })
})
