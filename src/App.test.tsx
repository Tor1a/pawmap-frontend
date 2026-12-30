import { readFileSync } from 'node:fs'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { server } from './test/server'
import { stubGeolocation } from './test/geolocation'
import { renderWithQuery } from './test/render'
import { AEWOL, JAMSIL } from './test/fixtures/places'
import { visibleText } from './test/text'
import { setMobileViewport, setViewportMatches } from './test/media'
import { spyScrollIntoView } from './test/scrollIntoView'
import { failOnce } from './test/mockFailures'
import { MAX_RADIUS_M, viewRadius } from './shared/lib/geo'
import { postApiAuthProviderLogin, useSession } from './shared/api'
import { MOCK_MEMBER } from './shared/api/mocks/handlers'
import { saveLoginDraft } from './shared/lib/loginDraft'
import { toReportPayload } from './features/report/reportDraft'

// 카카오맵 SDK는 jsdom에서 로드할 수 없으므로 전달된 장소 수와 마커 선택용 버튼만 보여준다.
// 모바일 시트가 넘기는 지도 틀 쓰임(초점 영역·잠금 막)과 선택 표시도 data 속성으로 드러낸다.
vi.mock('./features/map/KakaoMap', () => ({
  KakaoMap: ({
    places,
    onSelectPlace,
    rangeCircle,
    selectedPlaceId,
    viewport,
  }: {
    places: unknown[]
    onSelectPlace: (id: number) => void
    rangeCircle?: { center: { lat: number; lng: number }; radius: number }
    selectedPlaceId?: number | null
    viewport?: { anchor?: string; panOnlyIfOutside?: boolean; focusArea?: { top: number; bottom: number }; lock?: unknown }
  }) => (
    <div>
      <div
        data-testid="map"
        data-selected={selectedPlaceId ?? ''}
        data-focus-area={viewport?.focusArea ? `${viewport.focusArea.top},${viewport.focusArea.bottom}` : ''}
        data-locked={viewport?.lock ? 'yes' : 'no'}
        data-viewport={viewport ? `${viewport.anchor},${viewport.panOnlyIfOutside ? 'outside' : 'always'}` : ''}
      >
        markers:{places.length}
      </div>
      {rangeCircle && <div data-testid="range-circle">{JSON.stringify(rangeCircle)}</div>}
      <button type="button" onClick={() => onSelectPlace(7)}>
        지도 마커 선택
      </button>
      <button type="button" onClick={() => onSelectPlace(9)}>
        다른 지도 마커 선택
      </button>
      <button type="button" className="cluster-marker">
        묶음 확대
      </button>
    </div>
  ),
}))

// 데스크톱 결과 줄 "{위치} · {N}곳"(C2, G-1 4). 옛 검색 위 {위치} 줄을 대신한다
const desktopResult = () => document.querySelector('.sidebar__result')?.textContent

async function findList() {
  return screen.findByRole('list', { name: '장소 목록' })
}

const SEOCHON = { lat: 37.5797, lng: 126.9705 }

const cardNames = () =>
  within(screen.getByRole('list', { name: '장소 목록' }))
    .getAllByRole('button')
    .map((card) => card.textContent)

/** 이후의 장소 목록 요청을 release()를 부를 때까지 붙잡아 둔다. 그다음 기본 핸들러가 응답한다. */
function holdPlacesResponse() {
  let release = () => {}
  let requested = false
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.get('*/api/places', async () => {
      requested = true
      await released
      // 아무것도 반환하지 않으면 다음(기본) 핸들러로 넘어간다.
    }),
  )
  return { release: () => release(), requested: () => requested }
}

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
})

describe('App (내 주변 장소)', () => {
  it('현재 위치를 쓸 수 없으면 서울시청 주변 장소를 목록과 지도에 보여준다', async () => {
    renderWithQuery(<App />)

    expect(screen.getByText(/서울시청 주변/)).toBeInTheDocument()
    const list = await findList()
    expect(within(list).getAllByRole('button')).toHaveLength(9)
    expect(screen.getByTestId('map')).toHaveTextContent('markers:9')
  })

  it('고양이 필터를 누르면 고양이 동반 가능 장소만 보여준다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    await user.click(screen.getByRole('button', { name: '고양이' }))

    await waitFor(() => expect(screen.getByTestId('map')).toHaveTextContent('markers:5'))
    expect(screen.getByRole('button', { name: '고양이' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByText('테스트 장소 02')).not.toBeInTheDocument()
  })

  it('목록에서 장소를 고르면 상세를 보여주고 닫을 수 있다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()

    await user.click(within(list).getByRole('button', { name: /테스트 장소 04/ }))

    const detail = await screen.findByRole('region', { name: '장소 상세' })
    expect(await within(detail).findByRole('heading', { name: '테스트 장소 04' })).toBeInTheDocument()
    // 요약 줄(동반 가능)과 출처가 붙은 동반 근거를 함께 보여준다.
    expect(within(detail).getByText('동반 가능').nextElementSibling).toHaveTextContent('고양이')
    const evidence = within(detail).getByRole('region', { name: '출처별 동반 근거' })
    expect(within(evidence).getByText('출처: 테스트 출처 KTO')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
  })

  // 데스크톱은 상세가 열린 동안 검색이 숨는다(명세 3.2). 상세 중 검색은 떠 있는 검색 줄이 있는 모바일 폭에서 본다(C2 E12)
  it('모바일: 상세가 열린 채 후보를 고르면 지도 중심이 옮겨지고 상세가 닫힌다', async () => {
    setMobileViewport()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()
    await user.click(within(list).getByRole('button', { name: /테스트 장소 04/ }))
    await screen.findByRole('region', { name: '장소 상세' })

    await user.type(screen.getByRole('combobox'), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))

    expect(useMapStore.getState().center).toEqual({ lat: 37.5636, lng: 126.9826 })
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(document.querySelector('.sheet-head__result')).toHaveTextContent(/^서울 중구 명동 주변/)
  })

  it('검색한 뒤 지도를 끌면 현재 위치가 허용돼 있어도 보고 있는 위치 기준으로 안내한다', async () => {
    const geo = stubGeolocation()
    try {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await findList()
      act(() => geo.succeed(37.5, 127.0))
      await user.type(screen.getByRole('combobox'), '명동')
      await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))
      expect(desktopResult()).toMatch(/^서울 중구 명동 주변( · \d+곳)?$/)

      act(() => useMapStore.getState().markDragged())

      expect(desktopResult()).toMatch(/^지도에서 보고 있는 위치 주변( · \d+곳)?$/)
      expect(screen.queryByText('현재 위치 주변')).not.toBeInTheDocument()
    } finally {
      geo.restore()
    }
  })

  it('후보를 고른 뒤 목록에서 장소를 골라도 검색 힌트를 유지한다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.type(screen.getByRole('combobox'), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))

    await user.click(await screen.findByRole('button', { name: '지도 마커 선택' }))
    const list = await findList()
    await user.click(within(list).getAllByRole('button')[0])

    expect(desktopResult()).toMatch(/^서울 중구 명동 주변( · \d+곳)?$/)
  })

  // 상세 중에는 필터를 바꾸는 화면 경로가 없다(명세 3.2, C2 E13~E15). 필터 변경 → 선택 해제 연결은
  // 0곳 안 초기화 테스트와 usePlaceFilters.test가 맡는다
  it('데스크톱 상세가 열린 동안 검색·필터(반려동물·업종·조건)가 접근성 트리에 없고, 닫으면 돌아온다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()
    await user.click(within(list).getByRole('button', { name: /테스트 장소 02/ }))
    expect(await screen.findByRole('heading', { name: '테스트 장소 02' })).toBeInTheDocument()

    for (const name of ['전체', '고양이', '식당', '추가 요금 없음']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    }
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '장소 상세' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '고양이' })).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toBeInTheDocument()
  })

  it('위치 응답을 기다리는 동안 장소를 고르면 늦게 온 위치로 지도를 옮기지 않는다', async () => {
    const geo = stubGeolocation()
    try {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      const list = await findList()
      const before = useMapStore.getState().center

      await user.click(within(list).getByRole('button', { name: /테스트 장소 04/ }))
      act(() => geo.succeed(35.1, 129.1))

      expect(useMapStore.getState().center).toEqual(before)
      expect(desktopResult()).toMatch(/^지도에서 보고 있는 위치 주변( · \d+곳)?$/)
    } finally {
      geo.restore()
    }
  })

  it('필터를 바꾸면 새 결과가 오기 전에도 이전 필터의 장소를 보여주지 않는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    // 응답을 붙잡아 두고, 새 결과가 오기 전의 화면을 확인한다.
    const gate = holdPlacesResponse()
    await user.click(screen.getByRole('button', { name: '고양이' }))
    expect(screen.queryByText('테스트 장소 02')).not.toBeInTheDocument()
    expect(screen.getByTestId('map')).toHaveTextContent('markers:0')
    // 필터가 켜져 있으므로 조건에 맞는 장소를 찾는다고 안내한다(L-01).
    expect(screen.getByText('조건에 맞는 장소를 찾는 중…')).toBeInTheDocument()

    gate.release()
    await waitFor(() => expect(screen.getByTestId('map')).toHaveTextContent('markers:5'))
  })

  it('지명 후보를 고르면 새 결과가 오기 전에 이전 중심의 장소를 보여주지 않는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    const gate = holdPlacesResponse()
    await user.type(screen.getByRole('combobox'), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))
    await waitFor(() => expect(gate.requested()).toBe(true))

    expect(screen.queryByText('테스트 장소 01')).not.toBeInTheDocument()
    expect(screen.getByTestId('map')).toHaveTextContent('markers:0')
    expect(screen.getByText('주변 장소를 찾는 중…')).toBeInTheDocument()
    expect(useMapStore.getState().center).toEqual({ lat: 37.5636, lng: 126.9826 })

    gate.release()
    await waitFor(() => expect(screen.getByTestId('map')).not.toHaveTextContent('markers:0'))
    expect(useMapStore.getState().center).toEqual({ lat: 37.5636, lng: 126.9826 })
  })

  it('위치 권한이 거부된 뒤 검색하고 지도를 끌면 보고 있는 위치 기준으로 안내한다', async () => {
    const geo = stubGeolocation()
    try {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await findList()
      act(() => geo.fail())
      await user.type(screen.getByRole('combobox'), '명동')
      await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))

      act(() => useMapStore.getState().markDragged())

      expect(desktopResult()).toMatch(/^지도에서 보고 있는 위치 주변( · \d+곳)?$/)
      expect(screen.queryByText(/서울시청 주변/)).not.toBeInTheDocument()
    } finally {
      geo.restore()
    }
  })

  it('필터가 같으면 지도를 옮겨 다시 조회하는 동안 이전 결과를 유지한다', async () => {
    renderWithQuery(<App />)
    await findList()

    const gate = holdPlacesResponse()
    act(() => useMapStore.getState().setCenter(SEOCHON))
    await waitFor(() => expect(gate.requested()).toBe(true))
    expect(screen.getByTestId('map')).toHaveTextContent('markers:9')
    expect(cardNames()[0]).toContain('테스트 장소 01')

    gate.release()
    await waitFor(() => expect(cardNames()[0]).toContain('테스트 장소 09'))
  })
})

describe('App 장소 선택 시 스크롤', () => {
  const CARD_HEIGHT = 120
  let listHeight = 300

  // jsdom은 레이아웃을 계산하지 않으므로, 목록 영역과 카드 위치를 스크롤 값에 맞춰 흉내 낸다.
  beforeEach(() => {
    listHeight = 300
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.matches('[data-testid="list-scroll"]')) return new DOMRect(0, 0, 380, listHeight)
      if (this.matches('.place-card')) {
        const index = [...document.querySelectorAll('.place-card')].indexOf(this)
        const scrollTop = screen.getByTestId('list-scroll').scrollTop
        return new DOMRect(0, index * CARD_HEIGHT - scrollTop, 380, CARD_HEIGHT)
      }
      return new DOMRect()
    })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('데스크톱: 고를 때마다 상세 본문을 맨 위로', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const card = within(await findList()).getByRole('button', { name: /테스트 장소 04/ })
    const body = screen.getByTestId('panel-scroll')

    for (const target of [card, card, screen.getByRole('button', { name: '지도 마커 선택' })]) {
      body.scrollTop = 120
      await user.click(target)
      expect(body.scrollTop).toBe(0)
    }
  })

  // 데스크톱 상세가 열린 동안 목록은 숨기만 하고 위치를 건드리지 않는다(명세 3.2, C2 E28·E29). 상세 중 바꾸기는 마커로 한다
  it('닫으면 열기 전 목록 위치로 돌아가고 마지막으로 연 장소 카드에 포커스한다(마커로 바꾼 경우, 상세 중 재조회로 순서가 바뀐 경우 포함)', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()
    const scroller = screen.getByTestId('list-scroll')
    const bottom = 9 * CARD_HEIGHT - listHeight

    scroller.scrollTop = bottom
    await user.click(within(list).getByRole('button', { name: /테스트 장소 09/ }))
    await screen.findByRole('region', { name: '장소 상세' })
    expect(scroller).toHaveAttribute('data-detail-open')
    expect(scroller.scrollTop).toBe(bottom)

    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { name: '테스트 장소 07' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(scroller).not.toHaveAttribute('data-detail-open')
    expect(scroller.scrollTop).toBe(bottom)
    expect(within(list).getByRole('button', { name: /테스트 장소 07/ })).toHaveFocus()

    await user.click(within(list).getByRole('button', { name: /테스트 장소 09/ }))
    await screen.findByRole('region', { name: '장소 상세' })
    act(() => useMapStore.getState().setCenter(SEOCHON))
    await waitFor(() => expect(cardNames()[0]).toContain('테스트 장소 09'))
    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(scroller.scrollTop).toBe(bottom)
    expect(within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name: /테스트 장소 09/ })).toHaveFocus()
  })

  it('이미 보이는 카드를 고르면 목록을 움직이지 않는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()
    const scroller = screen.getByTestId('list-scroll')

    scroller.scrollTop = 2 * CARD_HEIGHT
    await user.click(within(list).getByRole('button', { name: /테스트 장소 07/ }))
    expect(scroller.scrollTop).toBe(2 * CARD_HEIGHT)
  })
})

describe('App 모바일(720px 이하)', () => {
  beforeEach(() => setMobileViewport())

  const sidebar = () => screen.getByRole('complementary')
  // 모바일에서 스크롤되는 상자는 시트 본문이다(PR-A data-sheet-body, 설계 v3 3.2)
  const sheetBody = () => screen.getByTestId('panel-scroll')
  // 시트 머리의 필터 줄. 상세가 열린 동안에는 머리가 상세 머리 줄로 바뀌어 그리지 않는다(C1-0 v3 R-7)
  const filtersShown = () => screen.queryByRole('group', { name: '동반 조건' }) !== null
  const card = (name: RegExp) => within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name })

  it('상세가 열린 동안 시트 머리에서 필터 줄을 빼고, 결과 알림 영역은 머리 밖에 남긴다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    expect(filtersShown()).toBe(true)

    await user.click(card(/테스트 장소 04/))
    expect(filtersShown()).toBe(false)
    expect(screen.queryByRole('group', { name: '반려동물 종류' })).not.toBeInTheDocument()
    expect(screen.getByTestId('filter-announcement')).not.toHaveAttribute('hidden')
    expect(sidebar().querySelector('.sheet__head')).not.toContainElement(screen.getByTestId('filter-announcement'))

    // 핀으로 다른 장소를 열어도 그대로다.
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { name: '테스트 장소 07' })).toBeInTheDocument()
    expect(filtersShown()).toBe(false)

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(filtersShown()).toBe(true)
  })

  it('상세를 열면 시트 본문을 맨 위로 올리고, 다른 장소로 바뀌어도 맨 위를 지킨다. 닫으면 위치를 되돌리고 그 카드에 포커스한다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    sheetBody().scrollTop = 480
    await user.click(card(/테스트 장소 04/))
    expect(sheetBody().scrollTop).toBe(0)

    sheetBody().scrollTop = 200
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(sheetBody().scrollTop).toBe(0)

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(sheetBody().scrollTop).toBe(480)
    expect(card(/테스트 장소 07/)).toHaveFocus()
  })

  it('상세를 보는 중 재조회로 그 카드가 사라졌으면 닫을 때 목록 영역에 포커스한다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(card(/테스트 장소 04/))

    act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 3000, radiusClamped: false }))
    await waitFor(() => expect(cardNames()[0]).toContain('테스트 장소 13'))

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(screen.getByTestId('list-scroll')).toHaveFocus()
  })

  it('필터 초기화 뒤에는 위치를 되돌리지 않고 맨 위로 올려 "카페"에 포커스한다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(screen.getByRole('button', { name: '공원' }))
    sheetBody().scrollTop = 300
    await user.click(screen.getByRole('button', { name: '켜진 필터 1개, 필터 초기화' }))
    expect(sheetBody().scrollTop).toBe(0)
    expect(screen.getByRole('button', { name: '카페' })).toHaveFocus()
  })

  it('상세가 열린 채 0곳 안내 안의 초기화로 닫히면 저장 위치로 되돌리지 않고 맨 위로 올려 "카페"에 포커스한다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(screen.getByRole('button', { name: '숙소' }))
    sheetBody().scrollTop = 250
    await user.click(card(/테스트 장소 06/))
    await screen.findByRole('region', { name: '장소 상세' })
    expect(sheetBody().scrollTop).toBe(0)

    // 상세를 연 채 숙소가 없는 곳으로 지도가 옮겨져 0곳이 된다.
    act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 3000, radiusClamped: false }))
    const resetInList = await screen.findByRole('button', { name: '필터 초기화' })
    expect(screen.getByRole('region', { name: '장소 상세' })).toBeInTheDocument()

    await user.click(resetInList)
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(sheetBody().scrollTop).toBe(0)
    expect(filtersShown()).toBe(true)
    expect(screen.getByRole('button', { name: '카페' })).toHaveFocus()
  })

  it('목록 끝 근처 카드를 열어 머리가 접히며 최대 스크롤이 줄어도, 닫으면 열기 전 위치로 돌아간다(Codex ④)', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    // 실제 브라우저처럼 최대 스크롤 위치로 깎는다. 머리가 접히면 내용이 줄어 최대값이 400 → 120이 된다.
    let value = 0
    Object.defineProperty(sheetBody(), 'scrollTop', {
      configurable: true,
      get: () => Math.min(value, filtersShown() ? 400 : 120),
      set: (v: number) => {
        value = Math.max(0, Math.min(v, filtersShown() ? 400 : 120))
      },
    })
    sheetBody().scrollTop = 400

    await user.click(card(/테스트 장소 09/))
    await screen.findByRole('region', { name: '장소 상세' })
    expect(sheetBody().scrollTop).toBe(0)

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(sheetBody().scrollTop).toBe(400)
    expect(card(/테스트 장소 09/)).toHaveFocus()
  })
})

