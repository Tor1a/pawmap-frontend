import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { useSession } from '../../shared/api'
import { renderWithQuery } from '../../test/render'
import { server } from '../../test/server'
import { AccountMenu } from './AccountMenu'

const MEMBER = { id: 7, nickname: '초코맘', role: 'USER' as const }

function signInAs(member: typeof MEMBER) {
  useSession.getState().signIn('t')
  server.use(http.get('*/api/members/me', () => HttpResponse.json(member)))
}

describe('AccountMenu', () => {
  it('signed out: login shows provider choices', async () => {
    useSession.getState().signOut()
    const onLogin = vi.fn()
    renderWithQuery(<AccountMenu config={{ mock: false, clientIds: { kakao: 'k', naver: 'n' } }} onLogin={onLogin} />)

    await userEvent.click(screen.getByRole('button', { name: '로그인' }))
    await userEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }))

    expect(screen.getByRole('button', { name: '네이버로 로그인' })).toBeEnabled()
    expect(onLogin).toHaveBeenCalledWith('kakao')
  })

  it('disables a provider without client id outside mock mode', async () => {
    useSession.getState().signOut()
    renderWithQuery(<AccountMenu config={{ mock: false, clientIds: { naver: 'n' } }} onLogin={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: '로그인' }))

    expect(screen.getByRole('button', { name: '카카오로 로그인' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '네이버로 로그인' })).toBeEnabled()
  })

  it('signed in: shows nickname and logs out', async () => {
    signInAs(MEMBER)
    renderWithQuery(<AccountMenu config={{ mock: true, clientIds: {} }} onLogin={vi.fn()} />)

    expect(await screen.findByText('초코맘')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }))

    expect(await screen.findByRole('button', { name: '로그인' })).toBeInTheDocument()
    expect(useSession.getState().status).toBe('signedOut')
  })

  it('logout failure still signs out locally', async () => {
    signInAs(MEMBER)
    server.use(http.post('*/api/auth/logout', () => new HttpResponse(null, { status: 503 })))
    renderWithQuery(<AccountMenu config={{ mock: true, clientIds: {} }} onLogin={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }))

    expect(await screen.findByRole('button', { name: '로그인' })).toBeInTheDocument()
    expect(useSession.getState().status).toBe('signedOut')
  })

  it('unknown status shows nothing yet', () => {
    renderWithQuery(<AccountMenu config={{ mock: true, clientIds: {} }} onLogin={vi.fn()} />)

    expect(screen.queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
  })
})
