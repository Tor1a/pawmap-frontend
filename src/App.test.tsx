import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { server } from './test/server'
import { stubGeolocation } from './test/geolocation'
import { renderWithQuery } from './test/render'

// 카카오맵 SDK는 jsdom에서 로드할 수 없으므로 전달된 장소 수와 마커 선택용 버튼만 보여준다.
vi.mock('./features/map/KakaoMap', () => ({
  KakaoMap: ({ places, onSelectPlace }: { places: unknown[]; onSelectPlace: (id: number) => void }) => (
    <div>
      <div data-testid="map">markers:{places.length}</div>
      <button type="button" onClick={() => onSelectPlace(7)}>
        지도 마커 선택
      </button>
    </div>
  ),
}))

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
    const evidence = within(detail).getByRole('region', { name: '동반 근거' })
    expect(within(evidence).getByText('출처: 테스트 출처 KTO')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
  })

  it('후보를 고르면 지도 중심이 옮겨지고 상세가 닫힌다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()
    await user.click(within(list).getByRole('button', { name: /테스트 장소 04/ }))
    await screen.findByRole('region', { name: '장소 상세' })

    await user.type(screen.getByRole('combobox'), '명동')
    await user.click(await screen.findByRole('option', { name: /^지역\s*서울 중구 명동$/ }))

    expect(useMapStore.getState().center).toEqual({ lat: 37.5636, lng: 126.9826 })
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
    expect(screen.getByText('서울 중구 명동 주변')).toBeInTheDocument()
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
      expect(screen.getByText('서울 중구 명동 주변')).toBeInTheDocument()

      act(() => useMapStore.getState().markDragged())

      expect(screen.getByText('지도에서 보고 있는 위치 주변')).toBeInTheDocument()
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

    expect(screen.getByText('서울 중구 명동 주변')).toBeInTheDocument()
  })

  it('필터를 바꾸면 열려 있던 상세를 닫고, 같은 필터를 다시 누르면 유지한다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()
    await user.click(within(list).getByRole('button', { name: /테스트 장소 02/ }))
    expect(await screen.findByRole('heading', { name: '테스트 장소 02' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '전체' }))
    expect(screen.getByRole('region', { name: '장소 상세' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '고양이' }))
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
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
      expect(screen.getByText('지도에서 보고 있는 위치 주변')).toBeInTheDocument()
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
    expect(screen.getByText('주변 장소를 찾는 중…')).toBeInTheDocument()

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

      expect(screen.getByText('지도에서 보고 있는 위치 주변')).toBeInTheDocument()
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
  let notifyResize: () => void = () => {}

  // jsdom은 레이아웃을 계산하지 않으므로, 목록 영역과 카드 위치를 스크롤 값에 맞춰 흉내 낸다.
  beforeEach(() => {
    listHeight = 300
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notifyResize = callback
        }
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

  function expectSelectedCardVisible(name: RegExp) {
    const card = within(screen.getByRole('list', { name: '장소 목록' })).getByRole('button', { name })
    expect(card).toHaveAttribute('aria-current', 'true')
    const { top, bottom } = card.getBoundingClientRect()
    expect(top).toBeGreaterThanOrEqual(0)
    expect(bottom).toBeLessThanOrEqual(listHeight)
  }

  it('본문 전체가 스크롤되는 화면(모바일)에서는 고를 때마다 맨 위로 옮긴다', async () => {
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

  it('목록만 스크롤되는 화면(PC)에서는 목록 순서가 그대로여도 고른 카드가 보인다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()
    const scroller = screen.getByTestId('list-scroll')

    // 목록 맨 아래 카드
    scroller.scrollTop = 9 * CARD_HEIGHT - listHeight
    const last = within(list).getByRole('button', { name: /테스트 장소 09/ })
    await user.click(last)
    expectSelectedCardVisible(/테스트 장소 09/)

    // 스크롤을 옮긴 뒤 같은 카드를 다시 고른 경우
    scroller.scrollTop = 0
    await user.click(last)
    expectSelectedCardVisible(/테스트 장소 09/)

    // 화면 밖 카드를 마커로 고른 경우 (테스트 장소 07은 세 번째 카드)
    scroller.scrollTop = 9 * CARD_HEIGHT - listHeight
    await user.click(screen.getByRole('button', { name: '지도 마커 선택' }))
    expectSelectedCardVisible(/테스트 장소 07/)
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

  it('재조회로 순서가 바뀌거나 상세가 커져 목록이 줄어도 고른 카드가 보인다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()
    const scroller = screen.getByTestId('list-scroll')
    scroller.scrollTop = 9 * CARD_HEIGHT - listHeight
    await user.click(within(list).getByRole('button', { name: /테스트 장소 09/ }))

    listHeight = 180
    act(() => notifyResize())
    expectSelectedCardVisible(/테스트 장소 09/)

    act(() => useMapStore.getState().setCenter(SEOCHON))
    await waitFor(() => expect(cardNames()[0]).toContain('테스트 장소 09'))
    expectSelectedCardVisible(/테스트 장소 09/)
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

  it('반경이 상한에 걸리면 안내 문구를 보여준다', async () => {
    renderWithQuery(<App />)
    await findList()
    const notice = '지도 중심에서 50km 안의 장소만 보여줘요. 지도를 확대해 보세요.'
    expect(screen.queryByText(notice)).not.toBeInTheDocument()

    act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 50_000, radiusClamped: true }))
    expect(screen.getByText(notice)).toBeInTheDocument()

    act(() => useMapStore.getState().setView({ center: SEOCHON, radius: 20_000, radiusClamped: false }))
    expect(screen.queryByText(notice)).not.toBeInTheDocument()
  })
})
