import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { toReportPayload } from './features/report/reportDraft'
import { postApiAuthProviderLogin, useSession } from './shared/api'
import { MOCK_MEMBER } from './shared/api/mocks/handlers'
import { saveLoginDraft } from './shared/lib/loginDraft'
import { JAMSIL } from './test/fixtures/places'
import { reopen } from './test/loginRoundTrip'
import { setMobileViewport } from './test/media'
import { renderWithQuery } from './test/render'
import { hasDetailMark } from './useDetailHistory'

// 앱 단위(뒤로 PR 설계안 5.2, A1~A12): 브라우저 뒤로 = 상세 닫기. 가짜 타이머는 쓰지 않는다.
// "닫힌 뒤"의 판정은 표식이 없고, 뒤로 한 번이면 앱을 열기 전 칸(PREVIOUS_PAGE)에 닿으며 상세가 다시 열리지 않는 것이다.
// 뒤로·앞으로와 화면에서 닫기(훅의 history.back())는 이동이 끝날 때까지 테스트 안에서 기다린다(dev-lead 결재 7.2).

vi.mock('./features/auth/loginUrl', async (importOriginal) =>
  (await import('./test/loginRoundTrip')).withRecordedNavigation(await importOriginal<typeof import('./features/auth/loginUrl')>()),
)
vi.mock('./features/map/KakaoMap', async () => {
  const { useEffect } = await import('react')
  const { useMapStore: store } = await import('./features/map/useMapStore')
  return {
    KakaoMap: ({ onSelectPlace }: { onSelectPlace: (id: number) => void }) => {
      useEffect(() => store.getState().setMapStatus('ready'), [])
      return (
        <div data-testid="map">
          <button type="button" onClick={() => onSelectPlace(7)}>
            지도 마커 선택
          </button>
          <button type="button" onClick={() => onSelectPlace(9)}>
            다른 지도 마커 선택
          </button>
        </div>
      )
    },
  }
})

type User = ReturnType<typeof userEvent.setup>

const PREVIOUS_PAGE = { page: 'previous' }
const WIDTHS = [
  ['데스크톱', false],
  ['모바일', true],
] as const

const nextTurn = () => new Promise<void>((resolve) => setImmediate(() => resolve()))
/** 대기 중인 기록 이동이 끝날 때까지 기다린다. jsdom은 이동을 작업 안의 작업으로 두 번 미룬다. */
const settle = () =>
  act(async () => {
    await nextTurn()
    await nextTurn()
  })
async function goBack() {
  window.history.back()
  await settle()
}
async function goForward() {
  window.history.forward()
  await settle()
}

const detail = () => screen.queryByRole('region', { name: '장소 상세' })
const list = () => screen.getByRole('list', { name: '장소 목록' })
const card = (name: RegExp) => within(list()).getByRole('button', { name })
const listBox = () => screen.getByTestId('list-scroll')
const panel = () => screen.getByTestId('panel-scroll')
const sheetStop = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
const drawer = () => screen.queryByRole('dialog', { name: '메뉴' })
const marker = () => screen.getByRole('button', { name: '지도 마커 선택' })
const otherMarker = () => screen.getByRole('button', { name: '다른 지도 마커 선택' })

async function detailOpened(name: string) {
  await screen.findByRole('heading', { level: 2, name })
  expect(hasDetailMark(window.history.state)).toBe(true)
}

async function openCard(user: User, number: string) {
  await user.click(card(new RegExp(`테스트 장소 ${number}`)))
  await detailOpened(`테스트 장소 ${number}`)
}

/** 닫힌 상태에서: 표식이 없고, 뒤로 한 번에 앱을 열기 전 칸으로 가며, 상세가 다시 열리지 않는다(R3). */
async function expectOneBackLeaves() {
  expect(detail()).not.toBeInTheDocument()
  expect(hasDetailMark(window.history.state)).toBe(false)
  await goBack()
  expect(window.history.state).toEqual(PREVIOUS_PAGE)
  expect(detail()).not.toBeInTheDocument()
}

