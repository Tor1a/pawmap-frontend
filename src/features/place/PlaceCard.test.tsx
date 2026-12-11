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
})
