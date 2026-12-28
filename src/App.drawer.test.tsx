import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { postApiAuthProviderLogin, useSession, type Place } from './shared/api'
import { seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { PLACE_DEFAULTS } from './test/fixtures/places'
import { OTHER_MEMBER_ID, SUBMISSION_CENTER, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { setMobileViewport, setViewportMatches } from './test/media'
import { failOnce } from './test/mockFailures'
import { renderWithQuery } from './test/render'
import { server } from './test/server'

// C1b B-2: 서랍을 여닫아도 제보·신고가 그대로인지(Q-5, Q-d 매트릭스), 폭 변화, 닫은 뒤 포커스 순서, 캡처 Esc.
// S-16·R-09(로그인 복귀)는 App.drawer.restore.test가 본다. jsdom은 inert를 무시하므로 배경 차단은 QM-1 몫이다.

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
  id: 900_301, name: '서랍 확인 카페', category: 'CAFE', lat: 37.5662, lng: 126.9781,
  allowedPets: ['DOG'], petDedicated: false, petPolicies: [], ...PLACE_DEFAULTS,
}
/** 근처에 등록된 장소가 없는 곳(S-05) */
const EMPTY_SPOT = { lat: 35.1, lng: 129.04 }
const MEMO = '지금은 출입이 안 돼요'

type User = ReturnType<typeof userEvent.setup>

const drawer = () => screen.getByRole('dialog', { name: '메뉴' })
const queryDrawer = () => screen.queryByRole('dialog', { name: '메뉴' })
const menuButton = () => screen.getByRole('button', { name: '메뉴' })
const layout = () => document.querySelector('.layout') as HTMLElement
const entry = () => screen.getAllByRole('button', { name: '장소 제보' })[0]
const heading = (name: string) => screen.findByRole('heading', { level: 2, name })
const submitButton = () => screen.getByRole('button', { name: /^(제보 등록|등록하는 중…)$/ })
const placeForm = () => screen.getByRole('form', { name: '장소 신고 입력' })

async function renderSignedIn(center: { lat: number; lng: number } = SUBMISSION_CENTER) {
  const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
  if (res.status !== 200) throw new Error('목업 로그인 실패')
  useSession.getState().signIn(res.data.accessToken)
  useMapStore.setState({ center: { ...center }, focusCenter: { ...center }, explored: true })
  const user = userEvent.setup()
  renderWithQuery(<App />)
  await waitFor(() => expect(screen.queryByText('주변 장소를 찾는 중…')).not.toBeInTheDocument())
  await waitFor(() => expect(entry()).toBeEnabled())
  return user
}

async function toPick(user: User) {
  await user.click(entry())
  await heading('제보할 위치 정하기')
}
async function toNearby(user: User) {
  await toPick(user)
  await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
}
async function toForm(user: User) {
  await toNearby(user)
  await user.click(await screen.findByRole('button', { name: '여기에 없어요' }))
  await heading('장소 정보와 리뷰')
}
async function fill(user: User) {
  await user.type(screen.getByRole('textbox', { name: '장소 이름' }), '서랍 테스트 카페')
  await user.click(screen.getByRole('radio', { name: '카페' }))
  await user.click(screen.getByRole('checkbox', { name: '고양이' }))
  await user.click(screen.getByRole('radio', { name: '실내까지' }))
  await user.click(screen.getByRole('radio', { name: '아니요' }))
  await user.type(screen.getByRole('textbox', { name: /한 줄 후기/ }), '조용해요')
}
async function toReport(user: User) {
  const list = await screen.findByRole('list', { name: '장소 목록' })
  await user.click(await within(list).findByRole('button', { name: new RegExp(PLACE.name) }))
  await user.click(await screen.findByRole('button', { name: `${PLACE.name} 장소 신고` }))
  // 리뷰 조회가 끝난 뒤를 기준으로 삼는다
  await screen.findByText('아직 리뷰가 없어요.')
}
async function fillReport(user: User) {
  await user.click(within(placeForm()).getByRole('radio', { name: '동반 불가' }))
  await user.type(within(placeForm()).getByRole('textbox', { name: '메모 (선택)' }), MEMO)
}

/** 응답을 붙잡아 둔다. 놓으면 기본 목업 응답이 간다. */
function hold(method: 'get' | 'post', path: string) {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http[method](
      `*${path}`,
      async () => {
        await gate
      },
      { once: true },
    ),
  )
  return () => act(() => release())
}

/** 서랍을 여닫는 동안 바뀌면 안 되는 것: 시트 본문(글·입력값·같은 DOM 노드), 시트 단계, 배치, 지도 좌표 */
function capture() {
  const body = screen.getByTestId('panel-scroll')
  const root = body.querySelector('.submission-step, .report-form') as HTMLElement
  const { center, focusCenter } = useMapStore.getState()
  return {
    root,
    state: {
      html: body.innerHTML,
      fields: Array.from(body.querySelectorAll<HTMLInputElement>('input, textarea')).map((f) => [f.type, f.value, f.checked]),
      stop: document.querySelector('.sheet')?.getAttribute('data-sheet-stop'),
      layout: layout().className,
      center,
      focusCenter,
    },
  }
}