// C2: 데스크톱 상세는 목록 칸을 대신한다(명세 3.2). 창 높이와 상관없이 같은 규칙이다(옛 1.3-1 규칙 2·3 삭제).
// jsdom은 App.css를 적용하지 않으므로 숨김은 속성(hidden, data-detail-open)으로 본다. 상세 중 바꾸기는 마커로 한다(숨은 목록 카드를 누르지 않음).
describe('App 데스크톱 상세 칸(명세 3.2)', () => {
  const sidebar = () => screen.getByRole('complementary')
  const tools = () => sidebar().querySelector<HTMLElement>('.sidebar__tools')!
  const header = () => sidebar().querySelector('.sidebar__header')
  const body = () => screen.getByTestId('panel-scroll')
  const listBox = () => screen.getByTestId('list-scroll')
  const list = () => screen.getByRole('list', { name: '장소 목록' })
  const card = (name: RegExp) => within(list()).getByRole('button', { name })
  const detail = () => screen.queryByRole('region', { name: '장소 상세' })

  async function openCard(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
    await user.click(card(name))
    await screen.findByRole('region', { name: '장소 상세' })
  }

  it('상세가 열리면 브랜드 줄과 상세 머리 줄만 남고 검색·필터·결과 줄을 숨긴다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    expect(screen.queryByRole('button', { name: '목록으로' })).not.toBeInTheDocument()

    await openCard(user, /테스트 장소 04/)
    expect(tools()).toHaveAttribute('hidden')
    expect(header()).toHaveClass('sidebar__header--collapsed')
    expect(within(header() as HTMLElement).getByRole('heading', { name: '멍냥지도' })).toBeInTheDocument()
    expect(within(header() as HTMLElement).getByRole('button', { name: '목록으로' })).toBeInTheDocument()
    expect(within(header() as HTMLElement).getByRole('button', { name: '상세 닫기' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: '동반 조건' })).not.toBeInTheDocument()
    expect(listBox()).toHaveAttribute('data-detail-open')
    expect(screen.getByTestId('filter-announcement')).not.toHaveAttribute('hidden')

    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(detail()).not.toBeInTheDocument()
    expect(tools()).not.toHaveAttribute('hidden')
    expect(header()).not.toHaveClass('sidebar__header--collapsed')
    expect(listBox()).not.toHaveAttribute('data-detail-open')
    expect(screen.queryByRole('button', { name: '목록으로' })).not.toBeInTheDocument()
  })

  it('머리 줄 두 버튼은 기호 글자 없이 그림(svg aria-hidden)을 쓰고, [상세 닫기]는 머리 줄 하나뿐이다(상세 상자 안 [✕] 없음)', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await openCard(user, /테스트 장소 04/)

    for (const button of [screen.getByRole('button', { name: '목록으로' }), screen.getByRole('button', { name: '상세 닫기' })]) {
      expect(button.textContent).not.toMatch(/[✕←]/)
      expect(button.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument()
    }
    expect(screen.getAllByRole('button', { name: '상세 닫기' })).toHaveLength(1)
    expect(document.querySelector('.place-detail__close')).not.toBeInTheDocument()
  })

  it('A→B→A로 다시 열면(캐시된 A) 상세가 본문 맨 위에서 시작한다(Codex ③)', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    await openCard(user, /테스트 장소 07/)
    await screen.findByRole('heading', { name: '테스트 장소 07' })
    await user.click(screen.getByRole('button', { name: '다른 지도 마커 선택' }))
    await screen.findByRole('heading', { name: '테스트 장소 09' })
    body().scrollTop = 300

    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(screen.getByRole('heading', { name: '테스트 장소 07' })).toBeInTheDocument()
    expect(body().scrollTop).toBe(0)
  })

  // JS는 창 높이 조건을 더 읽지 않는다. 옛 짧은 창 조건이 맞아도 같은 규칙인지 본다(800은 BACKLOG 12-17 포커스 미복귀 행)
  it.each([
    ['800', () => false],
    ['700', (query: string) => query === '(width > 720px) and (max-height: 700px)'],
    ['600', (query: string) => query.startsWith('(width > 720px) and (max-height:')],
  ])('높이 %s: 열면 목록을 숨기기만 하고 위치는 두며, 다른 장소로 바꾸면 본문 0, 닫으면 목록 위치와 연 카드 포커스를 되돌린다', async (_height, matches) => {
    setViewportMatches(matches)
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    listBox().scrollTop = 250

    await openCard(user, /테스트 장소 04/)
    expect(listBox()).toHaveAttribute('data-detail-open')
    expect(listBox().scrollTop).toBe(250)
    expect(body().scrollTop).toBe(0)

    body().scrollTop = 90
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { name: '테스트 장소 07' })).toBeInTheDocument()
    expect(body().scrollTop).toBe(0)

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(detail()).not.toBeInTheDocument()
    expect(listBox()).not.toHaveAttribute('data-detail-open')
    expect(tools()).not.toHaveAttribute('hidden')
    expect(listBox().scrollTop).toBe(250)
    expect(card(/테스트 장소 07/)).toHaveFocus()
  })

  it('Esc로 닫으면 목록 위치와 연 카드 포커스를 되돌린다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    listBox().scrollTop = 120
    await openCard(user, /테스트 장소 04/)

    await user.keyboard('{Escape}')
    expect(detail()).not.toBeInTheDocument()
    expect(listBox().scrollTop).toBe(120)
    expect(card(/테스트 장소 04/)).toHaveFocus()
  })

  it('jsdom 회귀 가드(실제 화면 경로 없음): 0곳 안 초기화로 닫힘 = 목록 위치 0·"카페" 포커스', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(screen.getByRole('button', { name: '숙소' }))
    listBox().scrollTop = 250
    await openCard(user, /테스트 장소 06/)
    act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 3000, radiusClamped: false }))
    // 화면에서는 숨은 목록 안이라 누를 수 없다. 다음 PR(scrollOnReset)의 전제를 지키려고 jsdom에서만 누른다
    await user.click(await screen.findByRole('button', { name: '필터 초기화' }))
    expect(detail()).not.toBeInTheDocument()
    expect(tools()).not.toHaveAttribute('hidden')
    expect(listBox().scrollTop).toBe(0)
    expect(screen.getByRole('button', { name: '카페' })).toHaveFocus()
  })

  it('모바일 폭에서 열고 데스크톱 폭으로 바꾼 뒤 닫으면 목록 위치는 맨 위로 두고 연 카드에 포커스한다', async () => {
    setMobileViewport()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    body().scrollTop = 300
    await openCard(user, /테스트 장소 04/)

    act(() => setViewportMatches(() => false))
    listBox().scrollTop = 200
    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(detail()).not.toBeInTheDocument()
    expect(listBox().scrollTop).toBe(0)
    expect(card(/테스트 장소 04/)).toHaveFocus()
  })

  // X-1: 닫을 때 포커스가 되돌린 목록 위치를 다시 밀지 않는다. 포커스 카드가 링(카드 밖 4px)까지 다 보이지 않으면
  // 링 자리를 품은 li만 보이는 만큼 민다(G-XF 2.2). jsdom은 배치가 없어 목록 상자(높이 300)와 li(128 = 카드 120 + 위아래 4)
  // 위치를 scrollTop에 맞춰 흉내 내고, scrollIntoView는 스파이로 둔다
  it('닫을 때 카드가 포커스 링까지 되돌린 목록 영역 안이면 위치를 그대로 두고, 링이라도 잘리면 그 카드의 li만 scrollIntoView(nearest)한다(X-1)', async () => {
    const ITEM = 128
    const RING = 4
    const BOX = 300
    const top = (item: Element) => [...document.querySelectorAll('.place-list > li')].indexOf(item) * ITEM - listBox().scrollTop
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.matches('[data-testid="list-scroll"]')) return new DOMRect(0, 0, 380, BOX)
      if (this.matches('.place-list > li')) return new DOMRect(0, top(this), 380, ITEM)
      if (this.matches('.place-card')) return new DOMRect(RING, top(this.closest('li')!) + RING, 380 - 2 * RING, ITEM - 2 * RING)
      return new DOMRect()
    })
    onTestFinished(() => rect.mockRestore())
    const scrollIntoView = spyScrollIntoView()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    const bottom = 9 * ITEM - BOX
    const item = (name: RegExp) => card(name).closest('li')!

    // 안: 카드로 열고 같은 상세를 닫는다(링까지 상자 안)
    listBox().scrollTop = bottom
    await openCard(user, /테스트 장소 09/)
    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(listBox().scrollTop).toBe(bottom)
    expect(card(/테스트 장소 09/)).toHaveFocus()
    expect(scrollIntoView).not.toHaveBeenCalled()

    // 링만 잘림: 카드는 상자 안이지만 아래 링 자리 2px이 상자 밖이다
    listBox().scrollTop = bottom - 2
    await openCard(user, /테스트 장소 09/)
    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(card(/테스트 장소 09/).getBoundingClientRect().bottom).toBeLessThanOrEqual(BOX)
    expect(item(/테스트 장소 09/).getBoundingClientRect().bottom).toBeGreaterThan(BOX)
    expect(listBox().scrollTop).toBe(bottom - 2)
    expect(card(/테스트 장소 09/)).toHaveFocus()
    expect(scrollIntoView).toHaveBeenCalledTimes(1)
    expect(scrollIntoView.mock.contexts[0]).toBe(item(/테스트 장소 09/))
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' })

    // 밖: 상세 중 마커로 목록 위쪽 장소(07)를 고른 뒤 닫는다
    listBox().scrollTop = bottom
    await openCard(user, /테스트 장소 09/)
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { name: '테스트 장소 07' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(item(/테스트 장소 07/).getBoundingClientRect().top).toBeLessThan(0)
    expect(listBox().scrollTop).toBe(bottom)
    expect(card(/테스트 장소 07/)).toHaveFocus()
    expect(scrollIntoView).toHaveBeenCalledTimes(2)
    expect(scrollIntoView.mock.contexts[1]).toBe(item(/테스트 장소 07/))
    expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' })
  })

  it('데스크톱 지도는 가운데 기준·틀 밖일 때만 옮기는 쓰임이고 초점 영역·잠금이 없다(D-2). 모바일은 시트 쓰임 그대로다', async () => {
    renderWithQuery(<App />)
    await findList()
    const map = screen.getByTestId('map')
    expect(map).toHaveAttribute('data-viewport', 'center,outside')
    expect(map).toHaveAttribute('data-focus-area', '')
    expect(map).toHaveAttribute('data-locked', 'no')

    act(() => setMobileViewport())
    expect(map).not.toHaveAttribute('data-viewport', 'center,outside')
    expect(map.getAttribute('data-focus-area')).not.toBe('')
  })

  it('목록 숨김 규칙과 미지원 대체 규칙은 모바일 조건 밖에 한 번씩 있다(덧붙임 2.1, 두 폭 같은 규칙)', () => {
    const css = readFileSync(`${process.cwd()}/src/App.css`, 'utf8')
    const lines = css.split('\n')
    expect(lines.filter((line) => line === '.sidebar__list[data-detail-open] {')).toHaveLength(1)
    expect(lines.filter((line) => line === '@supports not (content-visibility: hidden) {')).toHaveLength(1)
    expect(css).toContain('@supports not (content-visibility: hidden) {\n  .sidebar__list[data-detail-open] {\n    display: none;\n  }\n}')
    expect(css.match(/\.sidebar__list\[data-detail-open\] \{/g)).toHaveLength(2)
  })

  // X-2(G-XF 1.2): jsdom은 배치를 계산하지 않으므로 규칙 글로 본다
  it('목록 최소 높이 160px은 데스크톱 블록의 .sidebar__list에만 있고, 상세 중에는 숨김 규칙(선택자가 더 구체적)이 0으로 덮는다(X-2)', () => {
    const css = readFileSync(`${process.cwd()}/src/App.css`, 'utf8')
    const rule = (from: number, selector: string) => {
      const start = css.indexOf(`${selector} {`, from)
      return css.slice(start, css.indexOf('}', start))
    }
    const desktop = css.indexOf('@media (width > 720px) {')
    expect(css.indexOf('@media (width > 720px) {', desktop + 1)).toBe(-1)
    expect(rule(desktop, '  .sidebar__list')).toContain('min-height: 160px;')
    expect(css.match(/min-height: 160px;/g)).toHaveLength(1)
    expect(rule(0, '\n.sidebar__list[data-detail-open]')).toContain('min-height: 0;')
  })
})

// C2-1: 데스크톱도 상세를 열 때 포커스를 한 번 옮긴다(명세 3.1·3.2). 이름 제목, 이름이 아직 없으면 상세 머리 줄 [상세 닫기].
// C2-4: 같은 장소를 다시 골라 선택이 그대로면 "열 때 포커스" 표시가 남지 않는다(그 커밋에서만 산다).
describe('App 상세 열 때 포커스(C2-1·C2-4)', () => {
  const headClose = () => screen.getByRole('button', { name: '상세 닫기' })
  const card = (name: RegExp) => within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name })

  it('데스크톱 카드: 처음 열면(이름을 불러오는 중) 머리 줄 [상세 닫기]에 포커스하고 이름이 와도 옮기지 않는다. 불러온 장소를 다시 열면 이름 제목이다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    await user.click(card(/테스트 장소 04/))
    expect(headClose()).toHaveFocus()
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 장소 04' })).not.toHaveFocus()
    expect(headClose()).toHaveFocus()

    await user.click(screen.getByRole('button', { name: '목록으로' }))
    await user.click(card(/테스트 장소 04/))
    expect(screen.getByRole('heading', { level: 2, name: '테스트 장소 04' })).toHaveFocus()
  })

  it('데스크톱 마커: 연 장소마다 한 번 옮긴다. 처음 여는 장소는 머리 줄 [상세 닫기], 불러온 장소로 바꾸면 이름 제목이다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(headClose()).toHaveFocus()
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 장소 07' })).not.toHaveFocus()

    await user.click(screen.getByRole('button', { name: '다른 지도 마커 선택' }))
    expect(headClose()).toHaveFocus()
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 장소 09' })).not.toHaveFocus()

    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(screen.getByRole('heading', { level: 2, name: '테스트 장소 07' })).toHaveFocus()
  })

  // A층(결재 W-0A 1.1 조건 2): 같은 장소 핀 다시 누름 → [← 목록으로] → 표시를 켜지 않는 열기(로그인 복귀 신고 복원)
  it.each([
    ['데스크톱', () => {}],
    ['모바일', () => setMobileViewport()],
  ])('%s: 같은 장소 핀을 다시 누른 뒤 닫으면, 다음 신고 복원 열기에서 포커스를 머리로 옮기지 않는다', async (_width, setWidth) => {
    setWidth()
    // 로그인하면 되살릴 신고 초안(테스트 장소 07). 비로그인인 동안은 판단하지 않는다
    saveLoginDraft('report', MOCK_MEMBER.id, toReportPayload({ targetType: 'PLACE', targetId: 7, placeId: 7, reason: 'PETS_NOT_ALLOWED', memo: '' }), Date.now())
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await waitFor(() => expect(useSession.getState().status).toBe('signedOut'))

    await user.click(card(/테스트 장소 07/))
    await screen.findByRole('heading', { level: 2, name: '테스트 장소 07' })
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()

    const focused: Element[] = []
    const record = (e: FocusEvent) => focused.push(e.target as Element)
    document.addEventListener('focusin', record)
    try {
      const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
      if (res.status !== 200) throw new Error('목업 로그인 실패')
      const { accessToken } = res.data
      act(() => useSession.getState().signIn(accessToken))
      await screen.findByRole('region', { name: '장소 상세' })
      await act(async () => {})
      // 상세는 열렸지만 열 때 포커스(이름 제목·[상세 닫기])는 주지 않았다. 띠(R-09·R-10)가 포커스를 가져가는 것은 상관없다
      expect(focused.filter((el) => el.matches('h2, [aria-label="상세 닫기"]'))).toEqual([])
    } finally {
      document.removeEventListener('focusin', record)
    }
  })
})

