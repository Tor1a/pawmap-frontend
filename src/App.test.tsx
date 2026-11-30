import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { server } from './shared/api/mocks/server'
import { stubGeolocation } from './test/geolocation'
import { renderWithQuery } from './test/render'

// 카카오맵 SDK는 jsdom에서 로드할 수 없으므로 마커 대신 전달된 장소 수만 보여준다.
vi.mock('./features/map/KakaoMap', () => ({
  KakaoMap: ({ places }: { places: unknown[] }) => <div data-testid="map">markers:{places.length}</div>,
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
    expect(screen.queryByText('덕수궁 돌담 산책로')).not.toBeInTheDocument()
  })

  it('목록에서 장소를 고르면 상세를 보여주고 닫을 수 있다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    const list = await findList()

    await user.click(within(list).getByRole('button', { name: /고양이 서재 카페/ }))

    const detail = await screen.findByRole('region', { name: '장소 상세' })
    expect(await within(detail).findByRole('heading', { name: '고양이 서재 카페' })).toBeInTheDocument()
    expect(within(detail).getByText('고양이')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '상세 닫기' }))
    expect(screen.queryByRole('region', { name: '장소 상세' })).not.toBeInTheDocument()
  })

  it('위치 응답을 기다리는 동안 장소를 고르면 늦게 온 위치로 지도를 옮기지 않는다', async () => {
    const geo = stubGeolocation()
    try {
      const user = userEvent.setup()
      renderWithQuery(<App />)
      const list = await findList()
      const before = useMapStore.getState().center

      await user.click(within(list).getByRole('button', { name: /고양이 서재 카페/ }))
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
    expect(screen.queryByText('덕수궁 돌담 산책로')).not.toBeInTheDocument()
    expect(screen.getByTestId('map')).toHaveTextContent('markers:0')
    expect(screen.getByText('주변 장소를 찾는 중…')).toBeInTheDocument()

    gate.release()
    await waitFor(() => expect(screen.getByTestId('map')).toHaveTextContent('markers:5'))
  })

  it('필터가 같으면 지도를 옮겨 다시 조회하는 동안 이전 결과를 유지한다', async () => {
    renderWithQuery(<App />)
    await findList()

    const gate = holdPlacesResponse()
    act(() => useMapStore.getState().setCenter(SEOCHON))
    await waitFor(() => expect(gate.requested()).toBe(true))
    expect(screen.getByTestId('map')).toHaveTextContent('markers:9')
    expect(cardNames()[0]).toContain('멍냥 브런치 카페')

    gate.release()
    await waitFor(() => expect(cardNames()[0]).toContain('서촌 냥이 게스트하우스'))
  })
})