/** [✕]·Esc·가림막으로 한 번씩 여닫고, 그때마다 화면·입력값이 그대로이고 요청이 0건인지 본다. */
async function expectDrawerKeepsEverything(user: User) {
  // 앞 동작의 늦은 갱신(포커스·알림)이 끝난 뒤를 기준으로 삼는다
  await act(async () => {})
  const before = capture()
  expect(before.root).not.toBeNull()
  const seen: string[] = []
  server.events.on('request:start', ({ request }) => seen.push(`${request.method} ${new URL(request.url).pathname}`))
  for (const how of ['close', 'escape', 'scrim']) {
    await user.click(menuButton())
    expect(drawer()).toBeInTheDocument()
    if (how === 'close') await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    if (how === 'escape') await user.keyboard('{Escape}')
    if (how === 'scrim') await user.click(document.querySelector('.drawer__scrim') as HTMLElement)
    expect(queryDrawer()).not.toBeInTheDocument()
    expect(menuButton()).toHaveFocus()
    const after = capture()
    expect(after.root).toBe(before.root)
    expect(after.state).toEqual(before.state)
  }
  expect(seen).toEqual([])
  server.events.removeAllListeners()
}

beforeEach(() => {
  setMobileViewport()
  useMapStore.setState({ ...useMapStore.getInitialState(), mapStatus: 'ready' }, true)
  seedMockSubmittedPlace(PLACE, OTHER_MEMBER_ID)
  for (const place of TEST_SUBMITTED_PLACES) seedMockSubmittedPlace(place, OTHER_MEMBER_ID)
})

afterEach(() => {
  server.events.removeAllListeners()
  vi.restoreAllMocks()
})

describe('Q-5 매트릭스: 제보 중 서랍 여닫기', () => {
  it('S-03 위치 고르기', async () => {
    const user = await renderSignedIn()
    await toPick(user)
    await expectDrawerKeepsEverything(user)
  })

  it('S-04 근처 확인 중. 여닫은 뒤 응답이 오면 S-06으로 간다', async () => {
    const user = await renderSignedIn()
    await toPick(user)
    const release = hold('get', '/api/place-submissions/nearby')
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByText(/확인하는 중|찾는 중/)
    await expectDrawerKeepsEverything(user)
    await release()
    expect(await screen.findByRole('button', { name: '여기에 없어요' })).toBeInTheDocument()
  })

  it('S-05 근처 장소 없음', async () => {
    const user = await renderSignedIn(EMPTY_SPOT)
    await toNearby(user)
    await screen.findByRole('button', { name: '장소 정보 입력하기' })
    await expectDrawerKeepsEverything(user)
  })

  it('S-06 근처 장소 목록', async () => {
    const user = await renderSignedIn()
    await toNearby(user)
    await screen.findByRole('button', { name: '여기에 없어요' })
    await expectDrawerKeepsEverything(user)
  })

  it('S-07 근처 조회 실패', async () => {
    const user = await renderSignedIn()
    await toPick(user)
    failOnce('get', '/api/place-submissions/nearby', 'network')
    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await screen.findByRole('alert')
    await expectDrawerKeepsEverything(user)
  })

  it('S-08 입력', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fill(user)
    await expectDrawerKeepsEverything(user)
  })

  it('S-09 검증 오류', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await user.click(screen.getByRole('checkbox', { name: '고양이' }))
    await user.click(submitButton())
    expect(screen.getByText('장소 이름을 입력해 주세요.', { exact: false })).toBeInTheDocument()
    await expectDrawerKeepsEverything(user)
  })

  it('S-10 전송 중. 여닫은 뒤 응답이 오면 등록이 끝난다', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fill(user)
    const release = hold('post', '/api/place-submissions')
    await user.click(submitButton())
    expect(submitButton()).toHaveTextContent('등록하는 중…')
    await expectDrawerKeepsEverything(user)
    await release()
    expect(await screen.findByRole('heading', { level: 2, name: '서랍 테스트 카페' })).toBeInTheDocument()
  })

  it('S-14 중단 확인', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fill(user)
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    expect(screen.getByRole('button', { name: '버리기' })).toBeInTheDocument()
    await expectDrawerKeepsEverything(user)
  })

  it('S-15 전송 실패', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fill(user)
    failOnce('post', '/api/place-submissions', 'network')
    await user.click(submitButton())
    await screen.findByRole('alert')
    await expectDrawerKeepsEverything(user)
  })
})

describe('Q-5 매트릭스: 신고 입력 중 서랍 여닫기', () => {
  it('R-02 입력', async () => {
    const user = await renderSignedIn()
    await toReport(user)
    await fillReport(user)
    await expectDrawerKeepsEverything(user)
  })

  it('R-03 입력 오류', async () => {
    const user = await renderSignedIn()
    await toReport(user)
    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))
    expect(screen.getByText('신고 사유를 골라 주세요.', { exact: false })).toBeInTheDocument()
    await expectDrawerKeepsEverything(user)
  })

  it('R-04 전송 중', async () => {
    const user = await renderSignedIn()
    await toReport(user)
    await fillReport(user)
    const release = hold('post', '/api/reports')
    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))
    expect(within(placeForm()).getByRole('button', { name: /보내는 중/ })).toBeDisabled()
    await expectDrawerKeepsEverything(user)
    await release()
  })

  it('R-07 실패 띠', async () => {
    const user = await renderSignedIn()
    await toReport(user)
    await fillReport(user)
    failOnce('post', '/api/reports', 'network')
    await user.click(within(placeForm()).getByRole('button', { name: '신고 보내기' }))
    await screen.findByRole('alert')
    await expectDrawerKeepsEverything(user)
  })
})

