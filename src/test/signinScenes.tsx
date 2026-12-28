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

// 로그인 입구 테스트(App.signin*.test.tsx)가 같이 쓰는 장면 도우미(C1b 보충 L-3으로 한 곳에 모음).
// vi.mock(loginUrl, KakaoMap)은 각 테스트 파일이 직접 건다(vi.mock은 파일 단위).
// 계정 입구: 데스크톱은 머리 AccountMenu(.account), 모바일(C1b)은 [메뉴] 서랍이다. account* 도우미가 폭에 따라 가린다.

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
/** 첫 [장소 제보]. 데스크톱은 머리, 모바일은 목록 끝이다. 서랍이 열린 뒤에는 배경 버튼을 잡으므로 서랍을 열기 전에만 부른다(jsdom은 inert를 무시) */
export const entry = () => screen.getAllByRole('button', { name: '장소 제보' })[0]
export const bandOf = (text: string) => screen.getByText(text).closest('.notice-band') as HTMLElement
export const nameInput = () => screen.getByRole('textbox', { name: '장소 이름' })

/** 모바일 폭(720px 이하)인지. 계정 입구가 서랍인지 가른다 */
export const isMobileWidth = () => window.matchMedia('(max-width: 720px)').matches

/** 화면 폭과 상관없이 세션 상태를 기다린다. 데스크톱의 화면 단언을 대신하지 않는다(MA-6) */
export async function waitSession(status: 'signedIn' | 'signedOut') {
  await waitFor(() => expect(useSession.getState().status).toBe(status))
}

/** 지도를 열고 제보 장소 근처로 옮긴다. QueryClient도 돌려준다(회원 캐시를 만지는 장면용). */
export async function openMap({ signedIn }: { signedIn: boolean }) {
  if (signedIn) await rememberSignIn()
  const { client } = await reopen('/')
  await waitSession(signedIn ? 'signedIn' : 'signedOut')
  // 데스크톱은 머리 계정 버튼을 화면으로 본다. 모바일은 머리 계정이 없다(임시 줄이 되돌아오지 않았다는 가드는 App.signin.test가 맡는다)
  if (!isMobileWidth()) await waitFor(() => within(headAccount()).getByRole('button', { name: signedIn ? '로그아웃' : '로그인' }))
  act(() => useMapStore.setState({ center: { ...SUBMISSION_CENTER }, focusCenter: { ...SUBMISSION_CENTER }, explored: true }))
  await waitFor(() => expect(entry()).toBeEnabled())
  return { user: userEvent.setup(), client }
}

/** 로그인한 채 지도를 연다 */
export async function openSignedIn() {
  return openMap({ signedIn: true })
}

/** 모바일이면 [메뉴] 서랍을 열어(이미 열렸으면 그대로) 돌려준다 */
async function openDrawer(user: User) {
  const open = screen.queryByRole('dialog', { name: '메뉴' })
  if (open) return open
  await user.click(await screen.findByRole('button', { name: '메뉴' }))
  return screen.getByRole('dialog', { name: '메뉴' })
}

/** 계정 입구의 [로그인]. 데스크톱은 머리 .account, 모바일은 서랍 계정 구역((ㄷ)) */
export async function accountLogin(user: User) {
  if (!isMobileWidth()) return within(headAccount()).getByRole('button', { name: '로그인' })
  return within(await openDrawer(user)).findByRole('button', { name: '로그인' })
}

/** 계정 입구의 [로그아웃]을 누른다 */
export async function accountLogout(user: User) {
  const box = isMobileWidth() ? await openDrawer(user) : headAccount()
  await user.click(within(box).getByRole('button', { name: '로그아웃' }))
}

/** 계정 입구에 그 회원이 보이는지 본다. 데스크톱은 머리 [로그아웃]·닉네임, 모바일은 서랍의 [로그아웃]·"{닉네임} 님" */
export async function expectMember(user: User, nickname: string) {
  if (!isMobileWidth()) {
    await waitFor(() => within(headAccount()).getByRole('button', { name: '로그아웃' }))
    await waitFor(() => within(headAccount()).getByText(nickname))
    return
  }
  const drawer = await openDrawer(user)
  await within(drawer).findByRole('button', { name: '로그아웃' })
  await within(drawer).findByText(`${nickname} 님`)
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

export const bandLogin = (band: HTMLElement) => within(band).getByRole('button', { name: '로그인' })

/** 세션을 만료시키고 [제보 등록]을 눌러 401로 끝나게 한다. */
export async function expireAndSubmit(user: User) {
  expireMockSession()
  await user.click(screen.getByRole('button', { name: '제보 등록' }))
}