// C2 데스크톱 결과 줄(G-1 4, 명세 2.2·2.3): 모바일 결과 줄과 같은 글자·상태. 옛 검색 위 {위치} 줄을 대신하고 상세 동안 숨는다
describe('App 데스크톱 결과 줄(G-1 4)', () => {
  const tools = () => screen.getByRole('complementary').querySelector<HTMLElement>('.sidebar__tools')!
  const result = () => document.querySelector<HTMLElement>('.sidebar__result')!

  it('곳 수를 알면 "{위치} · {N}곳"이고 tabindex -1이다', async () => {
    renderWithQuery(<App />)
    await findList()
    await waitFor(() => expect(result().textContent).toBe('현재 위치를 쓸 수 없어 서울시청 주변을 보여줘요 · 9곳'))
    expect(result()).toHaveAttribute('tabindex', '-1')
    expect(result()).not.toHaveAttribute('role')
  })

  it('위치를 확인하는 동안은 줄 전체가 "현재 위치를 확인하는 중…"이다', async () => {
    const geo = stubGeolocation()
    try {
      renderWithQuery(<App />)
      await findList()
      expect(result().textContent).toBe('현재 위치를 확인하는 중…')
    } finally {
      geo.restore()
    }
  })

  it('조회가 실패해 곳 수가 없으면 {위치}만 보인다', async () => {
    server.use(http.get('*/api/places', () => HttpResponse.json({ status: 500 }, { status: 500 })))
    renderWithQuery(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('장소를 불러오지 못했어요.')
    expect(result().textContent).toBe('현재 위치를 쓸 수 없어 서울시청 주변을 보여줘요')
  })

  it('순서는 검색 → 필터 → 머리 [장소 제보] → 결과 줄 → R-01이고, 검색 위 {위치} 줄은 없다', async () => {
    renderWithQuery(<App />)
    await findList()
    act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 50_000, radiusClamped: true }))
    const children = [...tools().children]
    const at = (selector: string) => children.findIndex((child) => child.matches(selector))
    expect(at('.location-search')).toBe(0)
    expect(at('.location-search')).toBeLessThan(at('.filter-bar'))
    expect(at('.filter-bar')).toBeLessThan(at('.submission-entry'))
    expect(at('.submission-entry')).toBeLessThan(at('.sidebar__result'))
    expect(at('.sidebar__result')).toBeLessThan(at('.sidebar__hint[role="status"]'))
    expect(children.filter((child) => child.matches('.sidebar__hint:not([role])'))).toEqual([])
  })

  it('상세가 열린 동안 결과 줄은 검색·필터와 함께 숨고, 닫으면 다시 보인다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name: /테스트 장소 04/ }))
    expect(result().closest('[hidden]')).toBe(tools())

    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(result().closest('[hidden]')).toBeNull()
  })
})

// W-2 경계값(C2): 창 높이 800·700·600, 폭 721·720, 이름 없는 상세의 포커스, 같은 장소 다시 고르기
describe('App 데스크톱 상세 경계값(C2 W-2)', () => {
  const listBox = () => screen.getByTestId('list-scroll')
  const body = () => screen.getByTestId('panel-scroll')
  const header = () => document.querySelector<HTMLElement>('.sidebar__header')!
  const headClose = () => screen.getByRole('button', { name: '상세 닫기' })
  const card = (name: RegExp) => within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name })
  const marker = () => screen.getByRole('button', { name: '지도 마커 선택' })

  /** 창 크기를 흉내 낸다. 조건 문자열의 폭·높이를 모두 셈하고, 크기 조건이 아닌 것은 맞지 않는다 */
  const windowSize = (width: number, height: number) => (query: string) => {
    const conditions = [...query.matchAll(/\((max-width|max-height): (\d+)px\)|\(width > (\d+)px\)/g)]
    return (
      conditions.length > 0 &&
      conditions.every(([, kind, max, over]) => (over ? width > Number(over) : (kind === 'max-width' ? width : height) <= Number(max)))
    )
  }

  it.each([800, 700, 600])('높이 %i: 상세가 열린 동안 머리를 접고 검색·필터를 숨긴다', async (height) => {
    setViewportMatches(windowSize(1280, height))
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    await user.click(card(/테스트 장소 04/))
    expect(header()).toHaveClass('sidebar__header--collapsed')
    expect(header().querySelector('.sidebar__tools')).toHaveAttribute('hidden')
    expect(within(header()).getByRole('button', { name: '목록으로' })).toBeInTheDocument()
    expect(within(header()).getByRole('button', { name: '상세 닫기' })).toHaveFocus()
  })

  it('상세가 열린 채 높이를 800→700→600→800으로 바꿔도 접힘·본문 위치·포커스가 그대로이고, 닫으면 목록 위치를 되돌린다', async () => {
    setViewportMatches(windowSize(1280, 800))
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    listBox().scrollTop = 250
    await user.click(card(/테스트 장소 04/))
    await screen.findByRole('heading', { level: 2, name: '테스트 장소 04' })
    body().scrollTop = 30

    for (const height of [700, 600, 800]) {
      act(() => setViewportMatches(windowSize(1280, height)))
      expect(header()).toHaveClass('sidebar__header--collapsed')
      expect(listBox()).toHaveAttribute('data-detail-open')
      expect(body().scrollTop).toBe(30)
      expect(headClose()).toHaveFocus()
    }

    await user.click(headClose())
    expect(listBox().scrollTop).toBe(250)
    expect(card(/테스트 장소 04/)).toHaveFocus()
  })

  it.each([
    [721, '.sidebar__header', '.sidebar__result', '.sheet-head__result'],
    [720, '.sheet__head', '.sheet-head__result', '.sidebar__result'],
  ])('폭 %i: 결과 줄과 상세 머리 줄 [상세 닫기]가 그 폭의 자리(%s) 하나뿐이고 열면 거기에 포커스한다', async (width, head, result, other) => {
    setViewportMatches(windowSize(width, 800))
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    expect(document.querySelector(result)).toBeInTheDocument()
    expect(document.querySelector(other)).not.toBeInTheDocument()

    await user.click(card(/테스트 장소 04/))
    expect(screen.getAllByRole('button', { name: '상세 닫기' })).toHaveLength(1)
    expect(headClose().closest(head)).not.toBeNull()
    expect(headClose()).toHaveFocus()
    expect(listBox()).toHaveAttribute('data-detail-open')
  })

  it('폭 721에서 열고 720으로 줄인 뒤 닫으면 데스크톱 목록 위치를 쓰지 않고 본문을 맨 위에 두며 연 카드에 포커스한다', async () => {
    setViewportMatches(windowSize(721, 800))
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    listBox().scrollTop = 250
    await user.click(card(/테스트 장소 04/))

    act(() => setViewportMatches(windowSize(720, 800)))
    body().scrollTop = 40
    await user.click(headClose())
    expect(body().scrollTop).toBe(0)
    expect(listBox()).not.toHaveAttribute('data-detail-open')
    expect(card(/테스트 장소 04/)).toHaveFocus()
  })

  it('App.css의 폭 조건은 720 이하와 720 초과 둘뿐이고(721에 빈틈 없음), 창 높이를 보는 조건은 없다', () => {
    const css = readFileSync(`${process.cwd()}/src/App.css`, 'utf8')
    const queries = css.split('\n').filter((line) => line.startsWith('@media'))
    expect(new Set(queries.filter((line) => line.includes('width')))).toEqual(
      new Set(['@media (max-width: 720px) {', '@media (width > 720px) {']),
    )
    expect(queries.filter((line) => line.includes('height'))).toEqual([])
  })

  it.each([
    [404, '장소를 찾을 수 없어요.'],
    [500, '상세 정보를 불러오지 못했어요.'],
  ])('이름이 끝내 없는 상세(%i): 머리 줄 [상세 닫기]에 포커스한 채 두고, 닫으면 연 카드로 돌아간다', async (status, message) => {
    server.use(http.get('*/api/places/:id', () => HttpResponse.json({ status }, { status })))
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    await user.click(card(/테스트 장소 04/))
    expect(headClose()).toHaveFocus()
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument()
    expect(headClose()).toHaveFocus()

    await user.click(headClose())
    expect(card(/테스트 장소 04/)).toHaveFocus()
  })

  it('열린 장소를 마커로 다시 골라도(불러오는 중·불러온 뒤) 포커스를 상세로 옮기지 않고, 닫으면 처음 저장한 목록 위치로 돌아간다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    listBox().scrollTop = 250
    await user.click(card(/테스트 장소 07/))

    await user.click(marker())
    expect(marker()).toHaveFocus()
    await screen.findByRole('heading', { level: 2, name: '테스트 장소 07' })
    expect(marker()).toHaveFocus()

    // 숨은 목록의 위치가 달라져 있어도, 다시 고르기는 열기 전 위치를 덮어쓰지 않는다
    listBox().scrollTop = 10
    await user.click(marker())
    expect(marker()).toHaveFocus()

    await user.click(headClose())
    expect(listBox().scrollTop).toBe(250)
    expect(card(/테스트 장소 07/)).toHaveFocus()
  })
})

describe('App 지도 반경', () => {
  function recordPlacesRadius() {
    const radii: string[] = []
    server.use(
      http.get('*/api/places', ({ request }) => {
        radii.push(new URL(request.url).searchParams.get('radius') ?? '')
        // 아무것도 반환하지 않으면 기본 핸들러가 응답한다.
      }),
    )
    return radii
  }

  it('지도에서 정한 반경으로 장소를 요청한다', async () => {
    const radii = recordPlacesRadius()
    renderWithQuery(<App />)
    await findList()
    expect(radii).toEqual(['3000'])

    act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 41_000, radiusClamped: false }))
    await waitFor(() => expect(radii).toEqual(['3000', '41000']))
  })

  it('반경이 상한에 걸리면 안내 문구(R-01)와 조회 범위 원을 보여주고, 풀리면 함께 사라진다', async () => {
    renderWithQuery(<App />)
    await findList()
    const notice =
      '지도 중심에서 50km 안의 장소만 보여요. 원 밖은 지도를 옮기면 보이고, 확대하면 화면 전체가 범위 안에 들어와요.'
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
    expect(screen.queryByTestId('range-circle')).not.toBeInTheDocument()

    act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 50_000, radiusClamped: true }))
    expect(screen.getByText(notice)).toHaveAttribute('role', 'status')
    expect(JSON.parse(screen.getByTestId('range-circle').textContent!)).toEqual({ center: SEOCHON, radius: MAX_RADIUS_M })

    act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 20_000, radiusClamped: false }))
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
    expect(screen.queryByTestId('range-circle')).not.toBeInTheDocument()
  })
})

describe('App 탐색 필터', () => {
  const categoryGroup = () => screen.getByRole('group', { name: '업종, 하나만 고를 수 있어요' })
  const conditionGroup = () => screen.getByRole('group', { name: '동반 조건' })
  const chip = (name: string) => within(categoryGroup()).getByRole('button', { name })
  const condition = (name: string) => within(conditionGroup()).getByRole('button', { name })
  const cards = () => within(screen.getByRole('list', { name: '장소 목록' })).getAllByRole('button')
  const facts = () => cards().map((card) => visibleText(card.querySelector('.place-card__facts')))
  const markers = () => Number(screen.getByTestId('map').textContent?.match(/markers:(\d+)/)?.[1])

  function recordPlacesRequests() {
    const urls: URL[] = []
    server.use(
      http.get('*/api/places', ({ request }) => {
        urls.push(new URL(request.url))
      }),
    )
    return urls
  }

  it('시나리오 "서울 대형견 카페": 카페 + 대형견 가능이면 카페 중 대형 가능·조건 있음만 남고 핀 수가 카드 수와 같다(AC-2-3)', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 3000, radiusClamped: false }))
    await waitFor(() => expect(cardNames()[0]).toContain('테스트 장소 13'))
    expect(cards()).toHaveLength(5)

    const urls = recordPlacesRequests()
    await user.click(chip('카페'))
    await user.click(condition('대형견 가능'))

    expect(cardNames().map((name) => name?.match(/테스트 장소 \d+/)?.[0])).toEqual(['테스트 장소 13', '테스트 장소 14'])
    expect(facts()).toEqual(['크기 대형 가능 · 추가 요금 없음', '크기 조건 있음 · 추가 요금 없음'])
    expect(markers()).toBe(cards().length)
    expect(chip('카페')).toHaveAttribute('aria-pressed', 'true')
    expect(condition('대형견 가능')).toHaveAttribute('aria-pressed', 'true')
    // 업종·조건 필터는 받은 목록을 거르므로 다시 조회하지 않는다.
    expect(urls).toHaveLength(0)

    // 조건 있음 카드를 열면 상세 첫 화면 요약에 조건 원문이 있다(AC-2-2).
    await user.click(within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name: /테스트 장소 14/ }))
    const summary = await screen.findByRole('region', { name: '동반 조건 요약' })
    expect(within(summary).getByText('테스트 대형견은 외부 공간만 이용할 수 있어요.')).toBeInTheDocument()
  })

  it('시나리오 "제주 동반 숙소": 숙소만 남고 카드에서 크기·요금을 읽으며, 추가 요금 없음을 더 켜면 없음만 남는다(AC-3-3·5-1)', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    act(() => useMapStore.getState().setView({ center: AEWOL, radius: 50_000, radiusClamped: true }))
    await waitFor(() => expect(cardNames()[0]).toContain('테스트 장소 21'))

    await user.click(chip('숙소'))
    expect(cards()).toHaveLength(4)
    expect(markers()).toBe(4)
    const aewol = within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name: /테스트 장소 21/ })
    expect(visibleText(aewol.querySelector('.place-card__facts'))).toBe('크기 소형까지 · 추가 요금 있음')
    expect(facts()).toContain('크기 확인 안 됨 · 요금 확인 안 됨')

    await user.click(condition('추가 요금 없음'))
    expect(cardNames().map((name) => name?.match(/테스트 장소 \d+/)?.[0])).toEqual(['테스트 장소 22'])
    expect(facts()).toEqual(['크기 중형까지 · 추가 요금 없음'])
    expect(markers()).toBe(1)
  })

  it('전용만 보기를 켜면 전용 장소만 남는다(AC-6-1)', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(condition('전용만 보기'))
    expect(cardNames().map((name) => name?.match(/테스트 장소 \d+/)?.[0])).toEqual(['테스트 장소 04'])
    expect(markers()).toBe(1)
  })

  it('필터를 켠 뒤 지명으로 이동해도 필터가 유지되고 같은 규칙으로 거른다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(chip('카페'))
    expect(cards()).toHaveLength(2)

    await user.type(screen.getByRole('combobox'), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))
    await waitFor(() => expect(useMapStore.getState().center).toEqual({ lat: 37.5636, lng: 126.9826 }))
    await findList()

    expect(chip('카페')).toHaveAttribute('aria-pressed', 'true')
    expect(cards().length).toBeGreaterThan(0)
    expect(cards().every((card) => card.textContent?.includes('카페'))).toBe(true)
    expect(markers()).toBe(cards().length)
  })

  it('켠 필터가 0곳이면 빈 상태 안내와 초기화를 보이고, 초기화하면 다섯 필터가 모두 꺼지고 지도 위치는 그대로다(AC-0-1)', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(screen.getByRole('button', { name: '강아지' }))
    await findList()
    await user.click(chip('카페'))
    await user.click(condition('추가 요금 없음'))
    await user.click(condition('전용만 보기'))
    await user.click(condition('대형견 가능'))

    expect(screen.getByText('조건에 맞는 장소가 없어요.', { selector: '.empty-result *' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(markers()).toBe(0)

    const before = useMapStore.getState().center
    // 필터 줄 끝(F-10 이름) + 목록 안내 두 곳
    expect(screen.getByRole('button', { name: '켜진 필터 5개, 필터 초기화' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '필터 초기화' }))

    for (const button of [...within(categoryGroup()).getAllByRole('button'), ...within(conditionGroup()).getAllByRole('button')]) {
      expect(button).toHaveAttribute('aria-pressed', 'false')
    }
    expect(screen.getByRole('button', { name: '전체' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: /필터 초기화$/ })).not.toBeInTheDocument()
    expect(useMapStore.getState().center).toEqual(before)
    await waitFor(() => expect(cards()).toHaveLength(9))
  })

  it('반경 상한에 걸린 채 0곳이면 상한 거리를 함께 알린다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    act(() => useMapStore.getState().setView({ center: AEWOL, radius: 50_000, radiusClamped: true }))
    await waitFor(() => expect(cardNames()[0]).toContain('테스트 장소 21'))

    await user.click(chip('공원'))
    expect(screen.getByText(/^지도 중심 50km 안에는 켠 필터를 모두 만족하는 곳이 없어요/)).toBeInTheDocument()
  })

  it('조회가 실패하면 필터를 유지하고 핀을 지우며, 다시 시도에 성공하면 같은 필터로 거른다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(chip('카페'))
    expect(cards()).toHaveLength(2)

    server.use(http.get('*/api/places', () => HttpResponse.json({ status: 500 }, { status: 500 }), { once: true }))
    act(() => useMapStore.getState().setCenter(SEOCHON))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('켠 필터는 그대로 있어요.')
    expect(markers()).toBe(0)
    expect(chip('카페')).toHaveAttribute('aria-pressed', 'true')

    await user.click(within(alert).getByRole('button', { name: '다시 시도' }))
    // 버튼은 조회 중 문단으로 바뀌며 사라지므로 포커스는 목록 영역으로 간다(B-8).
    expect(screen.getByTestId('list-scroll')).toHaveFocus()
    expect(screen.getByTestId('list-scroll')).toHaveAttribute('tabindex', '-1')
    await waitFor(() => expect(cards().length).toBeGreaterThan(0))
    expect(cards().every((card) => card.textContent?.includes('카페'))).toBe(true)
    expect(markers()).toBe(cards().length)
  })

  it('같은 조건으로 다시 조회하다 실패해도 이전 핀을 지금 결과처럼 그리지 않는다', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>,
    )
    await findList()
    expect(markers()).toBe(9)

    server.use(http.get('*/api/places', () => HttpResponse.json({ status: 500 }, { status: 500 })))
    await act(() => client.refetchQueries({ queryKey: ['/api/places'] }))

    expect(await screen.findByRole('alert')).toHaveTextContent('장소를 불러오지 못했어요.')
    expect(markers()).toBe(0)
  })

  // 데스크톱 상세 중에는 머리 [필터 초기화]가 숨는다(명세 3.2, C2 E16). 닫으면 켠 필터 그대로 다시 보인다
  it('필터를 켠 채 상세를 열면 머리 [필터 초기화]가 접근성 트리에 없고, 닫으면 다시 보인다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(chip('공원'))
    await user.click(within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name: /테스트 장소 02/ }))
    await screen.findByRole('region', { name: '장소 상세' })

    expect(screen.queryByRole('button', { name: '켜진 필터 1개, 필터 초기화' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(screen.getByRole('button', { name: '켜진 필터 1개, 필터 초기화' })).toBeInTheDocument()
    expect(chip('공원')).toHaveAttribute('aria-pressed', 'true')
  })

  describe('결과 알림과 초기화 뒤 포커스', () => {
    const announcement = () => screen.getByTestId('filter-announcement')

    it('숨은 status 영역은 하나이고, 칩을 누를 때만 결과 수를 읽힌다', async () => {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await findList()
      expect(announcement()).toHaveAttribute('role', 'status')
      expect(announcement()).toHaveAttribute('aria-live', 'polite')
      expect(announcement()).toHaveClass('visually-hidden')
      expect(announcement()).toBeEmptyDOMElement()

      await user.click(chip('카페'))
      expect(announcement()).toHaveTextContent(/^조건에 맞는 장소 2곳$/)
      await user.click(chip('공원'))
      expect(announcement()).toHaveTextContent(new RegExp(`^조건에 맞는 장소 ${cards().length}곳$`))
      await user.click(chip('공원'))
      expect(announcement()).toHaveTextContent(new RegExp(`^장소 ${cards().length}곳$`))

      // 지도를 옮겨 목록이 바뀌어도 다시 읽히지 않는다.
      const before = announcement().textContent
      act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 3000, radiusClamped: false }))
      await waitFor(() => expect(cardNames()[0]).toContain('테스트 장소 13'))
      expect(announcement().textContent).toBe(before)
    })

    it('0곳이 되면 L-04를 읽힌다', async () => {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await findList()
      await user.click(chip('카페'))
      await user.click(condition('전용만 보기'))
      await user.click(condition('대형견 가능'))
      await user.click(condition('추가 요금 없음'))
      expect(screen.getByText('조건에 맞는 장소가 없어요.', { selector: '.empty-result *' })).toBeInTheDocument()
      expect(announcement()).toHaveTextContent(/^조건에 맞는 장소가 없어요\.$/)
    })

    it('반려동물을 바꾸면 새 조회가 끝난 결과로 읽힌다', async () => {
      const user = userEvent.setup()
      const held = holdPlacesResponse()
      renderWithQuery(<App />)
      held.release()
      await findList()
      const again = holdPlacesResponse()
      await user.click(screen.getByRole('button', { name: '고양이' }))
      await waitFor(() => expect(again.requested()).toBe(true))
      expect(announcement()).toBeEmptyDOMElement()
      again.release()
      await waitFor(() => expect(announcement()).toHaveTextContent(/^조건에 맞는 장소 \d+곳$/))
      expect(announcement()).toHaveTextContent(`조건에 맞는 장소 ${cards().length}곳`)
    })

    it('필터 줄의 초기화는 L-06 + L-07a를 읽히고 포커스를 첫 업종 칩 "카페"로 옮긴다', async () => {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await findList()
      const total = cards().length
      await user.click(chip('숙소'))
      await user.click(screen.getByRole('button', { name: '켜진 필터 1개, 필터 초기화' }))
      expect(announcement()).toHaveTextContent(`필터를 모두 껐어요. 장소 ${total}곳`)
      expect(chip('카페')).toHaveFocus()
    })

    it('0곳 안내 안의 초기화도 포커스를 "카페"로 옮긴다', async () => {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await findList()
      await user.click(chip('카페'))
      await user.click(condition('전용만 보기'))
      await user.click(condition('대형견 가능'))
      await user.click(condition('추가 요금 없음'))
      await user.click(screen.getByRole('button', { name: '필터 초기화' }))
      expect(chip('카페')).toHaveFocus()
      expect(announcement()).toHaveTextContent(/^필터를 모두 껐어요\. 장소 \d+곳$/)
    })
  })
})