async function renderApp({ mobile = false, signedIn = false } = {}) {
  if (mobile) setMobileViewport()
  if (signedIn) {
    const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
    if (res.status !== 200) throw new Error('목업 로그인 실패')
    useSession.getState().signIn(res.data.accessToken)
  }
  const user = userEvent.setup()
  renderWithQuery(<App />)
  await screen.findByRole('list', { name: '장소 목록' })
  return user
}

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
  // 앱을 열기 전 칸 하나를 두고 그 위에서 시작한다
  window.history.replaceState(PREVIOUS_PAGE, '')
  window.history.pushState(null, '')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('A1: 뒤로는 [✕]와 결과가 같다(R2)', () => {
  it.each(WIDTHS)('%s: 상세 닫힘, 목록 위치 복원, 그 카드 포커스, 시트 단계', async (_width, mobile) => {
    const user = await renderApp({ mobile })
    const scroller = () => (mobile ? panel() : listBox())

    async function openThenClose(close: () => Promise<void>) {
      scroller().scrollTop = 250
      await openCard(user, '04')
      if (mobile) expect(sheetStop()).toBe('full')
      // 열려 있는 동안 위치를 바꿔, 닫을 때 저장 위치를 되돌리는지 본다
      scroller().scrollTop = 0
      await close()
      await settle()
      expect(detail()).not.toBeInTheDocument()
      return {
        scrollTop: scroller().scrollTop,
        focused: document.activeElement?.getAttribute('data-place-id'),
        stop: sheetStop(),
      }
    }

    const byButton = await openThenClose(() => user.click(screen.getByRole('button', { name: '상세 닫기' })))
    const byBack = await openThenClose(goBack)

    expect(byBack).toEqual(byButton)
    expect(byBack.scrollTop).toBe(250)
    expect(byBack.focused).toBe(card(/테스트 장소 04/).getAttribute('data-place-id'))
    expect(card(/테스트 장소 04/)).toHaveFocus()
    if (mobile) expect(byBack.stop).toBe('mid')
    await expectOneBackLeaves()
  })
})

describe('A2: 핀으로 연 상세를 뒤로 닫는다', () => {
  it.each(WIDTHS)('%s: 그 장소 카드에 포커스한다', async (_width, mobile) => {
    const user = await renderApp({ mobile })
    if (mobile) expect(sheetStop()).toBe('mid')
    await user.click(marker())
    await detailOpened('테스트 장소 07')

    await goBack()

    expect(card(/테스트 장소 07/)).toHaveFocus()
    if (mobile) expect(sheetStop()).toBe('mid')
    await expectOneBackLeaves()
  })
})

describe('A3: 열린 채 장소를 바꿔도 칸은 하나다(R1)', () => {
  it.each(WIDTHS)('%s: 두 번 바꾼 뒤 뒤로 한 번에 닫힌다', async (_width, mobile) => {
    const user = await renderApp({ mobile })
    const push = vi.spyOn(window.history, 'pushState')
    await openCard(user, '04')
    await user.click(marker())
    await detailOpened('테스트 장소 07')
    await user.click(otherMarker())
    await detailOpened('테스트 장소 09')
    expect(push).toHaveBeenCalledTimes(1)

    await goBack()

    await expectOneBackLeaves()
  })
})

describe('A4: 화면에서 닫으면 기록 칸도 지워진다(R3)', () => {
  const CLOSERS = [
    ['[✕]', (user: User) => user.click(screen.getByRole('button', { name: '상세 닫기' }))],
    ['[← 목록으로]', (user: User) => user.click(screen.getByRole('button', { name: '목록으로' }))],
    ['Esc', (user: User) => user.keyboard('{Escape}')],
  ] as const

  describe.each(WIDTHS)('%s', (_width, mobile) => {
    it.each(CLOSERS)('%s', async (_name, close) => {
      const user = await renderApp({ mobile })
      await openCard(user, '04')
      const back = vi.spyOn(window.history, 'back')

      await close(user)
      await settle()

      expect(back).toHaveBeenCalledTimes(1)
      await expectOneBackLeaves()
    })
  })
})

describe('A5: 지명 검색 후보 선택으로 닫기(모바일)', () => {
  it('기록 칸이 지워지고 뒤로에 상세가 다시 열리지 않는다', async () => {
    const user = await renderApp({ mobile: true })
    await openCard(user, '04')

    await user.type(screen.getByRole('combobox'), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))
    await settle()

    await expectOneBackLeaves()
  })
})

