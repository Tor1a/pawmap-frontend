import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import App from './App'
import { renderWithQuery } from './test/render'

// 카카오맵 SDK는 jsdom에서 로드할 수 없으므로 마커 대신 전달된 장소 수만 보여준다.
vi.mock('./features/map/KakaoMap', () => ({
  KakaoMap: ({ places }: { places: unknown[] }) => <div data-testid="map">markers:{places.length}</div>,
}))

async function findList() {
  return screen.findByRole('list', { name: '장소 목록' })
}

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
})
