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
    expect(screen.getByRole('heading', { name: '이 근처에는 조건에 맞는 장소가 없어요.' })).toBeInTheDocument()
    expect(screen.getByText('지도를 옮겨 보세요.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '필터 초기화' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    // [지도 넓게 보기]는 넓힐 수 있을 때(onWiden이 있을 때)만 보인다
    expect(screen.queryByRole('button', { name: '지도 넓게 보기' })).not.toBeInTheDocument()
  })

  it('필터가 없는 0곳에 넓히기를 넘기면 [지도 넓게 보기]가 주 버튼으로 보인다', () => {
    renderList({ places: [], filtersActive: false, emptyResult: { options: [], nearbyEmpty: true, onRelax: vi.fn(), onWiden: vi.fn() } })
    expect(screen.getByRole('button', { name: '지도 넓게 보기' })).toHaveClass('empty-result__primary')
  })

  it('장소가 있으면 목록을 보여준다', () => {
    renderList({ places: TEST_PLACES.slice(0, 3), filtersActive: true })
    expect(screen.getByRole('list', { name: '장소 목록' }).children).toHaveLength(3)
  })
})

const base = {
  places: [],
  isPending: false,
  isError: false,
  onRetry: vi.fn(),
  selectedPlaceId: null,
  onSelect: vi.fn(),
  filtersActive: false,
  onResetFilters: vi.fn(),
}

describe('PlaceList 빈 목록 slot(emptyAction)', () => {
  it('slot이 없으면 안내(제목·설명)만 그린다', () => {
    const { container } = render(<PlaceList {...base} />)
    const box = container.querySelector('section.empty-result') as HTMLElement
    expect(container.children).toHaveLength(1)
    expect(container.firstElementChild).toBe(box)
    expect(screen.getByRole('heading', { name: '이 근처에는 조건에 맞는 장소가 없어요.' })).toBeInTheDocument()
    expect(screen.getByText('지도를 옮겨 보세요.')).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('slot을 주면 안내 아래에 그린다', () => {
    render(<PlaceList {...base} emptyAction={<button type="button">장소 제보</button>} />)
    expect(screen.getByRole('heading', { name: '이 근처에는 조건에 맞는 장소가 없어요.' })).toBeInTheDocument()
    expect(screen.getByText('지도를 옮겨 보세요.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '장소 제보' })).toBeInTheDocument()
  })

  it('목록이 있거나 불러오는 중·오류면 slot을 그리지 않는다', () => {
    const action = <button type="button">장소 제보</button>
    const { rerender } = render(<PlaceList {...base} isPending emptyAction={action} />)
    expect(screen.queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
    rerender(<PlaceList {...base} isError emptyAction={action} />)
    expect(screen.queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
  })

  it('필터 결과 0곳이면 slot을 필터 초기화 버튼 아래(마지막 줄)에 그린다', () => {
    const { container } = render(<PlaceList {...base} filtersActive emptyAction={<button type="button">장소 제보</button>} />)
    expect(screen.getByRole('button', { name: '필터 초기화' })).toBeInTheDocument()
    const more = container.querySelector('.empty-result')?.lastElementChild as HTMLElement
    expect(more).toHaveClass('empty-result__more')
    expect(more.lastElementChild).toHaveAccessibleName('장소 제보')
  })
})

describe('PlaceList 선택 처리(A3)', () => {
  const places = TEST_PLACES.slice(0, 3)
  const ui = (onSelect: (id: number) => void, selectedPlaceId: number | null) => (
    <PlaceList {...base} places={places} onSelect={onSelect} selectedPlaceId={selectedPlaceId} />
  )

  it('부모가 새 onSelect로 다시 렌더해도 카드를 누르면 최신 onSelect가 불린다', async () => {
    const first = vi.fn()
    const latest = vi.fn()
    const { rerender } = render(ui(first, null))
    rerender(ui(latest, null))

    await userEvent.click(screen.getByRole('button', { name: new RegExp(places[1].name) }))
    expect(latest).toHaveBeenCalledTimes(1)
    expect(latest).toHaveBeenCalledWith(places[1].id)
    expect(first).not.toHaveBeenCalled()
  })

  it('선택한 카드에만 aria-current가 붙고, 선택이 바뀌면 따라 바뀐다', () => {
    const onSelect = vi.fn()
    const current = () =>
      screen
        .getAllByRole('button')
        .filter((card) => card.hasAttribute('aria-current'))
        .map((card) => card.getAttribute('data-place-id'))
    const { rerender } = render(ui(onSelect, places[0].id))
    expect(current()).toEqual([String(places[0].id)])
    rerender(ui(onSelect, places[2].id))
    expect(current()).toEqual([String(places[2].id)])
    rerender(ui(onSelect, null))
    expect(current()).toEqual([])
  })
})

describe('PlaceList 목록 끝 slot(listEnd, C1b)', () => {
  const places = TEST_PLACES.slice(0, 2)
  const end = <button type="button">장소 제보</button>

  it('장소가 있으면 <ul> 바로 뒤(목록 밖)에 그린다. 카드 선택자 ul > li button에는 들지 않는다(M-5)', () => {
    const { container } = render(<PlaceList {...base} places={places} listEnd={end} />)
    const list = screen.getByRole('list', { name: '장소 목록' })
    expect(list.nextElementSibling).toHaveAccessibleName('장소 제보')
    expect(list).not.toContainElement(screen.getByRole('button', { name: '장소 제보' }))
    expect(container.querySelectorAll('ul.place-list[aria-label="장소 목록"] > li button')).toHaveLength(places.length)
  })

  it('빈 목록·불러오는 중·오류에서는 그리지 않는다. 빈 목록은 emptyAction이 맡는다', () => {
    const { rerender } = render(<PlaceList {...base} listEnd={end} />)
    expect(screen.queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
    rerender(<PlaceList {...base} isPending listEnd={end} />)
    expect(screen.queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
    rerender(<PlaceList {...base} isError listEnd={end} />)
    expect(screen.queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
  })

  it('listEnd가 없으면 목록 DOM은 <ul> 하나 그대로다', () => {
    const { container } = render(<PlaceList {...base} places={places} />)
    expect(container.children).toHaveLength(1)
    expect(container.firstElementChild?.tagName).toBe('UL')
  })
})