describe('App 모바일 시트(PR-C C1-5)', () => {
  // 움직임 줄이기를 켜 두면 시트가 단계를 바꾸자마자 멈춤(onSettle)을 알린다. jsdom은 transitionend가 없다.
  beforeEach(() => setViewportMatches((query) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)'))
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const stopNow = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
  const handle = () => screen.getByRole('button', { name: /높이 조절/ })
  const announcement = () => screen.getByTestId('sheet-announcement').textContent
  const resultLine = () => document.querySelector('.sheet-head__result')?.textContent
  const mapArea = () => document.querySelector('.map-area') as HTMLElement
  const card = (name: RegExp) => within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name })
  const listBox = () => screen.getByTestId('list-scroll')

  async function toPeek(user: ReturnType<typeof userEvent.setup>) {
    handle().focus()
    await user.keyboard('{ArrowDown}')
    expect(stopNow()).toBe('peek')
  }

  /** 사용자가 지도를 직접 끈 것처럼 신호를 켜고 지도가 새 조회 중심을 알린다 */
  function userPansMap(center = JAMSIL) {
    fireEvent.wheel(mapArea())
    act(() => useMapStore.getState().setView({ center, radius: 3000, radiusClamped: false }))
  }

  it('처음 들어오면 중간 단계이고 시트 영역 이름·손잡이 이름이 붙으며 알림은 비어 있다', async () => {
    renderWithQuery(<App />)
    await findList()
    expect(stopNow()).toBe('mid')
    expect(screen.getByRole('complementary', { name: '장소 목록과 필터' })).toBeInTheDocument()
    expect(handle()).toHaveAccessibleName('목록 높이 조절, 지금 반쯤 펼침')
    expect(announcement()).toBe('')
    expect(screen.getByTestId('map')).not.toHaveAttribute('data-focus-area', '')
    expect(screen.getByTestId('map')).toHaveAttribute('data-locked', 'no')
  })

  it('카드를 누르면 상세가 올림으로 열리고 목록은 숨기며 머리로 포커스한다. 닫으면 연 단계로 돌아가 그 카드에 포커스한다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    await user.click(card(/테스트 장소 04/))
    expect(stopNow()).toBe('full')
    expect(listBox()).toHaveAttribute('data-detail-open')
    // 아직 상세를 받지 못해 이름이 없으면 머리 줄 [✕]로 간다(C1-0 v3 F-1)
    expect(screen.getByRole('button', { name: '상세 닫기' })).toHaveFocus()
    await screen.findByRole('heading', { level: 2, name: '테스트 장소 04' })
    expect(handle()).toHaveAccessibleName('상세 높이 조절, 지금 모두 펼침')
    // 올림에 멈춘 동안 지도 위쪽 띠는 잠금 막이다
    expect(screen.getByTestId('map')).toHaveAttribute('data-locked', 'yes')
    // 열고 닫을 때는 단계 알림을 하지 않는다(사용자가 바꾼 단계만 알린다)
    expect(announcement()).toBe('')

    await user.click(screen.getByRole('button', { name: '목록으로' }))
    expect(stopNow()).toBe('mid')
    expect(listBox()).not.toHaveAttribute('data-detail-open')
    expect(card(/테스트 장소 04/)).toHaveFocus()
    expect(screen.getByTestId('map')).toHaveAttribute('data-locked', 'no')
    expect(announcement()).toBe('')

    // 이미 받은 상세를 다시 열면 이름 제목으로 간다
    await user.click(card(/테스트 장소 04/))
    expect(screen.getByRole('heading', { level: 2, name: '테스트 장소 04' })).toHaveFocus()
  })

  it('내림에서 카드로 연 상세를 닫으면 내림으로 돌아간다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await toPeek(user)

    await user.click(card(/테스트 장소 04/))
    expect(stopNow()).toBe('full')
    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(stopNow()).toBe('peek')
  })

  it('상세 머리 줄: [목록으로]·[✕]가 시트 머리에 있고 그림은 읽히지 않으며, 상세 안의 닫기 버튼은 없다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(card(/테스트 장소 04/))
    await screen.findByRole('heading', { level: 2, name: '테스트 장소 04' })

    const head = document.querySelector('.sheet__head') as HTMLElement
    const back = within(head).getByRole('button', { name: '목록으로' })
    const close = within(head).getByRole('button', { name: '상세 닫기' })
    expect(screen.getAllByRole('button', { name: '상세 닫기' })).toHaveLength(1)
    expect(document.querySelector('.place-detail__close')).not.toBeInTheDocument()
    for (const button of [back, close]) {
      expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
      expect(button).not.toHaveTextContent(/[✕←]/)
    }
  })

  it('내림에서 지도 핀을 누르면 중간으로 올리고 그 카드만 골라 목록 맨 위로 보이며 상세는 열지 않는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await toPeek(user)

    // 카드 7이 본문 맨 위에서 260px 아래에 있다고 둔다
    const realRect = Element.prototype.getBoundingClientRect
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.matches('[data-place-id="7"]')) return new DOMRect(0, 300, 360, 80)
      if (this.matches('[data-testid="panel-scroll"]')) return new DOMRect(0, 40, 360, 400)
      return realRect.call(this)
    })
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))

    expect(stopNow()).toBe('mid')
    expect(card(/테스트 장소 07/)).toHaveAttribute('aria-current', 'true')
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '7')
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.getByTestId('panel-scroll').scrollTop).toBe(260)

    // 중간에서 화면 밖에 있는 본문 높이만큼 아래 여백이 생겨 끝 카드도 맨 위로 올릴 수 있다(C1-X 3)
    const layout = document.querySelector('.layout') as HTMLElement
    const px = (value: string) => Number.parseFloat(value)
    const fullTop = px((document.querySelector('.sheet') as HTMLElement).style.top)
    const hidden = px(layout.style.getPropertyValue('--sheet-body-hidden'))
    expect(hidden).toBe(px(layout.style.getPropertyValue('--sheet-top')) - fullTop)
    expect(hidden).toBeGreaterThan(0)
    handle().focus()
    await user.keyboard('{ArrowUp}')
    expect(stopNow()).toBe('full')
    expect(layout.style.getPropertyValue('--sheet-body-hidden')).toBe('0px')
  })

  describe('내림 핀으로 맨 위에 올린 카드는 재조회로 순서가 바뀌어도 맨 위를 지킨다(QA BUG-2, c1-11)', () => {
    const CARD_H = 80
    const BODY_TOP = 40
    const body = () => screen.getByTestId('panel-scroll')
    const indexOf = (id: number) =>
      [...document.querySelectorAll('[data-place-id]')].findIndex((el) => el.getAttribute('data-place-id') === String(id))

    /** 카드 위치 = 목록 안 순서 × 80 − 본문 스크롤. 본문 위끝은 40 */
    async function pinAtPeek() {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await findList()
      await toPeek(user)
      const realRect = Element.prototype.getBoundingClientRect
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.matches('[data-testid="panel-scroll"]')) return new DOMRect(0, BODY_TOP, 360, 400)
        const id = this.getAttribute('data-place-id')
        if (id !== null) return new DOMRect(0, BODY_TOP + indexOf(Number(id)) * CARD_H - body().scrollTop, 360, CARD_H)
        return realRect.call(this)
      })
      await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
      expect(stopNow()).toBe('mid')
      const before = indexOf(7)
      expect(body().scrollTop).toBe(before * CARD_H)
      return { user, before }
    }

    /** 지도가 테스트 장소 09 자리로 옮겨져 다시 조회한다(거리순이 바뀐다) */
    async function refetchNearNine(before: number) {
      act(() => useMapStore.getState().setView({ center: { lat: 37.5797, lng: 126.9705 }, radius: 3000, radiusClamped: false }))
      await waitFor(() => expect(indexOf(7)).not.toBe(before))
      expect(indexOf(7)).toBeGreaterThanOrEqual(0)
    }

    it('① 재조회로 카드 순서가 바뀌면 새 위치 기준으로 본문을 다시 맞춘다', async () => {
      const { before } = await pinAtPeek()
      await refetchNearNine(before)
      expect(card(/테스트 장소 07/)).toHaveAttribute('aria-current', 'true')
      expect(body().scrollTop).toBe(indexOf(7) * CARD_H)
    })

    it.each([
      ['누름', () => fireEvent.pointerDown(body())],
      ['휠', () => fireEvent.wheel(body())],
      ['키', () => fireEvent.keyDown(body(), { key: 'ArrowDown' })],
    ])('② 재조회 전에 사용자가 본문을 만지면(%s) 고정을 풀어 재조회 뒤 스크롤을 그대로 둔다', async (_label, touch) => {
      const { before } = await pinAtPeek()
      touch()
      const kept = body().scrollTop
      await refetchNearNine(before)
      expect(body().scrollTop).toBe(kept)
    })

    it('③ 미리 고른 카드가 풀린 뒤(본문을 만지지 않고 다른 핀으로 상세를 열었다 머리 [✕]로 닫음) 재조회하면 맞추지 않는다', async () => {
      const { user, before } = await pinAtPeek()
      await user.click(screen.getByRole('button', { name: '다른 지도 마커 선택' }))
      await screen.findByRole('heading', { level: 2, name: '테스트 장소 09' })
      await user.click(screen.getByRole('button', { name: '상세 닫기' }))
      expect(card(/테스트 장소 07/)).not.toHaveAttribute('aria-current')
      const kept = body().scrollTop
      await refetchNearNine(before)
      expect(body().scrollTop).toBe(kept)
    })
  })

  it('중간에서 지도 핀을 누르면 상세를 연다. 상세 중 다른 핀은 단계를 그대로 둔다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 장소 07' })).toBeInTheDocument()
    expect(stopNow()).toBe('full')

    handle().focus()
    await user.keyboard('{ArrowDown}')
    expect(stopNow()).toBe('mid')
    await user.click(screen.getByRole('button', { name: '다른 지도 마커 선택' }))
    expect(await screen.findByRole('heading', { level: 2, name: '테스트 장소 09' })).toBeInTheDocument()
    expect(stopNow()).toBe('mid')
  })

  it('미리 고른 카드(핀)는 상세를 열었다 닫으면 지워진다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await toPeek(user)
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(card(/테스트 장소 07/)).toHaveAttribute('aria-current', 'true')

    await user.click(card(/테스트 장소 04/))
    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(card(/테스트 장소 07/)).not.toHaveAttribute('aria-current')
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '')
  })

  it('Esc는 문서 어디서 눌러도 상세를 닫고, 상세가 닫힌 동안에는 아무것도 하지 않는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(card(/테스트 장소 04/))
    await screen.findByRole('heading', { level: 2, name: '테스트 장소 04' })

    act(() => (document.activeElement as HTMLElement | null)?.blur())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(stopNow()).toBe('mid')

    await user.keyboard('{Escape}')
    expect(stopNow()).toBe('mid')
  })

  it('키보드로 내림 시트 본문 안에 포커스가 가면 중간으로 올린다. 포인터 포커스는 올리지 않는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await toPeek(user)

    fireEvent.pointerDown(window)
    act(() => card(/테스트 장소 02/).focus())
    expect(stopNow()).toBe('peek')

    fireEvent.keyDown(window, { key: 'Tab' })
    act(() => card(/테스트 장소 03/).focus())
    expect(stopNow()).toBe('mid')
  })

  it('손잡이로 단계를 바꾸면 멈춘 뒤 한 번 알리고, 같은 단계로 다시 멈추면 알리지 않는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()

    handle().focus()
    await user.keyboard('{ArrowUp}')
    expect(stopNow()).toBe('full')
    expect(announcement()).toBe('목록을 모두 펼쳤어요.')
    expect(handle()).toHaveAccessibleName('목록 높이 조절, 지금 모두 펼침')

    await user.keyboard('{ArrowDown}')
    expect(announcement()).toBe('목록을 반쯤 펼쳤어요.')
    await user.keyboard('{ArrowDown}')
    expect(announcement()).toBe('목록을 접었어요.')
    expect(handle()).toHaveAccessibleName('목록 높이 조절, 지금 접힘')
  })

  it('단계를 바꿔도 조회 중심·반경(스토어)은 그대로다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    const { center, radius } = useMapStore.getState()

    handle().focus()
    await user.keyboard('{ArrowUp}')
    await user.keyboard('{ArrowDown}')
    await user.keyboard('{ArrowDown}')
    expect(useMapStore.getState().center).toEqual(center)
    expect(useMapStore.getState().radius).toBe(radius)
  })

  it('서랍 [로그인]은 시트 단계를 바꾸지 않는다(C1b, 임시 줄 R-8 대체). 내림이면 내림 그대로다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await toPeek(user)
    await user.click(screen.getByRole('button', { name: '메뉴' }))
    await user.click(await within(screen.getByRole('dialog', { name: '메뉴' })).findByRole('button', { name: '로그인' }))
    expect(screen.getByRole('group', { name: '로그인 방법' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    expect(stopNow()).toBe('peek')
  })

  it('데스크톱에서는 시트를 끄고 손잡이·위쪽 검색 막대·시트 알림·영역 이름·[내 위치]가 없다', async () => {
    setViewportMatches(() => false)
    const geo = stubGeolocation()
    try {
      renderWithQuery(<App />)
      await findList()
      expect(document.querySelector('.sheet')).toHaveClass('sheet--off')
      expect(document.querySelector('.sheet')).not.toHaveAttribute('data-sheet-stop')
      expect(screen.queryByRole('button', { name: /높이 조절/ })).not.toBeInTheDocument()
      expect(document.querySelector('.map-top-bar')).not.toBeInTheDocument()
      expect(screen.queryByTestId('sheet-announcement')).not.toBeInTheDocument()
      expect(screen.getByRole('complementary')).not.toHaveAttribute('aria-label')
      expect(screen.queryByRole('button', { name: '내 위치' })).not.toBeInTheDocument()
      expect(screen.getByTestId('map')).toHaveAttribute('data-focus-area', '')
    } finally {
      geo.restore()
    }
  })

  describe('[내 위치]', () => {
    let geo: ReturnType<typeof stubGeolocation>
    beforeEach(() => {
      geo = stubGeolocation()
    })
    afterEach(() => geo.restore())

    const locateButton = () => screen.getByRole('button', { name: '내 위치' })
    const notices = () => screen.queryAllByText('현재 위치를 쓸 수 없어요. 위치 권한을 확인하고 다시 시도해 주세요.')

    /** 첫 위치 요청을 거절해 서울시청 기준으로 들어온다 */
    async function renderDenied() {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      act(() => geo.fail())
      await findList()
      return user
    }

    it('위치 기능이 없는 브라우저에서는 버튼을 그리지 않는다', async () => {
      geo.restore()
      renderWithQuery(<App />)
      await findList()
      expect(screen.queryByRole('button', { name: '내 위치' })).not.toBeInTheDocument()
    })

    it('성공하면 결과 줄이 "현재 위치 주변"이 되고, 사용자가 지도를 옮기면 원래 안내로 돌아간다', async () => {
      const user = await renderDenied()
      expect(resultLine()).not.toMatch(/^현재 위치 주변/)

      await user.click(locateButton())
      await act(async () => geo.succeed(JAMSIL.lat, JAMSIL.lng))
      expect(resultLine()).toMatch(/^현재 위치 주변/)
      // 버튼이 옮긴 지도의 새 조회는 사용자 조작이 아니다(9.1 (1))
      act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 3000, radiusClamped: false }))
      await waitFor(() => expect(resultLine()).toMatch(/^현재 위치 주변 · \d+곳$/))

      userPansMap(SEOCHON)
      expect(resultLine()).not.toMatch(/^현재 위치 주변/)
    })

    it('신호 없이 조회 중심만 바뀌면(지도 크기 변화 등) 성공 표시를 지키고, 묶음 동그라미를 누른 뒤면 지운다', async () => {
      const user = await renderDenied()
      await user.click(locateButton())
      await act(async () => geo.succeed(JAMSIL.lat, JAMSIL.lng))

      act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 3000, radiusClamped: false }))
      expect(resultLine()).toMatch(/^현재 위치 주변/)

      await user.click(screen.getByRole('button', { name: '묶음 확대' }))
      act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 1500, radiusClamped: false }))
      expect(resultLine()).not.toMatch(/^현재 위치 주변/)
    })

    it('실패하면 지도는 그대로이고 결과 줄 아래 S-5b 한 줄을 띄운다. 두 번 실패해도 한 줄이다', async () => {
      const user = await renderDenied()
      const before = useMapStore.getState().center

      await user.click(locateButton())
      await act(async () => geo.fail())
      expect(notices()).toHaveLength(1)
      expect(notices()[0].closest('[role="status"]')).toBeInTheDocument()
      expect(document.querySelector('.sheet__head')).toContainElement(notices()[0])
      expect(useMapStore.getState().center).toEqual(before)

      await user.click(locateButton())
      await act(async () => geo.fail())
      expect(notices()).toHaveLength(1)
    })

    it('S-5b는 다시 성공하면 지운다', async () => {
      const user = await renderDenied()
      await user.click(locateButton())
      await act(async () => geo.fail())
      expect(notices()).toHaveLength(1)

      await user.click(locateButton())
      await act(async () => geo.succeed(JAMSIL.lat, JAMSIL.lng))
      expect(notices()).toHaveLength(0)
    })

    it('S-5b는 사용자가 지도를 옮겨 다음 조회가 일어나면 지우고, 신호 없는 조회 변화에는 남긴다', async () => {
      const user = await renderDenied()
      await user.click(locateButton())
      await act(async () => geo.fail())

      act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 3000, radiusClamped: false }))
      expect(notices()).toHaveLength(1)

      userPansMap()
      expect(notices()).toHaveLength(0)
    })

    it('지도 위 잠금 막을 누른 것은 지도 조작 신호가 아니다', async () => {
      const user = await renderDenied()
      await user.click(locateButton())
      await act(async () => geo.fail())

      const lock = document.createElement('div')
      lock.className = 'map-lock'
      mapArea().appendChild(lock)
      fireEvent.pointerDown(lock, { pointerId: 1, clientX: 0, clientY: 0 })
      fireEvent.pointerMove(lock, { pointerId: 1, clientX: 0, clientY: 40 })
      act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 3000, radiusClamped: false }))
      expect(notices()).toHaveLength(1)
      lock.remove()
    })

    it('올림 단계에서는 버튼을 숨긴다', async () => {
      const user = await renderDenied()
      expect(locateButton()).toBeVisible()
      handle().focus()
      await user.keyboard('{ArrowUp}')
      expect(document.querySelector('.locate-button')).toHaveAttribute('hidden')
    })

    it('9.1 (1) 작은 끌기(조회 키 그대로)로 신호가 켜진 채 위치 찾기에 성공해도, 버튼이 옮긴 조회 뒤 "현재 위치 주변"을 지킨다', async () => {
      const user = await renderDenied()
      // 6px 넘게 끌었지만 조회 키가 같아 중심이 바뀌지 않았다(신호만 켜진 채 남음)
      fireEvent.pointerDown(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 120 })
      fireEvent.pointerUp(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 120 })

      await user.click(locateButton())
      await act(async () => geo.succeed(JAMSIL.lat, JAMSIL.lng))
      act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 3000, radiusClamped: false }))
      await waitFor(() => expect(resultLine()).toMatch(/^현재 위치 주변 · \d+곳$/))
    })

    it('9.1 (3) 모바일에서 성공 표시가 켜진 채 데스크톱 폭으로 바꾸면 결과 줄은 develop 문구다', async () => {
      const user = await renderDenied()
      // 성공 표시가 없을 때의 안내({위치} 부분)를 실제 화면에서 읽어 둔다. 위치 찾기는 이 값(위치 상태·탐색 여부)을 바꾸지 않는다
      const hintBefore = resultLine()!.split(' · ')[0]
      expect(hintBefore).not.toMatch(/현재 위치 주변/)
      await user.click(locateButton())
      await act(async () => geo.succeed(JAMSIL.lat, JAMSIL.lng))
      expect(resultLine()).toMatch(/^현재 위치 주변/)

      act(() => setViewportMatches(() => false))
      expect(screen.queryByText(/현재 위치 주변/)).not.toBeInTheDocument()
      expect(document.querySelector('.sidebar__result')!.textContent!.split(' · ')[0]).toBe(hintBefore)
    })

    it('두 손가락 누름(둘째 손가락은 주 포인터가 아님)은 지도 조작 신호다', async () => {
      const user = await renderDenied()
      await user.click(locateButton())
      await act(async () => geo.fail())
      expect(notices()).toHaveLength(1)

      fireEvent.pointerDown(mapArea(), { pointerId: 1, isPrimary: true, clientX: 50, clientY: 50 })
      fireEvent.pointerDown(mapArea(), { pointerId: 2, isPrimary: false, clientX: 90, clientY: 50 })
      fireEvent.pointerUp(mapArea(), { pointerId: 2, isPrimary: false, clientX: 90, clientY: 50 })
      fireEvent.pointerUp(mapArea(), { pointerId: 1, isPrimary: true, clientX: 50, clientY: 50 })
      act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 3000, radiusClamped: false }))
      expect(notices()).toHaveLength(0)
    })

    it('지도 틀 밖에서 놓아 남은 누름은 다음 한 손가락 누름을 두 손가락 신호로 만들지 않는다', async () => {
      const user = await renderDenied()
      await user.click(locateButton())
      await act(async () => geo.fail())
      expect(notices()).toHaveLength(1)

      // 틀 안에서 누르고 틀 밖(문서 본문)에서 놓는다. 틀의 캡처 처리기는 놓기를 보지 못한다
      fireEvent.pointerDown(mapArea(), { pointerId: 1, isPrimary: true, clientX: 50, clientY: 50 })
      fireEvent.pointerUp(document.body, { pointerId: 1, isPrimary: true, clientX: 50, clientY: 50 })
      // 다음 누름은 새 한 손가락 누름이다
      fireEvent.pointerDown(mapArea(), { pointerId: 2, isPrimary: true, clientX: 60, clientY: 60 })
      fireEvent.pointerUp(mapArea(), { pointerId: 2, isPrimary: true, clientX: 60, clientY: 60 })
      act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 3000, radiusClamped: false }))
      expect(notices()).toHaveLength(1)
    })
  })
})

