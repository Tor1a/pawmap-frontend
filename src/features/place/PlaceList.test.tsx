import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TEST_PLACES } from '../../test/fixtures/places'
import { PlaceList } from './PlaceList'

type Props = Parameters<typeof PlaceList>[0]

function renderList(props: Partial<Props>) {
  const onRetry = vi.fn()
  const onResetFilters = vi.fn()
  render(
    <PlaceList
      places={undefined}
      isPending={false}
      isError={false}
      onRetry={onRetry}
      selectedPlaceId={null}
      onSelect={vi.fn()}
      filtersActive={false}
      onResetFilters={onResetFilters}
      {...props}
    />,
  )
  return { onRetry, onResetFilters }
}

describe('PlaceList 상태', () => {
  it.each([
    [true, '조건에 맞는 장소를 찾는 중…'],
    [false, '주변 장소를 찾는 중…'],
  ])('조회 중(필터 %s): %s', (filtersActive, text) => {
    renderList({ isPending: true, filtersActive })
    expect(screen.getByRole('status')).toHaveTextContent(text)
  })

  it.each([
    [true, '켠 필터는 그대로 있어요. 잠시 뒤 다시 시도해 주세요.'],
    [false, '잠시 뒤 다시 시도해 주세요.'],
  ])('조회 실패(필터 %s): 오류 안내와 다시 시도', async (filtersActive, hint) => {
    const { onRetry } = renderList({ isError: true, filtersActive })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('장소를 불러오지 못했어요.')
    expect(alert).toHaveTextContent(hint)
    if (!filtersActive) expect(alert).not.toHaveTextContent('켠 필터')

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('필터를 켰는데 0곳이면 오류가 아닌 빈 상태 안내와 필터 초기화를 보여준다(AC-0-1)', async () => {
    const { onResetFilters } = renderList({ places: [], filtersActive: true })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('조건에 맞는 장소가 없어요.')).toBeInTheDocument()
    expect(screen.getByText(/^지금 보는 지역에는 켠 필터를 모두 만족하는 곳이 없어요/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '필터 초기화' }))
    expect(onResetFilters).toHaveBeenCalledTimes(1)
  })

  it('필터를 켰고 반경 상한에 걸린 채 0곳이면 상한 거리를 함께 알린다', () => {
    renderList({ places: [], filtersActive: true, clampedKm: 50 })
    expect(screen.getByText('조건에 맞는 장소가 없어요.')).toBeInTheDocument()
    expect(screen.getByText(/^지도 중심 50km 안에는 켠 필터를 모두 만족하는 곳이 없어요/)).toBeInTheDocument()
    expect(screen.queryByText(/지금 보는 지역에는/)).not.toBeInTheDocument()
  })

  it('필터가 없는데 0곳이면 지금 문구만 보이고 초기화 버튼은 없다', () => {
    renderList({ places: [], filtersActive: false, clampedKm: 50 })
    expect(screen.getByText('이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '필터 초기화' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('장소가 있으면 목록을 보여준다', () => {
    renderList({ places: TEST_PLACES.slice(0, 3), filtersActive: true })
    expect(screen.getByRole('list', { name: '장소 목록' }).children).toHaveLength(3)
  })
})
