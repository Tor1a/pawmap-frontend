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
})
