import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { PlaceList } from './PlaceList'

const base = { places: [], isPending: false, isError: false, onRetry: vi.fn(), selectedPlaceId: null, onSelect: vi.fn() }

describe('PlaceList 빈 목록 slot(emptyAction)', () => {
  it('slot이 없으면 안내 한 줄만 그린다(지금과 같은 DOM)', () => {
    const { container } = render(<PlaceList {...base} />)
    expect(container.innerHTML).toBe('<p class="list-message">이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.</p>')
  })

  it('slot을 주면 안내 아래에 그린다', () => {
    render(<PlaceList {...base} emptyAction={<button type="button">장소 제보</button>} />)
    expect(screen.getByText('이 근처에는 조건에 맞는 장소가 없어요. 지도를 옮겨 보세요.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '장소 제보' })).toBeInTheDocument()
  })

  it('목록이 있거나 불러오는 중·오류면 slot을 그리지 않는다', () => {
    const action = <button type="button">장소 제보</button>
    const { rerender } = render(<PlaceList {...base} isPending emptyAction={action} />)
    expect(screen.queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
    rerender(<PlaceList {...base} isError emptyAction={action} />)
    expect(screen.queryByRole('button', { name: '장소 제보' })).not.toBeInTheDocument()
  })
})
