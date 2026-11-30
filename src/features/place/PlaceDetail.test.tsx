import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithQuery } from '../../test/render'
import { PlaceDetail } from './PlaceDetail'

describe('PlaceDetail', () => {
  it('없는 장소(404)는 안내 문구를 보여준다', async () => {
    renderWithQuery(<PlaceDetail placeId={999} onClose={vi.fn()} />)
    expect(await screen.findByText('장소를 찾을 수 없습니다.')).toBeInTheDocument()
  })
})