// 성능 측정 스크립트가 쓰는 선택자(C1-0 v3 6절, E-10). 모바일 시트가 생겨도 모바일·데스크톱 모두 같아야 한다.
describe.each([
  ['모바일', () => setViewportMatches((query) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)')],
  ['데스크톱', () => setViewportMatches(() => false)],
])('App 성능 선택자 유지(C1-6, %s)', (_label, setViewport) => {
  beforeEach(() => setViewport())

  const cardButtons = () => document.querySelectorAll('ul.place-list[aria-label="장소 목록"] > li button')

  it('카드 버튼 선택자가 1개 이상 맞고 목록 항목 수와 같으며, 누르면 그 버튼에 aria-current="true"가 붙는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    const items = document.querySelectorAll('ul.place-list[aria-label="장소 목록"] > li')
    expect(items.length).toBeGreaterThan(0)
    expect(cardButtons().length).toBeGreaterThanOrEqual(1)
    expect(document.querySelectorAll('ul.place-list[aria-label="장소 목록"] > li button[aria-current="true"]')).toHaveLength(0)

    await user.click(cardButtons()[0] as HTMLElement)
    await waitFor(() =>
      expect(document.querySelectorAll('ul.place-list[aria-label="장소 목록"] > li button[aria-current="true"]')).toHaveLength(1),
    )
  })

  it('상세를 열면 .sidebar__body > .place-detail이 있고 닫으면 없다. 상세 이름은 section[aria-label="장소 상세"] .place-detail__name이다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    expect(document.querySelector('.sidebar__body > .place-detail')).not.toBeInTheDocument()

    await user.click(cardButtons()[0] as HTMLElement)
    await waitFor(() => expect(document.querySelector('.sidebar__body > .place-detail')).toBeInTheDocument())
    await waitFor(() => expect(document.querySelector('section[aria-label="장소 상세"] .place-detail__name')).toBeInTheDocument())
    expect(document.querySelector('.sidebar__body')).toBeInTheDocument()
    expect(document.querySelector('.sidebar__list')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(document.querySelector('.sidebar__body > .place-detail')).not.toBeInTheDocument()
  })

  it('상세가 열린 동안 이름이 정확히 "상세 닫기"인 버튼은 하나뿐이다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(cardButtons()[0] as HTMLElement)
    await screen.findByRole('region', { name: '장소 상세' })
    expect(screen.getAllByRole('button', { name: '상세 닫기' })).toHaveLength(1)
    expect(document.querySelectorAll('button[aria-label="상세 닫기"]')).toHaveLength(1)
  })

  it('로그인하지 않았을 때 이름이 정확히 "로그인"인 버튼은 하나이고, 누르면 제공자 버튼이 나온다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    // 모바일(C1b): 닫힌 서랍 0, 연 서랍 1. 제공자는 "로그인 방법" 그룹 안 버튼이다(M-3). 데스크톱은 그대로 1개·.account__providers
    const mobile = window.matchMedia('(max-width: 720px)').matches
    if (mobile) {
      await waitFor(() => expect(screen.queryByRole('button', { name: '메뉴' })).toBeInTheDocument())
      expect(screen.queryAllByRole('button', { name: '로그인' })).toHaveLength(0)
      await user.click(screen.getByRole('button', { name: '메뉴' }))
    }
    const login = screen.getAllByRole('button', { name: '로그인' })
    expect(login).toHaveLength(1)

    await user.click(login[0])
    if (mobile) await waitFor(() => expect(within(screen.getByRole('group', { name: '로그인 방법' })).getAllByRole('button').length).toBeGreaterThan(0))
    else await waitFor(() => expect(document.querySelectorAll('.account__providers button').length).toBeGreaterThan(0))
  })
})

describe('모바일 교차 리뷰 반영(C1-X 6·7·9·10)', () => {
  beforeEach(() => setViewportMatches((query) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)'))
  afterEach(() => vi.restoreAllMocks())

  const stopNow = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
  const handle = () => screen.getByRole('button', { name: /높이 조절/ })
  const resultLine = () => document.querySelector('.sheet-head__result')?.textContent
  const mapArea = () => document.querySelector('.map-area') as HTMLElement
  const card = (name: RegExp) => within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name })
  const FAILED = '현재 위치를 쓸 수 없어요. 위치 권한을 확인하고 다시 시도해 주세요.'

  it('6. 내림에서 핀으로 미리 고른 뒤 데스크톱 폭으로 넓히면 카드 aria-current와 지도 선택이 사라진다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    handle().focus()
    await user.keyboard('{ArrowDown}')
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expect(card(/테스트 장소 07/)).toHaveAttribute('aria-current', 'true')

    act(() => setViewportMatches(() => false))
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(card(/테스트 장소 07/)).not.toHaveAttribute('aria-current')
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '')
  })

  it('7. 모바일 분기에서 위쪽 검색 막대가 [내 위치] 버튼보다 위에 쌓인다(검색 후보가 버튼에 가리지 않음)', () => {
    const css = readFileSync(`${process.cwd()}/src/App.css`, 'utf8')
    const mobile = css.slice(css.indexOf('@media (max-width: 720px) {'))
    const zOf = (selector: string) => {
      const block = mobile.slice(mobile.indexOf(`  ${selector} {`))
      const match = /z-index:\s*(\d+)/.exec(block.slice(0, block.indexOf('}')))
      return Number(match?.[1])
    }
    expect(zOf('.map-top-bar')).toBeGreaterThan(zOf('.locate-button'))
  })

  describe('[내 위치]', () => {
    let geo: ReturnType<typeof stubGeolocation>
    beforeEach(() => {
      geo = stubGeolocation()
    })
    afterEach(() => geo.restore())

    async function renderDenied() {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      act(() => geo.fail())
      await findList()
      return user
    }

    it('9. 먼 곳으로 옮긴 뒤 새 결과가 오기 전에는 결과 줄에 이전 지역의 개수를 붙이지 않는다', async () => {
      const user = await renderDenied()
      expect(resultLine()).toMatch(/ · \d+곳$/)
      const held = holdPlacesResponse()

      await user.click(screen.getByRole('button', { name: '내 위치' }))
      await act(async () => geo.succeed(JAMSIL.lat, JAMSIL.lng))
      act(() => useMapStore.getState().setView({ center: JAMSIL, radius: 3000, radiusClamped: false }))
      await waitFor(() => expect(held.requested()).toBe(true))
      expect(resultLine()).toBe('현재 위치 주변')

      held.release()
      await waitFor(() => expect(resultLine()).toMatch(/^현재 위치 주변 · \d+곳$/))
    })

    it('10. 잠금 막 위의 휠·더블클릭은 지도 조작 신호가 아니다', async () => {
      const user = await renderDenied()
      await user.click(screen.getByRole('button', { name: '내 위치' }))
      await act(async () => geo.fail())
      expect(screen.queryAllByText(FAILED)).toHaveLength(1)

      const lock = document.createElement('div')
      lock.className = 'map-lock'
      mapArea().appendChild(lock)
      fireEvent.wheel(lock)
      fireEvent.doubleClick(lock)
      act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 3000, radiusClamped: false }))
      expect(screen.queryAllByText(FAILED)).toHaveLength(1)
      lock.remove()
      expect(stopNow()).toBe('mid')
    })
  })
})