describe('A6: 서랍 "장소 제보"로 닫기(모바일)', () => {
  it('상세 칸을 지우고, 제보 중에는 칸을 넣지 않는다(R5)', async () => {
    const user = await renderApp({ mobile: true, signedIn: true })
    await openCard(user, '04')
    const push = vi.spyOn(window.history, 'pushState')

    await user.click(screen.getByRole('button', { name: '메뉴' }))
    await user.click(within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('button', { name: '장소 제보' }))
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    await settle()
    expect(hasDetailMark(window.history.state)).toBe(false)

    await user.click(screen.getByRole('button', { name: '이 위치로 정하기' }))
    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await screen.findByRole('list', { name: '장소 목록' })
    await settle()

    expect(push).not.toHaveBeenCalled()
    await expectOneBackLeaves()
  })
})

// 상세가 열리면 화면에서는 숨는 조작이다. jsdom에서만 누를 수 있다(FQ-53 (c)의 회귀 가드)
describe('A7: jsdom 회귀 가드(실제 화면 경로 없음): 필터 변경으로 닫기', () => {
  const chip = (group: string, name: string) =>
    within(screen.getByRole('group', { name: group, hidden: true })).getByRole('button', { name, hidden: true })

  it.each([
    ['[끄기]', () => screen.getByRole('button', { name: '추가 요금 없음 끄기, 2곳' })],
    ['빈 결과 [필터 초기화]', () => screen.getByRole('button', { name: '필터 초기화' })],
    ['칩 변경', () => chip('업종, 하나만 고를 수 있어요', '숙소')],
  ])('%s: 기록 칸이 지워진다', async (_name, target) => {
    const user = await renderApp()
    // 숙소 + 추가 요금 없음 = 0곳(기본 목업)
    await user.click(chip('업종, 하나만 고를 수 있어요', '숙소'))
    await user.click(chip('동반 조건', '추가 요금 없음'))
    await screen.findByRole('group', { name: '하나만 끄면 볼 수 있어요' })
    await user.click(marker())
    await detailOpened('테스트 장소 07')

    await user.click(target())
    await settle()

    await expectOneBackLeaves()
  })
})

describe('A8: 닫은 뒤 앞으로 가기로 상세를 다시 열지 않는다(R4)', () => {
  const CLOSERS = [
    [
      '[✕]',
      async (user: User) => {
        await user.click(screen.getByRole('button', { name: '상세 닫기' }))
        await settle()
      },
    ],
    ['뒤로', () => goBack()],
  ] as const

  describe.each(WIDTHS)('%s', (_width, mobile) => {
    it.each(CLOSERS)('%s로 닫은 뒤', async (_name, close) => {
      const user = await renderApp({ mobile })
      await openCard(user, '04')
      await close(user)
      const pops = vi.fn()
      window.addEventListener('popstate', pops)

      await goForward()
      window.removeEventListener('popstate', pops)

      expect(pops).toHaveBeenCalledTimes(1) // 지운 칸에 실제로 왔다
      expect(detail()).not.toBeInTheDocument()
      expect(hasDetailMark(window.history.state)).toBe(false)
    })
  })
})

describe('A9: 상세가 아닌 조작은 기록을 건드리지 않는다(R5)', () => {
  function watchHistory() {
    const length = window.history.length
    const push = vi.spyOn(window.history, 'pushState')
    const back = vi.spyOn(window.history, 'back')
    return () => {
      expect(push).not.toHaveBeenCalled()
      expect(back).not.toHaveBeenCalled()
      expect(window.history.length).toBe(length)
    }
  }

  it('서랍을 열고 닫기(모바일)', async () => {
    const user = await renderApp({ mobile: true })
    const expectUntouched = watchHistory()

    await user.click(screen.getByRole('button', { name: '메뉴' }))
    expect(drawer()).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    expect(drawer()).not.toBeInTheDocument()
    await settle()

    expectUntouched()
  })

  it.each(WIDTHS)('%s: [지도 넓게 보기]', async (_width, mobile) => {
    const user = await renderApp({ mobile })
    const zoomer = vi.fn()
    act(() => useMapStore.getState().registerZoomer(zoomer))
    act(() => useMapStore.getState().setView({ center: { lat: 35.1, lng: 129.04 }, radius: 3000, radiusClamped: false }))
    const widen = await screen.findByRole('button', { name: '지도 넓게 보기' })
    const expectUntouched = watchHistory()

    await user.click(widen)
    expect(zoomer).toHaveBeenCalledTimes(1)
    act(() => useMapStore.getState().setView({ center: { ...JAMSIL }, radius: 6000, radiusClamped: false }))
    await screen.findByRole('list', { name: '장소 목록' })
    await settle()

    expectUntouched()
  })
})

