import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { QueryClient } from '@tanstack/react-query'
import { expect } from 'vitest'
import { useMapStore } from '../features/map/useMapStore'
import { getGetApiMembersMeQueryKey, postApiAuthProviderLogin, refreshSession, useSession } from '../shared/api'
import { getApiPlaceSubmissionsNearby } from '../shared/api/generated/pawmap'
import { expireMockSession } from '../shared/api/mocks/handlers'
import { SUBMISSION_CENTER } from './fixtures/submissions'
import { departures, lastDeparture, reopen } from './loginRoundTrip'
import { server } from './server'

// 문구 PR S-2 경계 테스트(App.signin.*.test.tsx)가 같이 쓰는 장면 도우미.
// vi.mock(loginUrl, KakaoMap)은 각 테스트 파일이 직접 건다(vi.mock은 파일 단위).

export type User = ReturnType<typeof userEvent.setup>

export const C01 = '제보하려면 로그인해 주세요.'
export const C10 = '로그인이 풀렸어요. 다시 로그인해 주세요.'

export function recordRequests() {
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => {
    const url = new URL(request.url)
    seen.push(`${request.method} ${url.pathname}${url.search}`)
  })
  return seen
}

export async function rememberSignIn() {
  const res = await postApiAuthProviderLogin('kakao', { code: 'seed', redirectUri: 'http://localhost/auth/callback/kakao' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
}

export const headAccount = () => document.querySelector('.account') as HTMLElement
export const entry = () => screen.getAllByRole('button', { name: '장소 제보' })[0]
export const bandOf = (text: string) => screen.getByText(text).closest('.notice-band') as HTMLElement
export const nameInput = () => screen.getByRole('textbox', { name: '장소 이름' })

/** 로그인한 채 지도를 열고 제보 장소 근처로 옮긴다. QueryClient도 돌려준다(회원 캐시를 만지는 장면용). */
export async function openSignedIn() {
  await rememberSignIn()
  const { client } = await reopen('/')
  await waitFor(() => within(headAccount()).getByRole('button', { name: '로그아웃' }))
  act(() => useMapStore.setState({ center: { ...SUBMISSION_CENTER }, focusCenter: { ...SUBMISSION_CENTER }, explored: true }))
  await waitFor(() => expect(entry()).toBeEnabled())
  return { user: userEvent.setup(), client }
}

export async function toPick(user: User) {
  await user.click(entry())
  await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
}

export async function toForm(user: User) {
  await toPick(user)
  await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
  await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
  await screen.findByRole('heading', { level: 2, name: '장소 정보와 리뷰' })
}

export async function fillRest(user: User) {
  await user.click(screen.getByRole('radio', { name: '카페' }))
  await user.click(screen.getByRole('checkbox', { name: '강아지' }))
  await user.click(screen.getByRole('checkbox', { name: '소형' }))
  await user.click(screen.getByRole('radio', { name: '실내까지' }))
  await user.click(screen.getByRole('radio', { name: '예' }))
}

export async function fillForm(user: User, name = '입구 확인 카페') {
  await user.click(nameInput())
  await user.paste(name)
  await fillRest(user)
}

/** 다른 요청이 401이 되어 세션이 풀린다(리프레시도 실패). */
export async function loseSessionElsewhere() {
  expireMockSession()
  await act(async () => {
    await getApiPlaceSubmissionsNearby({ lat: 37.5, lng: 127 }).catch(() => undefined)
  })
  expect(useSession.getState().status).toBe('signedOut')
}

/** 이 탭에서 세션이 돌아온다(추가 리뷰 1, T-7). 새 로그인 뒤 리프레시가 성공해 signedIn이 되는 실제 경로다. */
export async function regainSession() {
  await rememberSignIn()
  await act(async () => {
    await refreshSession()
  })
  expect(useSession.getState().status).toBe('signedIn')
}

/** 회원 캐시를 비워 "작성 회원 모름" 상태로 만든다. */
export function forgetMember(client: QueryClient) {
  client.removeQueries({ queryKey: getGetApiMembersMeQueryKey() })
  expect(client.getQueryData(getGetApiMembersMeQueryKey())).toBeUndefined()
}

export function providersOf(login: HTMLElement) {
  const id = login.getAttribute('aria-controls')
  const group = id ? document.getElementById(id) : null
  if (!group) throw new Error('제공자 줄이 펼쳐지지 않았습니다.')
  return group
}

/** [로그인] → [카카오로 로그인]. 기록된 떠남을 돌려준다. */
export async function leaveThrough(user: User, login: HTMLElement) {
  if (login.getAttribute('aria-expanded') !== 'true') await user.click(login)
  const before = departures.length
  await user.click(within(providersOf(login)).getByRole('button', { name: '카카오로 로그인' }))
  expect(departures).toHaveLength(before + 1)
  return lastDeparture()
}

export const headLogin = () => within(headAccount()).getByRole('button', { name: '로그인' })
export const bandLogin = (band: HTMLElement) => within(band).getByRole('button', { name: '로그인' })

/** 세션을 만료시키고 [제보 등록]을 눌러 401로 끝나게 한다. */
export async function expireAndSubmit(user: User) {
  expireMockSession()
  await user.click(screen.getByRole('button', { name: '제보 등록' }))
}