describe('캡처 Esc: 서랍이 먼저 받는다', () => {
  // jsdom은 inert를 무시해 뒤 화면 요소에 포커스를 둘 수 있다. 서랍의 캡처 듣기가 없으면 그 요소의 Esc 처리기가 돈다.
  it('S-14 [계속 쓰기]에 포커스가 남아 있어도 Esc는 서랍만 닫고 중단 확인은 그대로다', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fill(user)
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await user.click(menuButton())
    screen.getByRole('button', { name: '계속 쓰기' }).focus()
    await user.keyboard('{Escape}')
    expect(queryDrawer()).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '계속 쓰기' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '버리기' })).toBeInTheDocument()
  })
})

describe('폭 변화', () => {
  it('열린 채 데스크톱이 됐다가 모바일로 돌아와도 서랍은 닫힌 채이고, 제보 입력값은 그대로다. 다시 열 수 있다', async () => {
    const user = await renderSignedIn()
    await toForm(user)
    await fill(user)
    await user.click(menuButton())

    act(() => setViewportMatches(() => false))
    expect(queryDrawer()).not.toBeInTheDocument()
    act(() => setMobileViewport())
    expect(queryDrawer()).not.toBeInTheDocument()
    expect(layout()).not.toHaveAttribute('inert')
    // 폭 때문에 닫힌 것은 메뉴 버튼으로 포커스를 옮기지 않는다
    expect(menuButton()).not.toHaveFocus()
    expect(screen.getByRole('textbox', { name: '장소 이름' })).toHaveValue('서랍 테스트 카페')

    await user.click(menuButton())
    expect(screen.getByRole('button', { name: '메뉴 닫기' })).toHaveFocus()
  })
})

describe('닫은 뒤 포커스 순서(C-4)', () => {
  /** target이 포커스를 받는 순간 .layout에 inert가 있었는지 모은다. 실제 브라우저에서는 있으면 포커스가 실패한다 */
  function recordInertAtFocus(match: (el: HTMLElement) => boolean) {
    const seen: boolean[] = []
    const original = HTMLElement.prototype.focus
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      if (match(this)) seen.push(layout().hasAttribute('inert'))
      original.call(this, options)
    })
    return seen
  }

  it.each(['[✕]', 'Esc', '가림막'])('%s: 메뉴 버튼 focus()는 inert가 풀린 뒤에 불린다', async (how) => {
    const user = await renderSignedIn()
    await user.click(menuButton())
    const target = menuButton()
    const seen = recordInertAtFocus((el) => el === target)
    if (how === '[✕]') await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    if (how === 'Esc') await user.keyboard('{Escape}')
    if (how === '가림막') await user.click(document.querySelector('.drawer__scrim') as HTMLElement)
    // 가림막 누름은 jsdom이 포커스를 옮길 수 있어 마지막 호출(코드가 부른 것)을 본다
    expect(seen.at(-1)).toBe(false)
  })

  it('서랍 "장소 제보"(로그인): 단계 이름 focus()는 inert가 풀린 뒤이고 메뉴 버튼은 focus()를 받지 않는다', async () => {
    const user = await renderSignedIn()
    await user.click(menuButton())
    const target = menuButton()
    // 두 요소를 한 스파이로 본다(prototype 스파이가 있으면 인스턴스 spyOn은 같은 스파이를 돌려준다)
    const focused: string[] = []
    const inertAtFocus = recordInertAtFocus((el) => {
      if (el === target) focused.push('menu')
      if (!el.classList.contains('submission-step__title')) return false
      focused.push('title')
      return true
    })
    await user.click(within(drawer()).getByRole('button', { name: '장소 제보' }))
    await heading('제보할 위치 정하기')
    expect(inertAtFocus).toEqual([false])
    expect(focused).toEqual(['title'])
  })

  it('[로그아웃]으로 [로그인]에 포커스가 간 뒤 Tab은 서랍 안에 머물고 Esc는 메뉴 버튼으로 돌려준다', async () => {
    const user = await renderSignedIn()
    await user.click(menuButton())
    await user.click(within(drawer()).getByRole('button', { name: '로그아웃' }))
    const login = await within(drawer()).findByRole('button', { name: '로그인' })
    await waitFor(() => expect(login).toHaveFocus())
    await user.tab()
    expect(drawer()).toContainElement(document.activeElement as HTMLElement)
    await user.keyboard('{Escape}')
    expect(queryDrawer()).not.toBeInTheDocument()
    expect(menuButton()).toHaveFocus()
  })
})
