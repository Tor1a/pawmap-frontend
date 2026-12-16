import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PlaceFilterBar } from './PlaceFilterBar'
import { EMPTY_PLACE_FILTERS, type PlaceFilters } from './usePlaceFilters'

function renderBar(filters: PlaceFilters, activeCount: number) {
  return render(
    <PlaceFilterBar filters={filters} activeCount={activeCount} onToggleCategory={vi.fn()} onToggle={vi.fn()} onReset={vi.fn()}>
      <div data-testid="pet-type">반려동물</div>
    </PlaceFilterBar>,
  )
}

describe('PlaceFilterBar', () => {
  it('업종 칩은 짧은 이름(관광·문화)으로 명세 순서대로 보인다', () => {
    renderBar(EMPTY_PLACE_FILTERS, 0)
    const group = screen.getByRole('group', { name: '업종, 하나만 고를 수 있어요' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['카페', '식당', '숙소', '공원', '관광', '문화'])
  })

  it('조건 칩은 숨은 설명(F-05~F-07)을 가리킨다', () => {
    renderBar(EMPTY_PLACE_FILTERS, 0)
    const group = screen.getByRole('group', { name: '동반 조건' })
    expect(within(group).getByRole('button', { name: '대형견 가능' })).toHaveAccessibleDescription(
      '25kg 이상 대형견이 들어갈 수 있는 곳만 보여요. 조건이 붙은 곳도 함께 보여요.',
    )
    expect(within(group).getByRole('button', { name: '추가 요금 없음' })).toHaveAccessibleDescription(
      '반려동물 추가 요금이 없다고 확인된 곳만 보여요. 요금을 확인하지 못한 곳은 빠져요.',
    )
    expect(within(group).getByRole('button', { name: '전용만 보기' })).toHaveAccessibleDescription('반려동물 전용 장소만 보여요.')
  })

  it('켠 칩에는 ✓가 붙지만 접근성 이름은 그대로다', () => {
    renderBar({ ...EMPTY_PLACE_FILTERS, category: 'CAFE', largeDogOk: true }, 2)
    const cafe = screen.getByRole('button', { name: '카페' })
    expect(cafe).toHaveAttribute('aria-pressed', 'true')
    expect(cafe.querySelector('[aria-hidden="true"]')).toHaveTextContent('✓')
    expect(screen.getByRole('button', { name: '식당' }).querySelector('[aria-hidden="true"]')).toBeNull()
    expect(screen.getByRole('button', { name: '대형견 가능' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('반려동물 필터는 조건 칩 뒤 같은 스크롤 영역에 있고, 초기화 버튼은 그 영역 밖에 있다', () => {
    const { container } = renderBar({ ...EMPTY_PLACE_FILTERS, noExtraFee: true }, 1)
    const scroller = container.querySelector('.filter-bar__scroll')!
    expect(scroller).toContainElement(screen.getByRole('group', { name: '동반 조건' }))
    expect(scroller).toContainElement(screen.getByTestId('pet-type'))
    expect(scroller).not.toContainElement(screen.getByRole('button', { name: /필터 초기화/ }))
  })

  it('필터가 켜졌을 때만 수 배지와 초기화 버튼(F-10 이름)이 보인다', () => {
    const { rerender } = renderBar(EMPTY_PLACE_FILTERS, 0)
    expect(screen.queryByRole('button', { name: /필터 초기화/ })).not.toBeInTheDocument()

    rerender(
      <PlaceFilterBar
        filters={{ ...EMPTY_PLACE_FILTERS, category: 'PARK', dedicatedOnly: true, petType: 'DOG' }}
        activeCount={3}
        onToggleCategory={vi.fn()}
        onToggle={vi.fn()}
        onReset={vi.fn()}
      />,
    )
    const reset = screen.getByRole('button', { name: '켜진 필터 3개, 필터 초기화' })
    expect(reset.querySelector('.filter-reset__count')).toHaveTextContent('3')
    expect(reset).toHaveTextContent('필터 초기화')
  })
})