// C1b 메뉴 서랍(설계 v2 2.4·2.5절). 위 줄 번호(성능 선택자 묶음 등)가 밀리지 않게 도우미는 이 묶음 안에서만 불러온다.
describe('App 모바일 메뉴 서랍(C1b)', () => {
  beforeEach(() => {
    setMobileViewport()
    useMapStore.setState({ ...useMapStore.getInitialState(), mapStatus: 'ready' }, true)
  })
  afterEach(() => server.events.removeAllListeners())

  const layout = () => document.querySelector('.layout') as HTMLElement
  const menuButton = () => screen.getByRole('button', { name: '메뉴' })
  const drawer = () => screen.getByRole('dialog', { name: '메뉴' })
  const stopNow = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')

  async function renderMenuApp({ signedIn = false } = {}) {
    const { postApiAuthProviderLogin, useSession } = await import('./shared/api')
    if (signedIn) {
      const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
      if (res.status !== 200) throw new Error('목업 로그인 실패')
      useSession.getState().signIn(res.data.accessToken)
    }
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await waitFor(() => expect(useSession.getState().status).toBe(signedIn ? 'signedIn' : 'signedOut'))
    return user
  }

  it('[메뉴]는 떠 있는 줄에 있고, 누르면 body에 포털한 모달 서랍이 열려 [✕]에 포커스한다. 열린 동안 .layout에 inert', async () => {
    const user = await renderMenuApp()
    const menu = menuButton()
    expect(document.querySelector('.map-top-bar')).toContainElement(menu)
    expect(menu).toHaveAttribute('aria-haspopup', 'dialog')
    expect(menu).toHaveAttribute('aria-expanded', 'false')
    expect(menu).not.toHaveAttribute('aria-controls')
    expect(layout()).not.toHaveAttribute('inert')

    await user.click(menu)
    expect(drawer()).toHaveAttribute('aria-modal', 'true')
    expect(menu).toHaveAttribute('aria-expanded', 'true')
    expect(menu).toHaveAttribute('aria-controls', drawer().id)
    expect(layout()).toHaveAttribute('inert')
    // 서랍은 .layout 밖(body)이라 inert에 막히지 않는다(MA-2)
    expect(layout().contains(drawer())).toBe(false)
    expect(screen.getByRole('button', { name: '메뉴 닫기' })).toHaveFocus()
  })

  it.each(['[✕]', 'Esc', '가림막'])('%s로 닫으면 inert가 풀리고 포커스는 메뉴 버튼으로 돌아온다', async (how) => {
    const user = await renderMenuApp()
    await user.click(menuButton())
    if (how === '[✕]') await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    if (how === 'Esc') await user.keyboard('{Escape}')
    if (how === '가림막') await user.click(document.querySelector('.drawer__scrim') as HTMLElement)
    expect(screen.queryByRole('dialog', { name: '메뉴' })).not.toBeInTheDocument()
    expect(layout()).not.toHaveAttribute('inert')
    expect(menuButton()).toHaveFocus()
    expect(menuButton()).toHaveAttribute('aria-expanded', 'false')
  })

  it('상세가 열린 채 Esc를 누르면 서랍만 닫힌다. 포커스가 body로 떨어진 뒤의 Esc도 같다', async () => {
    const user = await renderMenuApp()
    await user.click(within(await findList()).getAllByRole('button')[0])
    await screen.findByRole('region', { name: '장소 상세' })

    await user.click(menuButton())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '메뉴' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '장소 상세' })).toBeInTheDocument()

    await user.click(menuButton())
    ;(document.activeElement as HTMLElement).blur()
    expect(document.body).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '메뉴' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '장소 상세' })).toBeInTheDocument()
  })

  it('서랍을 여닫아도 시트 단계는 그대로이고 요청이 없다(QM-10)', async () => {
    const user = await renderMenuApp()
    const before = stopNow()
    const seen: string[] = []
    server.events.on('request:start', ({ request }) => seen.push(`${request.method} ${new URL(request.url).pathname}`))
    await user.click(menuButton())
    await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    expect(stopNow()).toBe(before)
    expect(seen).toEqual([])
  })

  it('서랍 "장소 제보"(비로그인): 서랍이 닫히고 포커스는 메뉴 버튼이 아니라 S-02 띠에 있다', async () => {
    const user = await renderMenuApp()
    await user.click(menuButton())
    await user.click(within(drawer()).getByRole('button', { name: '장소 제보' }))
    expect(screen.queryByRole('dialog', { name: '메뉴' })).not.toBeInTheDocument()
    expect(layout()).not.toHaveAttribute('inert')
    const band = screen.getByText('제보하려면 로그인해 주세요.').closest('.notice-band')
    await waitFor(() => expect(band).toHaveFocus())
  })

  it('서랍 "장소 제보"(로그인): 서랍이 닫히고 포커스는 제보 단계 이름에 있다', async () => {
    const user = await renderMenuApp({ signedIn: true })
    await user.click(menuButton())
    await user.click(within(drawer()).getByRole('button', { name: '장소 제보' }))
    const title = await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    expect(screen.queryByRole('dialog', { name: '메뉴' })).not.toBeInTheDocument()
    await waitFor(() => expect(title).toHaveFocus())
  })

  it('제보 중에는 서랍 "장소 제보"가 이유 줄 없이 비활성이다(B-9)', async () => {
    const user = await renderMenuApp({ signedIn: true })
    await user.click(menuButton())
    await user.click(within(drawer()).getByRole('button', { name: '장소 제보' }))
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    await user.click(menuButton())
    expect(within(drawer()).getByRole('button', { name: '장소 제보' })).toBeDisabled()
    expect(drawer().querySelector('.mobile-menu__reason')).toBeNull()
  })

  it('열린 채 데스크톱 폭이 되면 서랍을 닫고 inert를 푼다', async () => {
    const user = await renderMenuApp()
    await user.click(menuButton())
    act(() => setViewportMatches(() => false))
    expect(screen.queryByRole('dialog', { name: '메뉴' })).not.toBeInTheDocument()
    expect(layout()).not.toHaveAttribute('inert')
  })

  it('데스크톱에는 [메뉴]도 서랍도 없다', async () => {
    setViewportMatches(() => false)
    renderWithQuery(<App />)
    await findList()
    expect(screen.queryByRole('button', { name: '메뉴' })).not.toBeInTheDocument()
  })
})

// C1b 진입점 자리(설계 v2 2.7절, 디자인팀장 D-a). 시트 머리에는 진입점·이유 줄·로그인이 없다.
describe('App 제보 진입점 자리(C1b)', () => {
  beforeEach(() => useMapStore.setState({ ...useMapStore.getInitialState(), mapStatus: 'ready' }, true))

  const head = () => document.querySelector('.sheet__head') as HTMLElement
  const listEndEntry = () => {
    const list = screen.getByRole('list', { name: '장소 목록' })
    return list.nextElementSibling as HTMLElement
  }

  it('모바일: 머리에 브랜드·[장소 제보]·[로그인]이 없고, h1 "멍냥지도"는 떠 있는 줄에 하나다', async () => {
    setMobileViewport()
    renderWithQuery(<App />)
    await findList()
    expect(within(head()).queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(within(head()).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(head().querySelector('.sheet-head__brand')).toBeNull()
    const titles = screen.getAllByRole('heading', { level: 1 })
    expect(titles).toHaveLength(1)
    expect(titles[0]).toHaveTextContent('멍냥지도')
    expect(document.querySelector('.map-top-bar')).toContainElement(titles[0])
  })

  it('모바일·데스크톱 모두 목록 끝에 "찾는 곳이 없나요? [장소 제보]"가 목록 밖 바로 뒤에 있다', async () => {
    setMobileViewport()
    const { unmount } = renderWithQuery(<App />)
    await findList()
    expect(listEndEntry()).toHaveClass('list-entry')
    expect(within(listEndEntry()).getByRole('button', { name: '장소 제보' })).toBeEnabled()
    unmount()

    setViewportMatches(() => false)
    renderWithQuery(<App />)
    await findList()
    expect(within(listEndEntry()).getByRole('button', { name: '장소 제보' })).toBeEnabled()
    // 데스크톱 머리 진입점은 그대로 첫 번째다
    expect(screen.getAllByRole('button', { name: '장소 제보' })[0].closest('.sidebar__header, .sidebar__tools, .submission-entry')).not.toBeNull()
  })

  it('모바일: 지도 오류면 목록 끝 [장소 제보]가 비활성이고 바로 아래 이유 줄(W-04)이 설명이다. 머리에는 이유 줄이 없다', async () => {
    setMobileViewport()
    renderWithQuery(<App />)
    await findList()
    act(() => useMapStore.getState().setMapStatus('error'))
    const button = within(listEndEntry()).getByRole('button', { name: '장소 제보' })
    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription('지도를 불러오지 못해 지금은 제보할 수 없어요.')
    expect(listEndEntry().querySelector('.submission-entry__reason')).not.toHaveAttribute('role')
    expect(head().querySelector('.submission-entry__reason')).toBeNull()
  })

  it('데스크톱: 목록 끝 진입점에는 이유 줄을 두지 않는다(머리에만)', async () => {
    setViewportMatches(() => false)
    renderWithQuery(<App />)
    await findList()
    act(() => useMapStore.getState().setMapStatus('error'))
    const button = within(listEndEntry()).getByRole('button', { name: '장소 제보' })
    expect(button).toBeDisabled()
    expect(listEndEntry().querySelector('.submission-entry__reason')).toBeNull()
    expect(document.querySelectorAll('.submission-entry__reason')).toHaveLength(1)
  })
})

// C1b 보충 P-1: 모바일 위치 고르기(내림 고정) 동안 시트 본문 scrollTop은 늘 0이다(MA-4). 윗선이 막대를 따라가는지는 QM-7a가 잰다.
describe('App 위치 고르기 본문 스크롤 0 유지(C1b P-1)', () => {
  beforeEach(() => useMapStore.setState({ ...useMapStore.getInitialState(), mapStatus: 'ready' }, true))

  const sheetBody = () => screen.getByTestId('panel-scroll')

  async function toSignedOutPick() {
    const { postApiAuthProviderLogin, useSession } = await import('./shared/api')
    const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
    if (res.status !== 200) throw new Error('목업 로그인 실패')
    useSession.getState().signIn(res.data.accessToken)
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(screen.getAllByRole('button', { name: '장소 제보' })[0])
    await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
    act(() => useSession.getState().signOut())
    await screen.findByText('제보하려면 로그인해 주세요.')
    return user
  }

  it('모바일 비로그인 S-03: 본문이 스크롤되면 곧바로 0으로 되돌린다. 목록으로 돌아간 뒤에는 되돌리지 않는다', async () => {
    setMobileViewport()
    const user = await toSignedOutPick()
    act(() => {
      sheetBody().scrollTop = 40
      fireEvent.scroll(sheetBody())
    })
    expect(sheetBody().scrollTop).toBe(0)

    await user.click(screen.getByRole('button', { name: '그만두기' }))
    await findList()
    act(() => {
      sheetBody().scrollTop = 40
      fireEvent.scroll(sheetBody())
    })
    expect(sheetBody().scrollTop).toBe(40)
  })

  it('데스크톱 폭의 위치 고르기에서는 되돌리지 않는다(본문이 정상 스크롤 상자)', async () => {
    setViewportMatches(() => false)
    await toSignedOutPick()
    act(() => {
      sheetBody().scrollTop = 40
      fireEvent.scroll(sheetBody())
    })
    expect(sheetBody().scrollTop).toBe(40)
  })
})

// ── 필터 요약·빈 결과(F-2 묶음 2, 설계 v2 8.5 A1~A3·A13~A16) ──
// 기본 화면(서울시청 9곳)에서 숙소 + 추가 요금 없음이면 0곳이다. 숙소는 06(요금 있음)·09(확인 안 됨)뿐이고,
// 요금 없음은 01(카페)뿐이다. 그래서 [끄기] 후보는 "추가 요금 없음 끄기, 2곳"(숙소 2곳)과 "숙소 끄기, 1곳"(01) 두 개다.
describe('App 빈 결과 [끄기]·결과 줄 꼬리(D4·D5·D9·D10)', () => {
  const categoryGroup = () => screen.getByRole('group', { name: '업종, 하나만 고를 수 있어요' })
  const conditionGroup = () => screen.getByRole('group', { name: '동반 조건' })
  const chip = (name: string) => within(categoryGroup()).getByRole('button', { name })
  const condition = (name: string) => within(conditionGroup()).getByRole('button', { name })
  const cards = () => within(screen.getByRole('list', { name: '장소 목록' })).getAllByRole('button')
  const announcement = () => screen.getByTestId('filter-announcement')
  const listBox = () => screen.getByTestId('list-scroll')
  const relaxFee = () => screen.getByRole('button', { name: '추가 요금 없음 끄기, 2곳' })
  const EMPTY_SPOT = { lat: 35.1, lng: 129.04 }

  async function toZeroWithOptions(user: ReturnType<typeof userEvent.setup>) {
    await findList()
    await user.click(chip('숙소'))
    await user.click(condition('추가 요금 없음'))
    await screen.findByRole('group', { name: '하나만 끄면 볼 수 있어요' })
  }

  it('A1(G-2): 데스크톱 [끄기]는 그 조건만 끄고 목록 건수가 N이며, 목록 맨 위 첫 카드에 포커스한다. 선택하지 않고 L-07을 읽힌다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await toZeroWithOptions(user)
    expect(screen.getByRole('button', { name: '숙소 끄기, 1곳' })).toBeInTheDocument()
    listBox().scrollTop = 120

    await user.click(relaxFee())

    // G-2 단언 1: 누른 조건만 꺼지고 나머지는 그대로
    expect(condition('추가 요금 없음')).toHaveAttribute('aria-pressed', 'false')
    expect(chip('숙소')).toHaveAttribute('aria-pressed', 'true')
    // G-2 단언 2: 목록 건수 = 버튼의 N
    expect(cards()).toHaveLength(2)
    expect(screen.getByTestId('map')).toHaveTextContent('markers:2')
    expect(cards()[0]).toHaveFocus()
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(0)
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '')
    expect(listBox().scrollTop).toBe(0)
    expect(announcement()).toHaveTextContent(/^조건에 맞는 장소 2곳$/)
  })

  it('A2: 모바일 중간 단계에서 키보드로 [끄기]하면 단계는 그대로이고 첫 카드에 포커스한다', async () => {
    setViewportMatches((query) => query === '(max-width: 720px)' || query === '(prefers-reduced-motion: reduce)')
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await toZeroWithOptions(user)
    const stopNow = () => document.querySelector('.sheet')?.getAttribute('data-sheet-stop')
    expect(stopNow()).toBe('mid')

    relaxFee().focus()
    await user.keyboard('{Enter}')

    expect(stopNow()).toBe('mid')
    expect(cards()).toHaveLength(2)
    expect(cards()[0]).toHaveFocus()
    expect(screen.getByTestId('panel-scroll').scrollTop).toBe(0)
  })

  it('A3 jsdom 회귀 가드(실제 화면 경로 없음): 상세가 열린 채 [끄기]로 닫히면 위치를 되돌리지 않고 첫 카드에 포커스한다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await toZeroWithOptions(user)
    listBox().scrollTop = 250
    // 목록 밖 장소(07)를 마커로 연다. C2 뒤에는 상세가 열리면 목록이 접혀 화면에서 [끄기]를 누를 수 없다(jsdom에서만 누른다)
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    await screen.findByRole('region', { name: '장소 상세' })

    await user.click(relaxFee())

    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(listBox().scrollTop).toBe(0)
    expect(cards()).toHaveLength(2)
    expect(cards()[0]).toHaveFocus()
  })

  it('A13: 필터가 꺼진 0곳(S-2)은 지도가 준비돼 있으면 [지도 넓게 보기](주) + [장소 제보]이고, 누르면 처리기를 한 번 부른다', async () => {
    const zoomer = vi.fn()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    act(() => useMapStore.getState().registerZoomer(zoomer))
    act(() => useMapStore.getState().setView({ center: EMPTY_SPOT, radius: 3000, radiusClamped: false }))

    const box = (await screen.findByRole('heading', { name: '이 근처에는 조건에 맞는 장소가 없어요.' })).closest('.empty-result') as HTMLElement
    expect(within(box).getByText('지도를 옮겨 보세요.')).toBeInTheDocument()
    const widen = within(box).getByRole('button', { name: '지도 넓게 보기' })
    expect(widen).toHaveClass('empty-result__primary')
    expect(within(box).getByRole('button', { name: '장소 제보' })).toBeInTheDocument()
    expect(within(box).queryByRole('button', { name: '필터 초기화' })).not.toBeInTheDocument()

    await user.click(widen)
    expect(zoomer).toHaveBeenCalledTimes(1)
  })

  it('A14: 모바일 결과 줄은 곳 수 뒤에 켠 필터 꼬리를 칩 줄 순서로 붙이고(aria-hidden), 곳 수를 모르는 동안에는 꼬리가 없다', async () => {
    setMobileViewport()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    const resultLine = () => document.querySelector('.sheet-head__result') as HTMLElement
    const tail = () => resultLine().querySelector('.applied-tail')
    expect(tail()).toBeNull()

    await user.click(condition('대형견 가능'))
    await user.click(chip('카페'))
    expect(tail()).toHaveTextContent(/^카페 · 대형견 가능$/)
    expect(tail()).toHaveAttribute('aria-hidden', 'true')
    expect(resultLine().querySelector('.sheet-head__count')).toHaveTextContent(/ · \d+곳$/)

    const held = holdPlacesResponse()
    await user.click(screen.getByRole('button', { name: '강아지' }))
    await waitFor(() => expect(held.requested()).toBe(true))
    expect(resultLine()).not.toHaveTextContent('곳')
    expect(tail()).toBeNull()
    held.release()
    await waitFor(() => expect(tail()).toHaveTextContent(/^카페 · 대형견 가능 · 강아지$/))
    expect(tail()!.textContent!.split(' · ')).toHaveLength(3)
    expect(screen.getByRole('button', { name: '켜진 필터 3개, 필터 초기화' })).toBeInTheDocument()
  })

  it('A15: 데스크톱 결과 줄도 같은 규칙으로 꼬리를 붙인다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    const resultLine = () => document.querySelector('.sidebar__result') as HTMLElement
    const tail = () => resultLine().querySelector('.applied-tail')
    expect(tail()).toBeNull()

    await user.click(condition('전용만 보기'))
    await user.click(chip('카페'))
    expect(tail()).toHaveTextContent(/^카페 · 전용만 보기$/)
    expect(tail()).toHaveAttribute('aria-hidden', 'true')
    expect(resultLine().querySelector('.sidebar__count')).toHaveTextContent(/ · 1곳$/)

    await user.click(chip('카페'))
    expect(tail()).toHaveTextContent(/^전용만 보기$/)
    await user.click(condition('전용만 보기'))
    expect(tail()).toBeNull()
  })

  it('A16: 모바일 목록 중간 + 원인 묶음이면 빈 결과 안 [필터 초기화]가 없고, 머리 [필터 초기화]는 보이고 눌린다', async () => {
    setMobileViewport()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await toZeroWithOptions(user)
    const box = document.querySelector('.empty-result') as HTMLElement
    expect(within(box).queryByRole('button', { name: '필터 초기화' })).not.toBeInTheDocument()

    const head = screen.getByRole('button', { name: '켜진 필터 2개, 필터 초기화' })
    expect(head).toBeEnabled()
    await user.click(head)
    expect(chip('숙소')).toHaveAttribute('aria-pressed', 'false')
    expect(condition('추가 요금 없음')).toHaveAttribute('aria-pressed', 'false')
  })
})

