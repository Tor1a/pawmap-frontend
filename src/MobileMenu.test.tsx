import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { loginStartOptions } from './features/auth/loginOptions'
import type { SessionStatus } from './shared/api'
import { useSession } from './shared/api'
import { LoginStartContext } from './shared/lib/loginStart'
import type { MapStatus } from './shared/lib/mapStatus'
import { MobileMenu } from './MobileMenu'
import { renderWithQuery } from './test/render'
import { server } from './test/server'

const MEMBER = { id: 7, nickname: '초코맘', role: 'USER' as const }

function signInAs(member: typeof MEMBER | null) {
  useSession.getState().signIn('t')
  server.use(http.get('*/api/members/me', () => (member ? HttpResponse.json(member) : new HttpResponse(null, { status: 503 }))))
}

type EntryOverrides = Partial<{ session: SessionStatus; mapStatus: MapStatus; active: boolean }>

function renderMenu(entry: EntryOverrides = {}, onStart = vi.fn(), onClose = vi.fn()) {
  const session = entry.session ?? useSession.getState().status
  renderWithQuery(
    <MobileMenu
      open
      id="menu"
      onClose={onClose}
      onStart={onStart}
      entry={{ session, mapStatus: entry.mapStatus ?? 'ready', active: entry.active ?? false }}
    />,
  )
  return { dialog: () => screen.getByRole('dialog', { name: '메뉴' }), onStart, onClose }
}