describe('A10: 로그인 왕복 뒤 표식이 남은 칸에서 다시 열기', () => {
  it('마운트 때 옛 표식을 떼고, 신고 복원 상세는 칸 하나라 뒤로 한 번에 닫힌다', async () => {
    const res = await postApiAuthProviderLogin('kakao', { code: 'seed', redirectUri: 'http://localhost/auth/callback/kakao' })
    if (res.status !== 200) throw new Error('목업 로그인 실패')
    saveLoginDraft('report', MOCK_MEMBER.id, toReportPayload({ targetType: 'PLACE', targetId: 7, placeId: 7, reason: 'PETS_NOT_ALLOWED', memo: '' }), Date.now())
    // reopen은 주소를 맞추며 state를 비운다. 그 첫 호출에 옛 문서의 표식을 실어 "표식이 남은 칸에서 새 문서"를 만든다
    const replace = window.history.replaceState.bind(window.history)
    const replaceSpy = vi
      .spyOn(window.history, 'replaceState')
      .mockImplementationOnce((_state, unused, url) => replace({ pawmapDetail: 'old-document' }, unused, url))
    const push = vi.spyOn(window.history, 'pushState')

    await reopen('/')
    await detailOpened('테스트 장소 07')

    expect(replaceSpy).toHaveBeenCalledWith(null, '') // 마운트 때 표식을 뗐다
    expect(push).toHaveBeenCalledTimes(1)
    await goBack()
    await expectOneBackLeaves()
  })

  it('StrictMode: 표식이 남은 칸에서 마운트한 뒤 연 상세도 뒤로 한 번에 닫힌다', async () => {
    window.history.replaceState({ pawmapDetail: 'old-document' }, '')
    const user = userEvent.setup()
    renderWithQuery(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    await screen.findByRole('list', { name: '장소 목록' })
    expect(hasDetailMark(window.history.state)).toBe(false)

    await openCard(user, '04')
    await goBack()

    await expectOneBackLeaves()
  })
})

describe('A11: bfcache 복귀(pageshow persisted)', () => {
  const pageshow = () =>
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })

  it.each(WIDTHS)('%s: 상세와 표식은 그대로이고 뒤로 한 번에 닫힌다', async (_width, mobile) => {
    const user = await renderApp({ mobile })
    await openCard(user, '04')
    const push = vi.spyOn(window.history, 'pushState')
    const back = vi.spyOn(window.history, 'back')

    pageshow()
    await settle()

    expect(detail()).toBeInTheDocument()
    expect(hasDetailMark(window.history.state)).toBe(true)
    expect(push).not.toHaveBeenCalled()
    expect(back).not.toHaveBeenCalled()
    await goBack()
    await expectOneBackLeaves()
  })

  it('모바일: 상세 위에 열린 서랍은 기존대로 닫히고 상세는 남는다', async () => {
    const user = await renderApp({ mobile: true })
    await openCard(user, '04')
    await user.click(screen.getByRole('button', { name: '메뉴' }))
    expect(drawer()).toBeInTheDocument()

    pageshow()
    await settle()

    expect(drawer()).not.toBeInTheDocument()
    expect(detail()).toBeInTheDocument()
    expect(hasDetailMark(window.history.state)).toBe(true)
    await goBack()
    await expectOneBackLeaves()
  })
})

// 대표 결정(12-30) (가). 포커스는 jsdom이 inert를 무시하므로 QA(BQ-12)에서 본다
describe('A12: 모바일 상세 위에 서랍이 열린 채 뒤로', () => {
  it('상세만 닫고 서랍은 열린 채 둔다', async () => {
    const user = await renderApp({ mobile: true })
    await openCard(user, '04')
    await user.click(screen.getByRole('button', { name: '메뉴' }))
    const push = vi.spyOn(window.history, 'pushState')

    await goBack()

    expect(drawer()).toBeInTheDocument()
    expect(detail()).not.toBeInTheDocument()
    expect(hasDetailMark(window.history.state)).toBe(false)
    expect(push).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    await settle()
    await expectOneBackLeaves()
  })
})
