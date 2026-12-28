import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { useSession } from './shared/api'
import { departures, resetDepartures } from './test/loginRoundTrip'
import { setMobileViewport } from './test/media'
import { renderWithQuery } from './test/render'

// C1b 추가 리뷰 2번(디자인팀장 판단, D-c 조건 3): 제공자 화면에서 뒤로 가기로 bfcache에서 돌아오면
// 앱은 다시 마운트되지 않는다. 열려 있던 서랍은 [✕]와 같은 결과로 닫는다(inert 풀림, 메뉴 버튼 포커스, 낭독 없음).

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

const layout = () => document.querySelector('.layout') as HTMLElement
const menuButton = () => screen.getByRole('button', { name: '메뉴' })
const queryDrawer = () => screen.queryByRole('dialog', { name: '메뉴' })

/** pageshow를 앱을 다시 마운트하지 않고 보낸다(bfcache 복귀 흉내). */
function pageshow(persisted: boolean) {
  act(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }))
  })
}

async function renderMobile() {
  setMobileViewport()
  const user = userEvent.setup()
  renderWithQuery(<App />)
  await screen.findByRole('list', { name: '장소 목록' })
  await waitFor(() => expect(useSession.getState().status).toBe('signedOut'))
  return user
}

/** 서랍 [로그인] → [카카오로 로그인]으로 떠난다(페이지 이동은 기록만 하므로 화면은 그대로다). */
async function leaveFromDrawer(user: ReturnType<typeof userEvent.setup>) {
  await user.click(menuButton())
  const drawer = screen.getByRole('dialog', { name: '메뉴' })
  await user.click(within(drawer).getByRole('button', { name: '로그인' }))
  await user.click(within(drawer).getByRole('button', { name: '카카오로 로그인' }))
  expect(departures).toHaveLength(1)
}

beforeEach(() => {
  resetDepartures()
  useMapStore.setState(useMapStore.getInitialState(), true)
})

describe('bfcache 복귀(pageshow)와 메뉴 서랍', () => {
  it('서랍에서 로그인으로 떠난 뒤 bfcache로 돌아오면 서랍·제공자 줄이 닫히고 inert가 풀리며 메뉴 버튼에 포커스가 있다', async () => {
    const user = await renderMobile()
    await leaveFromDrawer(user)
    const list = screen.getByRole('list', { name: '장소 목록' })
    const stop = document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
    const statuses = Array.from(document.querySelectorAll('[role="status"]')).map((node) => node.textContent)

    pageshow(true)

    expect(queryDrawer()).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: '로그인 방법' })).not.toBeInTheDocument()
    expect(document.querySelector('.drawer__scrim')).toBeNull()
    expect(layout()).not.toHaveAttribute('inert')
    await waitFor(() => expect(menuButton()).toHaveFocus())
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
    // 서랍만 닫는다. 목록(같은 노드)·시트 단계·알림 영역은 그대로이고 새 낭독이 없다
    expect(screen.getByRole('list', { name: '장소 목록' })).toBe(list)
    expect(document.querySelector('.sheet')?.getAttribute('data-sheet-stop')).toBe(stop)
    expect(Array.from(document.querySelectorAll('[role="status"]')).map((node) => node.textContent)).toEqual(statuses)
    // 다시 열 수 있다
    await user.click(menuButton())
    expect(queryDrawer()).toBeInTheDocument()
  })

  it('persisted가 거짓인 pageshow로는 열린 서랍을 닫지 않는다', async () => {
    const user = await renderMobile()
    await user.click(menuButton())
    const closeButton = screen.getByRole('button', { name: '메뉴 닫기' })
    expect(closeButton).toHaveFocus()

    pageshow(false)

    expect(queryDrawer()).toBeInTheDocument()
    expect(layout()).toHaveAttribute('inert')
    expect(closeButton).toHaveFocus()
  })

  it('서랍이 닫혀 있던 bfcache 복귀에서는 서랍도 포커스도 건드리지 않는다', async () => {
    await renderMobile()
    const list = screen.getByRole('list', { name: '장소 목록' })
    const card = within(list).getAllByRole('button')[0]
    act(() => card.focus())

    pageshow(true)

    expect(queryDrawer()).not.toBeInTheDocument()
    expect(layout()).not.toHaveAttribute('inert')
    expect(card).toHaveFocus()
    expect(menuButton()).not.toHaveFocus()
  })
})