// [지도 넓게 보기]와 넓힌 뒤 포커스·알림(설계 v2 1.5·7.1, 8.5 A4~A12·A17~A22). 지도는 가짜라 처리기를 직접 등록하고
// 지도 이동이 끝난 결과(setView)를 테스트가 낸다
describe('App [지도 넓게 보기] 넓힌 뒤 포커스·알림', () => {
  const EMPTY_SPOT = { lat: 35.1, lng: 129.04 }
  const NEARBY_EMPTY = '이 근처에는 조건에 맞는 장소가 없어요.'
  const announcement = () => screen.getByTestId('filter-announcement')
  const listBox = () => screen.getByTestId('list-scroll')
  const widenButton = () => screen.getByRole('button', { name: '지도 넓게 보기' })
  const queryWiden = () => screen.queryByRole('button', { name: '지도 넓게 보기' })
  const cards = () => within(screen.getByRole('list', { name: '장소 목록' })).getAllByRole('button')
  const mapArea = () => document.querySelector('.map-area') as HTMLElement
  const store = () => useMapStore.getState()
  /** 지도 이동이 끝난 결과. 스토어처럼 늘 새 중심 객체를 넣는다 */
  const moveEnd = (center: { lat: number; lng: number }, radius: number, radiusClamped = false) =>
    act(() => store().setView({ center: { ...center }, radius, radiusClamped }))

  function countPlacesRequests() {
    let count = 0
    const listener = ({ request }: { request: Request }) => {
      if (new URL(request.url).pathname === '/api/places') count += 1
    }
    server.events.on('request:start', listener)
    onTestFinished(() => server.events.removeListener('request:start', listener))
    return () => count
  }

  /** 알림 영역의 글이 바뀐 차례를 모은다 */
  function recordAnnouncements() {
    const seen: string[] = []
    const observer = new MutationObserver(() => seen.push(announcement().textContent ?? ''))
    observer.observe(announcement(), { childList: true, characterData: true, subtree: true })
    onTestFinished(() => observer.disconnect())
    return seen
  }

  /** 필터가 꺼진 0곳(S-2)까지 간다. 처리기를 먼저 등록한다 */
  async function toNearbyEmpty(zoomer: () => void = vi.fn()) {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    act(() => store().registerZoomer(zoomer))
    moveEnd(EMPTY_SPOT, 3000)
    await screen.findByRole('heading', { name: NEARBY_EMPTY })
    return user
  }

  it('A4 F-1: 넓혀 1곳 이상이면 목록 맨 위 첫 카드에 포커스하고 W-1을 읽힌다. 선택하지 않고, 조회는 1건 는다', async () => {
    const user = await toNearbyEmpty()
    const requests = countPlacesRequests()
    await user.click(widenButton())
    expect(widenButton()).toHaveFocus()
    moveEnd(JAMSIL, 6000)

    await waitFor(() => expect(announcement()).toHaveTextContent(/^지도를 넓혔어요\. 장소 \d+곳$/))
    expect(cards()[0]).toHaveFocus()
    expect(listBox().scrollTop).toBe(0)
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(0)
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '')
    expect(announcement().textContent).toBe(`지도를 넓혔어요. 장소 ${cards().length}곳`)
    expect(requests()).toBe(1)
  })

  it('A5 F-2: 넓혀도 0곳이고 상한이 아니면 포커스가 [지도 넓게 보기]에 남고 W-2를 읽힌다', async () => {
    const user = await toNearbyEmpty()
    await user.click(widenButton())
    moveEnd(EMPTY_SPOT, 6000)

    await waitFor(() => expect(announcement()).toHaveTextContent(/^지도를 넓혔어요\. 조건에 맞는 장소가 없어요\.$/))
    expect(widenButton()).toHaveFocus()
  })

  it('A6 F-2 요소 유지: 응답을 붙잡은 동안 빈 결과가 그대로(로딩 문단 아님)이고, 끝난 뒤 버튼은 같은 DOM 노드다', async () => {
    const user = await toNearbyEmpty()
    const before = widenButton()
    const held = holdPlacesResponse()
    await user.click(before)
    moveEnd(EMPTY_SPOT, 6000)
    await waitFor(() => expect(held.requested()).toBe(true))

    expect(screen.getByRole('heading', { name: NEARBY_EMPTY })).toBeInTheDocument()
    expect(screen.queryByText('주변 장소를 찾는 중…')).not.toBeInTheDocument()
    expect(widenButton()).toBe(before)
    held.release()
    await waitFor(() => expect(announcement()).toHaveTextContent('지도를 넓혔어요.'))
    expect(widenButton()).toBe(before)
    expect(before).toHaveFocus()
  })

  it('A7 F-3: 상한에 닿아 0곳이면 버튼이 사라지고 목록 영역에 포커스, W-3. 붙잡은 동안 이미 버튼이 없고 설명이 상한 문장이다', async () => {
    const user = await toNearbyEmpty()
    // 반려동물을 고르면 원인이 "근처에 없음"이 아니라 S-3(필터 안내)이다
    await user.click(screen.getByRole('button', { name: '강아지' }))
    await screen.findByRole('heading', { name: '조건에 맞는 장소가 없어요.' })
    const held = holdPlacesResponse()
    await user.click(widenButton())
    moveEnd(EMPTY_SPOT, MAX_RADIUS_M, true)
    await waitFor(() => expect(held.requested()).toBe(true))

    expect(queryWiden()).not.toBeInTheDocument()
    const box = document.querySelector('.empty-result') as HTMLElement
    expect(box).toHaveTextContent('지도 중심 50km 안에는 켠 필터를 모두 만족하는 곳이 없어요. 필터를 줄이거나 지도를 옮겨 보세요.')
    held.release()

    await waitFor(() => expect(announcement().textContent).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요. 더 넓게는 찾을 수 없어요.'))
    expect(listBox()).toHaveFocus()
  })

  it('A8 F-4: 넓힌 조회가 실패하면 목록 영역에 포커스하고 W 알림은 없다', async () => {
    const user = await toNearbyEmpty()
    failOnce('get', '/api/places', 'network')
    await user.click(widenButton())
    moveEnd(EMPTY_SPOT, 6000)

    await screen.findByText('장소를 불러오지 못했어요.')
    await waitFor(() => expect(listBox()).toHaveFocus())
    expect(announcement()).toHaveTextContent(/^$/)
  })

  describe('A9 가로채지 않기', () => {
    it('누른 뒤 지도를 끌면 이동이 끝나도 포커스·알림이 없다', async () => {
      const user = await toNearbyEmpty()
      await user.click(widenButton())
      fireEvent.pointerDown(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 130 })
      fireEvent.pointerUp(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 130 })
      moveEnd(JAMSIL, 6000)

      await waitFor(() => expect(cards().length).toBeGreaterThan(0))
      await act(async () => {})
      expect(cards()[0]).not.toHaveFocus()
      expect(announcement()).toHaveTextContent(/^$/)
    })

    it('누른 뒤 키보드로 필터를 바꾸면 넓힌 결과로 포커스를 옮기지 않고 필터 결과만 읽힌다', async () => {
      const user = await toNearbyEmpty()
      await user.click(widenButton())
      const cafe = within(screen.getByRole('group', { name: '업종, 하나만 고를 수 있어요' })).getByRole('button', { name: '카페' })
      cafe.focus()
      await user.keyboard('{Enter}')
      expect(announcement()).toHaveTextContent(/^조건에 맞는 장소가 없어요\.$/)
      moveEnd(JAMSIL, 6000)

      await waitFor(() => expect(cards().length).toBeGreaterThan(0))
      await act(async () => {})
      expect(cafe).toHaveFocus()
      expect(announcement()).toHaveTextContent(/^조건에 맞는 장소가 없어요\.$/)
    })

    it('누른 뒤 지도를 끌지 않고 탭만 해도(6px 이하) 이동이 끝난 뒤 포커스·알림이 없다', async () => {
      const user = await toNearbyEmpty()
      await user.click(widenButton())
      fireEvent.pointerDown(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 100 })
      fireEvent.pointerUp(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 100 })
      moveEnd(JAMSIL, 6000)

      await waitFor(() => expect(cards().length).toBeGreaterThan(0))
      await act(async () => {})
      expect(cards()[0]).not.toHaveFocus()
      expect(announcement()).toHaveTextContent(/^$/)
    })
  })

  it('A10: 두 번 누르면 알림은 한 번이고 마지막 누름의 결과 기준이다', async () => {
    const user = await toNearbyEmpty()
    const seen = recordAnnouncements()
    const held = holdPlacesResponse()
    await user.click(widenButton())
    moveEnd(EMPTY_SPOT, 6000)
    await waitFor(() => expect(held.requested()).toBe(true))
    await user.click(widenButton())
    moveEnd(JAMSIL, 12000)
    held.release()

    await waitFor(() => expect(announcement()).toHaveTextContent(/^지도를 넓혔어요\. 장소 \d+곳$/))
    await act(async () => {})
    expect(seen.filter((text) => text.startsWith('지도를 넓혔어요.'))).toEqual([`지도를 넓혔어요. 장소 ${cards().length}곳`])
    expect(cards()[0]).toHaveFocus()
  })

  it('A11: 처리기가 없으면 버튼이 없고, 등록되면 원인 묶음 아래에 나타난다. 포커스와 알림 글은 그대로다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(within(screen.getByRole('group', { name: '업종, 하나만 고를 수 있어요' })).getByRole('button', { name: '숙소' }))
    await user.click(within(screen.getByRole('group', { name: '동반 조건' })).getByRole('button', { name: '추가 요금 없음' }))
    const group = await screen.findByRole('group', { name: '하나만 끄면 볼 수 있어요' })
    expect(queryWiden()).not.toBeInTheDocument()
    const focused = document.activeElement
    const said = announcement().textContent

    act(() => store().registerZoomer(vi.fn()))

    const button = widenButton()
    expect(group.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(button.closest('.empty-result__more')).not.toBeNull()
    expect(document.activeElement).toBe(focused)
    expect(announcement().textContent).toBe(said)
  })

  it('A12: 반경 50km에서는 radiusClamped가 거짓이어도 버튼이 없다', async () => {
    renderWithQuery(<App />)
    await findList()
    act(() => store().registerZoomer(vi.fn()))
    moveEnd(EMPTY_SPOT, MAX_RADIUS_M)
    await screen.findByRole('heading', { name: NEARBY_EMPTY })
    expect(queryWiden()).not.toBeInTheDocument()
  })

  it('A17(H-6): 처리기가 안에서 바로 이동을 끝내도(동기 idle) 끝남을 놓치지 않고 포커스·알림이 한 번이며 조회는 1건이다', async () => {
    const user = await toNearbyEmpty(() => store().setView({ center: { ...JAMSIL }, radius: 6000, radiusClamped: false }))
    const seen = recordAnnouncements()
    const requests = countPlacesRequests()
    await user.click(widenButton())

    await waitFor(() => expect(announcement()).toHaveTextContent(/^지도를 넓혔어요\. 장소 \d+곳$/))
    await act(async () => {})
    expect(cards()[0]).toHaveFocus()
    expect(seen.filter((text) => text.startsWith('지도를 넓혔어요.'))).toHaveLength(1)
    expect(requests()).toBe(1)
  })

  describe('A18 기다림 지우기', () => {
    it('① 기다리는 중 제보가 켜지면 그 뒤 이동이 끝나도 포커스·알림이 없다', async () => {
      const user = await toNearbyEmpty()
      const res = await postApiAuthProviderLogin('kakao', { code: 'test-code', redirectUri: 'http://localhost/auth/callback' })
      if (res.status !== 200) throw new Error('목업 로그인 실패')
      const { accessToken } = res.data
      act(() => useSession.getState().signIn(accessToken))
      // 제보 진입점은 지도가 준비돼야 눌린다
      act(() => useMapStore.setState({ mapStatus: 'ready' }))
      await user.click(widenButton())
      // 포인터 없이(키보드로) 제보를 켠다. 버튼 밖 누름 지우기와 섞이지 않게 한다
      const entry = within(document.querySelector('.empty-result') as HTMLElement).getByRole('button', { name: '장소 제보' })
      entry.focus()
      await user.keyboard('{Enter}')
      await screen.findByRole('heading', { level: 2, name: '제보할 위치 정하기' })
      const focused = document.activeElement
      moveEnd(JAMSIL, 6000)

      await act(async () => {})
      await waitFor(() => expect(screen.getByTestId('map')).toHaveTextContent(/markers:[1-9]/))
      expect(document.activeElement).toBe(focused)
      expect(announcement()).not.toHaveTextContent('지도를 넓혔어요.')
    })

    it('② 기다리는 중 처리기가 해제·재등록되면 그 뒤 이동이 끝나도 포커스·알림이 없다', async () => {
      const user = await toNearbyEmpty()
      await user.click(widenButton())
      act(() => store().registerZoomer(null))
      act(() => store().registerZoomer(vi.fn()))
      moveEnd(JAMSIL, 6000)

      await waitFor(() => expect(cards().length).toBeGreaterThan(0))
      await act(async () => {})
      expect(cards()[0]).not.toHaveFocus()
      expect(announcement()).toHaveTextContent(/^$/)
    })
  })

  describe('A20~A22 머리 상한 안내 조용히(디자인팀장 결정 (다))', () => {
    const CLAMP_HINT = /^지도 중심에서 50km 안의 장소만 보여요\./

    it('A20 모바일: 넓혀 상한에 닿으면 안내 글은 보이고 role이 없다. 끝난 뒤(F-3) 알림은 W 하나이고 안내는 여전히 역할이 없다', async () => {
      setMobileViewport()
      const user = await toNearbyEmpty()
      const hint = () => document.querySelector('.sheet-head__hint') as HTMLElement
      const held = holdPlacesResponse()
      await user.click(widenButton())
      moveEnd(EMPTY_SPOT, MAX_RADIUS_M, true)
      await waitFor(() => expect(held.requested()).toBe(true))

      expect(hint()).toHaveTextContent(CLAMP_HINT)
      expect(hint()).not.toHaveAttribute('role')
      held.release()
      await waitFor(() => expect(announcement().textContent).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요. 더 넓게는 찾을 수 없어요.'))
      expect(hint()).not.toHaveAttribute('role')
      expect(screen.getAllByRole('status').filter((el) => CLAMP_HINT.test(el.textContent ?? ''))).toHaveLength(0)
    })

    it('A20(H-3) 모바일: 이미 받아 둔 조회 키라 이동이 끝난 렌더에서 바로 끝나도 안내는 역할이 없고 알림은 W 하나다', async () => {
      setMobileViewport()
      const user = await toNearbyEmpty()
      const hint = () => document.querySelector('.sheet-head__hint')
      // 상한 키를 먼저 받아 두고(30초 안이라 다시 조회하지 않음) 원래 자리로 돌아온다
      const first = countPlacesRequests()
      moveEnd(EMPTY_SPOT, MAX_RADIUS_M, true)
      await waitFor(() => expect(hint()).toHaveAttribute('role', 'status'))
      await waitFor(() => expect(document.querySelector('.sheet-head__count')).toHaveTextContent(/ · 0곳$/))
      expect(first()).toBe(1)
      moveEnd(EMPTY_SPOT, 3000)
      await waitFor(() => expect(hint()).toBeNull())
      await waitFor(() => expect(widenButton()).toBeInTheDocument())
      const requests = countPlacesRequests()
      await user.click(widenButton())
      moveEnd(EMPTY_SPOT, MAX_RADIUS_M, true)

      await waitFor(() => expect(announcement().textContent).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요. 더 넓게는 찾을 수 없어요.'))
      expect(requests()).toBe(0)
      expect(hint()).toHaveTextContent(CLAMP_HINT)
      expect(hint()).not.toHaveAttribute('role')
    })

    it('A21 데스크톱: 같은 장면에서 SidebarHeader 안내도 역할이 없다', async () => {
      const user = await toNearbyEmpty()
      const hint = () => document.querySelector('.sidebar__hint') as HTMLElement
      const held = holdPlacesResponse()
      await user.click(widenButton())
      moveEnd(EMPTY_SPOT, MAX_RADIUS_M, true)
      await waitFor(() => expect(held.requested()).toBe(true))

      expect(hint()).toHaveTextContent(CLAMP_HINT)
      expect(hint()).not.toHaveAttribute('role')
      held.release()
      await waitFor(() => expect(announcement().textContent).toBe('지도를 넓혔어요. 조건에 맞는 장소가 없어요. 더 넓게는 찾을 수 없어요.'))
      expect(hint()).not.toHaveAttribute('role')
    })

    it('A22: 가로채기로 기다림이 지워져도 역할 없음이 남고, 안내가 사라진 뒤 넓히기 없이 다시 상한이면 role="status"다', async () => {
      const user = await toNearbyEmpty()
      const hint = () => document.querySelector('.sidebar__hint')
      const held = holdPlacesResponse()
      await user.click(widenButton())
      moveEnd(EMPTY_SPOT, MAX_RADIUS_M, true)
      await waitFor(() => expect(held.requested()).toBe(true))
      expect(hint()).not.toHaveAttribute('role')

      // ① 지도 끌기 신호로 기다림이 지워져도 그대로
      fireEvent.pointerDown(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 100 })
      fireEvent.pointerMove(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 130 })
      fireEvent.pointerUp(mapArea(), { pointerId: 1, isPrimary: true, clientX: 100, clientY: 130 })
      held.release()
      await waitFor(() => expect(screen.getByRole('heading', { name: NEARBY_EMPTY })).toBeInTheDocument())
      await act(async () => {})
      expect(hint()).not.toHaveAttribute('role')
      expect(announcement()).toHaveTextContent(/^$/)

      // ② 안내가 사라진 뒤 넓히기 없이 다시 상한
      moveEnd(EMPTY_SPOT, 3000)
      await waitFor(() => expect(hint()).toBeNull())
      moveEnd(EMPTY_SPOT, MAX_RADIUS_M, true)
      await waitFor(() => expect(hint()).toHaveAttribute('role', 'status'))
    })
  })
})