describe('MobileMenu(모바일 메뉴 서랍 내용, 명세 8.1)', () => {
  it('닫혀 있으면 서랍을 그리지 않는다', () => {
    useSession.getState().signOut()
    renderWithQuery(
      <MobileMenu open={false} id="menu" onClose={vi.fn()} onStart={vi.fn()} entry={{ session: 'signedOut', mapStatus: 'ready', active: false }} />,
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('머리: 워드마크 "멍냥지도"(제목 역할 없음)와 [✕] "메뉴 닫기". 바닥 고지 줄이 있다', () => {
    useSession.getState().signOut()
    const { dialog } = renderMenu()
    expect(dialog().querySelector('.mobile-menu__wordmark')).toHaveTextContent(/^멍냥지도$/)
    expect(within(dialog()).queryByRole('heading')).not.toBeInTheDocument()
    expect(within(dialog()).getByRole('button', { name: '메뉴 닫기' })).toHaveFocus()
    expect(within(dialog()).getByText('지도 데이터 © 카카오 · 장소 정보 출처는 상세에서 확인')).toBeInTheDocument()
  })

  it('비로그인: 안내 문장 + 주 버튼 [로그인](안내가 설명). 펼치면 "로그인 방법" 안 제공자가 컨텍스트의 start를 부른다', async () => {
    useSession.getState().signOut()
    const onLogin = vi.fn()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <LoginStartContext.Provider value={loginStartOptions(onLogin, { mock: true, clientIds: {} })}>
          <MobileMenu open id="menu" onClose={vi.fn()} onStart={vi.fn()} entry={{ session: 'signedOut', mapStatus: 'ready', active: false }} />
        </LoginStartContext.Provider>
      </QueryClientProvider>,
    )
    const dialog = screen.getByRole('dialog', { name: '메뉴' })
    const login = within(dialog).getByRole('button', { name: '로그인' })
    expect(login).toHaveClass('review-button--primary')
    expect(login).toHaveAccessibleDescription('로그인하면 리뷰를 쓰고 장소를 제보할 수 있어요.')

    await userEvent.click(login)
    const group = within(dialog).getByRole('group', { name: '로그인 방법' })
    expect(group).not.toHaveClass('account__providers')
    await userEvent.click(within(group).getByRole('button', { name: '카카오로 로그인' }))
    expect(onLogin).toHaveBeenCalledWith('kakao')
  })

  it('로그인: "{닉네임} 님" + [로그아웃]. 로그인 제공자 줄은 없다', async () => {
    signInAs(MEMBER)
    const { dialog } = renderMenu()
    expect(await within(dialog()).findByText('초코맘 님')).toBeInTheDocument()
    expect(within(dialog()).getByRole('button', { name: '로그아웃' })).toBeEnabled()
    expect(within(dialog()).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
  })

  it('로그인했지만 닉네임을 아직 모르면 [로그아웃]만', async () => {
    signInAs(null)
    const { dialog } = renderMenu()
    expect(within(dialog()).getByRole('button', { name: '로그아웃' })).toBeInTheDocument()
    expect(within(dialog()).queryByText(/ 님$/)).not.toBeInTheDocument()
  })

  it('세션 확인 중(unknown)이면 계정 구역을 그리지 않는다', () => {
    const { dialog } = renderMenu({ session: 'unknown' })
    expect(within(dialog()).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(within(dialog()).queryByRole('button', { name: '로그아웃' })).not.toBeInTheDocument()
    expect(dialog().querySelector('.mobile-menu__account')).toBeNull()
  })

  it('[로그아웃]하면 서랍은 열린 채이고 포커스는 새로 생긴 [로그인]으로 간다(Q5-7)', async () => {
    signInAs(MEMBER)
    const { dialog, onClose } = renderMenu()
    await within(dialog()).findByText('초코맘 님')
    await userEvent.click(within(dialog()).getByRole('button', { name: '로그아웃' }))
    const login = await within(dialog()).findByRole('button', { name: '로그인' })
    await waitFor(() => expect(login).toHaveFocus())
    expect(onClose).not.toHaveBeenCalled()
  })

  it('서랍이 열린 채 다른 이유로 세션이 풀려도 "장소 제보"의 포커스는 그대로다', async () => {
    signInAs(MEMBER)
    const { dialog } = renderMenu()
    await within(dialog()).findByText('초코맘 님')
    const item = within(dialog()).getByRole('button', { name: '장소 제보' })
    item.focus()
    act(() => useSession.getState().signOut())
    expect(within(dialog()).getByRole('button', { name: '로그인' })).toBeInTheDocument()
    expect(item).toHaveFocus()
  })

  it('목록은 role="menu"가 아닌 <ul><li><button>이고 "장소 제보"를 누르면 onStart', async () => {
    useSession.getState().signOut()
    const { dialog, onStart } = renderMenu()
    expect(within(dialog()).queryByRole('menu')).not.toBeInTheDocument()
    expect(within(dialog()).queryByRole('menuitem')).not.toBeInTheDocument()
    const item = within(dialog()).getByRole('button', { name: '장소 제보' })
    expect(item.closest('li')?.parentElement?.tagName).toBe('UL')
    await userEvent.click(item)
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['지도 오류(W-04)', { mapStatus: 'error' }, '지도를 불러오지 못해 지금은 제보할 수 없어요.', false],
    ['로그인 확인 중(W-05)', { session: 'unknown' }, '로그인 확인 중…', true],
    ['지도 불러오는 중(W-03)', { mapStatus: 'loading' }, '지도를 불러온 뒤 제보할 수 있어요.', false],
  ] as [string, EntryOverrides, string, boolean][])('%s이면 항목이 비활성이고 같은 <li> 안에 이유 줄이 설명으로 묶인다', (_label, entry, text, status) => {
    if (entry.session !== 'unknown') useSession.getState().signOut()
    const { dialog } = renderMenu(entry)
    const item = within(dialog()).getByRole('button', { name: '장소 제보' })
    expect(item).toBeDisabled()
    const reason = item.closest('li')?.querySelector('.mobile-menu__reason')
    expect(reason).not.toBeNull()
    expect(item).toHaveAccessibleDescription(reason!.textContent!)
    expect(reason).toHaveTextContent(text)
    if (status) expect(reason).toHaveAttribute('role', 'status')
    else expect(reason).not.toHaveAttribute('role')
  })

  it('제보 중이면 이유 줄 없이 비활성', () => {
    useSession.getState().signOut()
    const { dialog } = renderMenu({ active: true, mapStatus: 'error' })
    const item = within(dialog()).getByRole('button', { name: '장소 제보' })
    expect(item).toBeDisabled()
    expect(item).not.toHaveAttribute('aria-describedby')
    expect(dialog().querySelector('.mobile-menu__reason')).toBeNull()
  })
})
