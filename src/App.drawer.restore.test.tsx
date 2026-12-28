import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStore } from './features/map/useMapStore'
import type { Place } from './shared/api'
import { seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { PLACE_DEFAULTS } from './test/fixtures/places'
import { OTHER_MEMBER_ID, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { resetDepartures, returnFromLogin } from './test/loginRoundTrip'
import { setMobileViewport } from './test/media'
import { server } from './test/server'
import { accountLogin, fillForm, leaveThrough, loseSessionElsewhere, openMap, toForm, waitSession, type User } from './test/signinScenes'

// C1b B-2: 로그인 복귀로 되살린 화면(S-16, R-09)에서 서랍을 여닫기. 서랍은 닫힌 채로 시작한다(D-c 조건 3).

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

const PLACE: Place = {
  id: 900_302, name: '서랍 복원 카페', category: 'CAFE', lat: 37.5662, lng: 126.9781,
  allowedPets: ['DOG'], petDedicated: false, petPolicies: [], ...PLACE_DEFAULTS,
}

const queryDrawer = () => screen.queryByRole('dialog', { name: '메뉴' })
const placeForm = () => screen.getByRole('form', { name: '장소 신고 입력' })
const fields = () =>
  Array.from(screen.getByTestId('panel-scroll').querySelectorAll<HTMLInputElement>('input, textarea')).map((f) => [f.type, f.value, f.checked])

async function expectDrawerKeeps(user: User) {
  const body = screen.getByTestId('panel-scroll')
  // 같은 DOM 노드인지까지 본다. 다시 마운트되면 글이 같아도 컴포넌트 안 상태가 새로 시작한다
  const root = () => body.querySelector('.submission-step, .report-form')
  const node = root()
  expect(node).not.toBeNull()
  const before = { html: body.innerHTML, fields: fields() }
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => seen.push(`${request.method} ${new URL(request.url).pathname}`))
  for (const how of ['close', 'escape', 'scrim']) {
    await user.click(screen.getByRole('button', { name: '메뉴' }))
    if (how === 'close') await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    if (how === 'escape') await user.keyboard('{Escape}')
    if (how === 'scrim') await user.click(document.querySelector('.drawer__scrim') as HTMLElement)
    expect(queryDrawer()).not.toBeInTheDocument()
    expect(root()).toBe(node)
    expect({ html: body.innerHTML, fields: fields() }).toEqual(before)
  }
  expect(seen).toEqual([])
}

async function leaveAndReturn(user: User) {
  await leaveThrough(user, await accountLogin(user))
  await returnFromLogin()
  await waitSession('signedIn')
}

beforeEach(() => {
  setMobileViewport()
  resetDepartures()
  useMapStore.setState(useMapStore.getInitialState(), true)
  seedMockSubmittedPlace(PLACE, OTHER_MEMBER_ID)
  for (const place of TEST_SUBMITTED_PLACES) seedMockSubmittedPlace(place, OTHER_MEMBER_ID)
})

afterEach(() => {
  server.events.removeAllListeners()
  window.history.replaceState(null, '', '/')
})

describe('Q-5 매트릭스: 로그인 복귀 뒤', () => {
  it('S-16 복원한 제보: 서랍은 닫힌 채 시작하고, 여닫아도 복원 화면이 그대로다', async () => {
    const { user } = await openMap({ signedIn: true })
    await toForm(user)
    await fillForm(user)
    await loseSessionElsewhere()
    await leaveAndReturn(user)
    await waitFor(() => expect(document.querySelector('.submission-step__restored')).not.toBeNull())
    // 복원 뒤 근처를 다시 확인한 결과까지 기다린다
    await screen.findByRole('button', { name: '여기에 없어요' })
    // 숨은 목록의 조회까지 끝난 뒤를 기준으로 삼는다
    await waitFor(() => expect(screen.queryByText('주변 장소를 찾는 중…')).not.toBeInTheDocument())
    expect(queryDrawer()).not.toBeInTheDocument()
    await expectDrawerKeeps(user)
    await user.click(screen.getByRole('button', { name: '여기에 없어요' }))
    expect(screen.getByRole('textbox', { name: '장소 이름' })).toHaveValue('입구 확인 카페')
  })

  it('R-09 복원한 신고 입력: 여닫아도 사유·메모·복원 띠가 그대로다', async () => {
    const { user } = await openMap({ signedIn: true })
    const list = await screen.findByRole('list', { name: '장소 목록' })
    await user.click(await within(list).findByRole('button', { name: new RegExp(PLACE.name) }))
    await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
    await user.click(within(placeForm()).getByRole('radio', { name: '동반 불가' }))
    await user.type(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' }), '복원할 메모')
    await loseSessionElsewhere()
    await leaveAndReturn(user)
    await waitFor(() => expect(document.querySelector('.report-restored')).not.toBeNull())
    await screen.findByText('아직 리뷰가 없어요.')
    expect(queryDrawer()).not.toBeInTheDocument()
    await expectDrawerKeeps(user)
    expect(within(placeForm()).getByRole('radio', { name: '동반 불가' })).toBeChecked()
    expect(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' })).toHaveValue('복원할 메모')
  })
})