// ── F-3 보강(설계 v2 8.6, QA 빈칸 G-1·G-3) ──

describe('App F-3 빈 결과 보강(G-1·G-3·경계값)', () => {
  const EMPTY_SPOT = { lat: 35.1, lng: 129.04 }
  const NEARBY_EMPTY = '이 근처에는 조건에 맞는 장소가 없어요.'
  const categoryGroup = () => screen.getByRole('group', { name: '업종, 하나만 고를 수 있어요' })
  const conditionGroup = () => screen.getByRole('group', { name: '동반 조건' })
  const chip = (name: string) => within(categoryGroup()).getByRole('button', { name })
  const condition = (name: string) => within(conditionGroup()).getByRole('button', { name })
  const cards = () => within(screen.getByRole('list', { name: '장소 목록' })).getAllByRole('button')
  const announcement = () => screen.getByTestId('filter-announcement')
  const queryWiden = () => screen.queryByRole('button', { name: '지도 넓게 보기' })
  const moveEnd = (center: { lat: number; lng: number }, radius: number, radiusClamped = false) =>
    act(() => useMapStore.getState().setView({ center: { ...center }, radius, radiusClamped }))

  const VIEWPORTS = [
    { name: '데스크톱', mobile: false, line: '.sidebar__result' },
    { name: '모바일', mobile: true, line: '.sheet-head__result' },
  ]

  it.each(VIEWPORTS)('G-1 $name: 필터를 켠 S-2는 "조건에 맞는 장소가 없어요."를 읽히고 필터를 유지한다', async ({ mobile, line }) => {
    if (mobile) setMobileViewport()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    moveEnd(EMPTY_SPOT, 3000)
    await screen.findByRole('heading', { name: NEARBY_EMPTY })
    // 지도 이동만으로는 읽히지 않는다
    expect(announcement()).toHaveTextContent(/^$/)

    await user.click(chip('카페'))

    await waitFor(() => expect(announcement()).toHaveTextContent(/^조건에 맞는 장소가 없어요\.$/))
    // 필터 전 목록이 0곳이라 S-3이 아니라 S-2 그대로이고 [끄기]는 없다
    expect(screen.getByRole('heading', { name: NEARBY_EMPTY })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: '하나만 끄면 볼 수 있어요' })).not.toBeInTheDocument()
    expect(chip('카페')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '켜진 필터 1개, 필터 초기화' })).toBeEnabled()
    expect(document.querySelector(`${line} .applied-tail`)).toHaveTextContent(/^카페$/)

    // 다른 빈 곳으로 옮겨도 필터는 남는다
    moveEnd({ lat: 35.2, lng: 129.2 }, 3000)
    await act(async () => {})
    expect(chip('카페')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '켜진 필터 1개, 필터 초기화' })).toBeInTheDocument()
  })

  // 애월 묶음에는 공원도 전용 장소도 없다. 필터 하나만 켜도 0곳이고, 그 [끄기]가 마지막 켠 필터를 끈다
  const LAST_FILTERS = [
    { label: '전용만 보기', button: () => condition('전용만 보기') },
    { label: '공원', button: () => chip('공원') },
  ]

  describe.each(VIEWPORTS)('G-3 $name: 마지막 켠 필터를 [끄기]', ({ mobile, line }) => {
    it.each(LAST_FILTERS)('$label: "장소 N곳"을 읽히고 수 배지·머리 [필터 초기화]·꼬리가 사라진다', async ({ label, button }) => {
      if (mobile) setMobileViewport()
      const user = userEvent.setup()
      renderWithQuery(<App />)
      await findList()
      moveEnd(AEWOL, 3000)
      await waitFor(() => expect(screen.getByText('테스트 장소 21')).toBeInTheDocument())
      const total = cards().length

      await user.click(button())
      const relax = await screen.findByRole('button', { name: `${label} 끄기, ${total}곳` })
      expect(announcement()).toHaveTextContent(/^조건에 맞는 장소가 없어요\.$/)
      expect(screen.getByRole('button', { name: '켜진 필터 1개, 필터 초기화' })).toBeInTheDocument()
      expect(document.querySelector(`${line} .applied-tail`)).toHaveTextContent(label)

      await user.click(relax)

      await waitFor(() => expect(announcement()).toHaveTextContent(new RegExp(`^장소 ${total}곳$`)))
      expect(button()).toHaveAttribute('aria-pressed', 'false')
      expect(screen.queryByRole('button', { name: /필터 초기화/ })).not.toBeInTheDocument()
      expect(document.querySelector(`${line} .applied-tail`)).toBeNull()
      expect(cards()).toHaveLength(total)
      expect(cards()[0]).toHaveFocus()
    })
  })

  async function toNearbyEmptyWithZoomer() {
    renderWithQuery(<App />)
    await findList()
    act(() => useMapStore.getState().registerZoomer(vi.fn()))
    moveEnd(EMPTY_SPOT, 3000)
    await screen.findByRole('heading', { name: NEARBY_EMPTY })
    expect(queryWiden()).toBeInTheDocument()
  }

  it.each([
    { radius: 49_000, clamped: false, shown: true },
    { radius: 49_000, clamped: true, shown: false },
    { radius: 49_900, clamped: false, shown: true },
    { radius: 49_900, clamped: true, shown: false },
    { radius: 50_000, clamped: false, shown: false },
    { radius: 50_000, clamped: true, shown: false },
  ])('경계: 조회 반경 $radius m, radiusClamped $clamped 이면 넓히기 버튼 표시는 $shown', async ({ radius, clamped, shown }) => {
    await toNearbyEmptyWithZoomer()
    moveEnd(EMPTY_SPOT, radius, clamped)
    expect(queryWiden() !== null).toBe(shown)
  })

  // 조회 반경은 1km 단위로 올려 정한다. 화면상 49km를 넘으면 조회 반경이 상한(50km)이 되어 radiusClamped가 거짓이어도 막힌다
  it.each([
    { screenM: 48_500, radius: 49_000, clamped: false, shown: true },
    { screenM: 49_900, radius: 50_000, clamped: false, shown: false },
    { screenM: 50_100, radius: 50_000, clamped: true, shown: false },
  ])('경계: 지도 화면 거리 $screenM m(viewRadius)이면 넓히기 버튼 표시는 $shown', async ({ screenM, radius, clamped, shown }) => {
    const northEast = { lat: EMPTY_SPOT.lat + (screenM / 6_371_000) * (180 / Math.PI), lng: EMPTY_SPOT.lng }
    const view = viewRadius(EMPTY_SPOT, northEast)
    expect(view).toEqual({ radius, clamped })
    await toNearbyEmptyWithZoomer()
    moveEnd(EMPTY_SPOT, view.radius, view.clamped)
    expect(queryWiden() !== null).toBe(shown)
  })

  it('모바일 jsdom 회귀 가드(실제 화면 경로 없음): 상세가 열린 채 [끄기]하면 상세가 닫히고 첫 카드에 포커스한다', async () => {
    setMobileViewport()
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(chip('숙소'))
    await user.click(condition('추가 요금 없음'))
    await screen.findByRole('group', { name: '하나만 끄면 볼 수 있어요' })
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    await screen.findByRole('region', { name: '장소 상세' })

    await user.click(screen.getByRole('button', { name: '추가 요금 없음 끄기, 2곳' }))

    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.getByTestId('map')).toHaveAttribute('data-selected', '')
    expect(chip('숙소')).toHaveAttribute('aria-pressed', 'true')
    expect(cards()).toHaveLength(2)
    expect(cards()[0]).toHaveFocus()
  })
})

// F-X R-1·R-3(dev-lead 결정 4절 X1~X4·M1): 최소 반경에서 넓혀 조회 키가 그대로인 경우와 모바일 F-1 바깥 스크롤
describe('App [지도 넓게 보기] 최소 반경 끝남·모바일 F-1 스크롤(F-X)', () => {
  const EMPTY_SPOT = { lat: 35.1, lng: 129.04 }
  const NEARBY_EMPTY = '이 근처에는 조건에 맞는 장소가 없어요.'
  const W2 = '지도를 넓혔어요. 조건에 맞는 장소가 없어요.'
  const announcement = () => screen.getByTestId('filter-announcement')
  const widenButton = () => screen.getByRole('button', { name: '지도 넓게 보기' })
  const cards = () => within(screen.getByRole('list', { name: '장소 목록' })).getAllByRole('button')
  const store = () => useMapStore.getState()
  const moveEnd = (center: { lat: number; lng: number }, radius: number) =>
    act(() => store().setView({ center: { ...center }, radius, radiusClamped: false }))
  /** 조회 키가 같은 idle: 지도는 보이는 중심만 새 객체로 바꾼다(KakaoMap handleIdle) */
  const sameKeyIdle = () => act(() => store().setFocusCenter({ ...store().focusCenter }))

  function countPlacesRequests() {
    let count = 0
    const listener = ({ request }: { request: Request }) => {
      if (new URL(request.url).pathname === '/api/places') count += 1
    }
    server.events.on('request:start', listener)
    onTestFinished(() => server.events.removeListener('request:start', listener))
    return () => count
  }

  function recordWiden() {
    const seen: string[] = []
    const observer = new MutationObserver(() => {
      const text = announcement().textContent ?? ''
      if (text.startsWith('지도를 넓혔어요.')) seen.push(text)
    })
    observer.observe(announcement(), { childList: true, characterData: true, subtree: true })
    onTestFinished(() => observer.disconnect())
    return seen
  }

  async function toNearbyEmpty() {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    act(() => store().registerZoomer(vi.fn()))
    moveEnd(EMPTY_SPOT, 3000)
    await screen.findByRole('heading', { name: NEARBY_EMPTY })
    return user
  }

  it('X1: 반경 3000에서 넓혀 조회 키가 그대로면(보이는 중심만 바뀜) W-2가 한 번, 포커스는 같은 [지도 넓게 보기], 요청 0건', async () => {
    const user = await toNearbyEmpty()
    const seen = recordWiden()
    const requests = countPlacesRequests()
    const button = widenButton()
    await user.click(button)
    sameKeyIdle()

    await waitFor(() => expect(announcement().textContent).toBe(W2))
    await act(async () => {})
    expect(seen).toEqual([W2])
    expect(widenButton()).toBe(button)
    expect(button).toHaveFocus()
    expect(requests()).toBe(0)
  })

  it('X2: X1 뒤 넓히기 없이 다른 조회(창 크기 변화 등)가 와도 넓히기 알림이 다시 나오지 않고 첫 카드로 가지 않는다', async () => {
    const user = await toNearbyEmpty()
    await user.click(widenButton())
    sameKeyIdle()
    await waitFor(() => expect(announcement().textContent).toBe(W2))
    const seen = recordWiden()

    moveEnd(JAMSIL, 6000)
    await waitFor(() => expect(cards().length).toBeGreaterThan(0))
    await act(async () => {})
    expect(seen).toEqual([])
    expect(cards()[0]).not.toHaveFocus()
  })

  it('X3: 반경 6000에서는 보이는 중심만 바뀌어도 끝나지 않고, 반경이 커진 조회가 끝나면 그때 한 번 읽힌다', async () => {
    const user = await toNearbyEmpty()
    moveEnd(EMPTY_SPOT, 6000)
    await waitFor(() => expect(document.querySelector('.sidebar__count')).toHaveTextContent(/ · 0곳$/))
    const seen = recordWiden()
    await user.click(widenButton())
    sameKeyIdle()
    await act(async () => {})
    expect(seen).toEqual([])

    moveEnd(EMPTY_SPOT, 12000)
    await waitFor(() => expect(announcement().textContent).toBe(W2))
    await act(async () => {})
    expect(seen).toEqual([W2])
  })

  it('X4: 반경 3000에서 넓혀 반경이 커지면(보이는 중심도 함께) 응답을 붙잡은 동안은 알림이 없고 놓은 뒤 한 번이다', async () => {
    const user = await toNearbyEmpty()
    const seen = recordWiden()
    const held = holdPlacesResponse()
    await user.click(widenButton())
    act(() => store().setView({ center: { ...EMPTY_SPOT }, radius: 6000, radiusClamped: false, focusCenter: { ...EMPTY_SPOT } }))
    await waitFor(() => expect(held.requested()).toBe(true))
    await act(async () => {})
    expect(seen).toEqual([])

    held.release()
    await waitFor(() => expect(announcement().textContent).toBe(W2))
    await act(async () => {})
    expect(seen).toEqual([W2])
  })

  it('M1(R-3): 모바일 올림에서 시트 본문을 내린 뒤 넓혀 1곳 이상이면 시트 본문이 맨 위로 오고 첫 카드에 포커스한다', async () => {
    setMobileViewport()
    const user = await toNearbyEmpty()
    screen.getByRole('button', { name: /높이 조절/ }).focus()
    await user.keyboard('{ArrowUp}')
    expect(document.querySelector('.sheet')?.getAttribute('data-sheet-stop')).toBe('full')
    const body = screen.getByTestId('panel-scroll')
    body.scrollTop = 200

    await user.click(widenButton())
    moveEnd(JAMSIL, 6000)

    await waitFor(() => expect(announcement()).toHaveTextContent(/^지도를 넓혔어요\. 장소 \d+곳$/))
    expect(body.scrollTop).toBe(0)
    expect(cards()[0]).toHaveFocus()
  })
})

// F-X R-2(디자인팀장 결정 12-29): 지도 이동 뒤 조회 중(이전 결과를 보이는 동안)에는 [끄기]를 같은 요소로 두고 곳 수만 뺀다
describe('App [끄기] 조회 중 곳 수 감춤(F-X R-2)', () => {
  const EMPTY_SPOT = { lat: 35.1, lng: 129.04 }
  const relaxGroup = () => screen.getByRole('group', { name: '하나만 끄면 볼 수 있어요' })
  const store = () => useMapStore.getState()

  async function toZeroWithOptions() {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await findList()
    await user.click(within(screen.getByRole('group', { name: '업종, 하나만 고를 수 있어요' })).getByRole('button', { name: '숙소' }))
    await user.click(within(screen.getByRole('group', { name: '동반 조건' })).getByRole('button', { name: '추가 요금 없음' }))
    await screen.findByRole('group', { name: '하나만 끄면 볼 수 있어요' })
    return user
  }

  it('응답을 붙잡은 동안 [끄기]는 같은 요소로 남아 누를 수 있고 "곳"과 읽는 이름의 곳 수가 없다. 새 지역이 0곳·후보 없음이면 묶음 없는 화면으로 바뀐다', async () => {
    await toZeroWithOptions()
    act(() => store().registerZoomer(vi.fn()))
    const fee = within(relaxGroup()).getByRole('button', { name: '추가 요금 없음 끄기, 2곳' })
    const widen = screen.getByRole('button', { name: '지도 넓게 보기' })
    const announced = screen.getByTestId('filter-announcement').textContent
    const held = holdPlacesResponse()
    act(() => store().setView({ center: { ...EMPTY_SPOT }, radius: 3000, radiusClamped: false }))
    await waitFor(() => expect(held.requested()).toBe(true))

    expect(within(relaxGroup()).getByRole('button', { name: '추가 요금 없음 끄기' })).toBe(fee)
    expect(within(relaxGroup()).getByRole('button', { name: '숙소 끄기' })).toBeEnabled()
    expect(relaxGroup()).not.toHaveTextContent('곳')
    expect(relaxGroup().querySelector('.relax-button__count')).toBeNull()
    expect(fee).not.toHaveAttribute('aria-disabled')
    expect(screen.getByRole('button', { name: '지도 넓게 보기' })).toBe(widen)
    expect(screen.getByTestId('filter-announcement').textContent).toBe(announced)

    held.release()
    await screen.findByRole('heading', { name: '이 근처에는 조건에 맞는 장소가 없어요.' })
    expect(screen.queryByRole('group', { name: '하나만 끄면 볼 수 있어요' })).not.toBeInTheDocument()
  })

  it('응답이 오면 새 결과로 다시 판정해 곳 수가 돌아온다', async () => {
    await toZeroWithOptions()
    const held = holdPlacesResponse()
    act(() => store().setView({ center: { ...store().center }, radius: 4000, radiusClamped: false }))
    await waitFor(() => expect(held.requested()).toBe(true))
    expect(within(relaxGroup()).getByRole('button', { name: '추가 요금 없음 끄기' })).toBeInTheDocument()

    held.release()
    await waitFor(() => expect(within(relaxGroup()).getByRole('button', { name: /^추가 요금 없음 끄기, \d+곳$/ })).toBeInTheDocument())
    expect(relaxGroup().querySelector('.relax-button__count')).toHaveTextContent(/^· \d+곳$/)
  })
})
