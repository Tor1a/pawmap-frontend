import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { PlaceCard } from './PlaceCard'
import { PLACE_DEFAULTS } from '../../test/fixtures/places'

const PLACE: Place = {
  id: 1,
  name: '테스트 장소',
  category: 'CAFE',
  lat: 37.5,
  lng: 127.0,
  allowedPets: ['DOG'],
  petDedicated: false, ...PLACE_DEFAULTS,
  petPolicies: [],
}

describe('PlaceCard', () => {
  it('반려동물 전용 장소에만 전용 배지를 붙인다', () => {
    const { rerender } = render(<PlaceCard place={PLACE} selected={false} onSelect={vi.fn()} />)
    expect(screen.queryByText('반려동물 전용')).not.toBeInTheDocument()

    rerender(<PlaceCard place={{ ...PLACE, petDedicated: true }} selected={false} onSelect={vi.fn()} />)
    expect(screen.getByText('반려동물 전용')).toBeInTheDocument()
  })

  it('리뷰가 있을 때만 리뷰 수와 또 가고 싶어요 수를 보여 준다', () => {
    const { rerender } = render(<PlaceCard place={PLACE} selected={false} onSelect={vi.fn()} />)
    expect(screen.queryByText(/리뷰/)).not.toBeInTheDocument()

    const reviewSummary = { ...PLACE.reviewSummary, reviewCount: 3, revisitCount: 2 }
    rerender(<PlaceCard place={{ ...PLACE, reviewSummary }} selected={false} onSelect={vi.fn()} />)
    expect(screen.getByText('리뷰 3 · 또 가고 싶어요 2')).toBeInTheDocument()
  })

  it('회원 제보 장소 카드에만 "사용자 제보" 배지를 카테고리 바로 뒤, "반려동물 전용"보다 앞에 붙인다 (AC-F-S-19-1·3)', () => {
    const { rerender } = render(<PlaceCard place={PLACE} selected={false} onSelect={vi.fn()} />)
    expect(screen.queryByText('사용자 제보')).not.toBeInTheDocument()

    rerender(<PlaceCard place={{ ...PLACE, userSubmitted: true, petDedicated: true }} selected={false} onSelect={vi.fn()} />)
    const badge = screen.getByText('사용자 제보')
    expect(badge).toHaveClass('user-badge')
    const category = badge.parentElement as HTMLElement
    expect(category).toHaveClass('place-card__category')
    expect(category.textContent).toBe('카페사용자 제보반려동물 전용')
  })

  it('카드에는 제보 장소 안내 문구를 넣지 않는다 (AC-F-S-20-2)', () => {
    render(<PlaceCard place={{ ...PLACE, userSubmitted: true }} selected={false} onSelect={vi.fn()} />)
    expect(screen.getByText('사용자 제보')).toBeInTheDocument()
    expect(screen.queryByText(/회원이 제보한 장소예요/)).not.toBeInTheDocument()
  })
})
