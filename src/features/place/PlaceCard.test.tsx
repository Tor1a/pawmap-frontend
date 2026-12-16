import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { visibleText } from '../../test/text'
import { PlaceCard } from './PlaceCard'
import { kcisa, kto, mfds, PLACE_DEFAULTS } from '../../test/fixtures/places'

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

  it.each([
    ['UP_TO_SMALL', '소형까지'],
    ['UP_TO_MEDIUM', '중형까지'],
    ['LARGE_OK', '대형 가능'],
    ['CONDITIONAL', '조건 있음'],
    ['UNKNOWN', '확인 안 됨'],
  ] as const)('크기 %s는 "크기 %s"로 보인다', (sizeAllowance, label) => {
    const { container } = render(<PlaceCard place={{ ...PLACE, sizeAllowance }} selected={false} onSelect={vi.fn()} />)
    expect(visibleText(container.querySelector('.place-card__facts'))).toMatch(new RegExp(`^크기 ${label} · `))
  })

  it.each([
    ['NONE', '추가 요금 없음'],
    ['CHARGED', '추가 요금 있음'],
    ['UNKNOWN', '요금 확인 안 됨'],
  ] as const)('요금 %s는 앞 글자 없이 "%s"로 보인다', (extraFeeStatus, label) => {
    const { container } = render(<PlaceCard place={{ ...PLACE, extraFeeStatus }} selected={false} onSelect={vi.fn()} />)
    const facts = visibleText(container.querySelector('.place-card__facts'))
    expect(facts).toMatch(new RegExp(` · ${label}$`))
    expect(facts).not.toContain('요금 추가 요금')
    expect(facts).not.toContain('요금 요금')
  })

  // 명세 1.2: 대형 가능·추가 요금 없음은 ✓, 조건 있음은 ※, 그 밖(확인 안 됨 포함)은 기호 없음. 기호는 화면 읽기 도구에 숨긴다.
  it.each([
    ['LARGE_OK', 'NONE', ['✓', '✓']],
    ['CONDITIONAL', 'CHARGED', ['※']],
    ['UNKNOWN', 'UNKNOWN', []],
    ['UP_TO_SMALL', 'UNKNOWN', []],
  ] as const)('크기 %s · 요금 %s의 기호', (sizeAllowance, extraFeeStatus, symbols) => {
    const { container } = render(<PlaceCard place={{ ...PLACE, sizeAllowance, extraFeeStatus }} selected={false} onSelect={vi.fn()} />)
    const hidden = [...container.querySelectorAll('.place-card__facts [aria-hidden="true"]')].map((n) => n.textContent)
    expect(hidden).toEqual(symbols)
    expect(container.querySelector(`[data-value="${sizeAllowance}"]`)).toBeInTheDocument()
  })

  it('식약처 근거가 있을 때만 식약처 등록 배지를 붙인다', () => {
    const others = [kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-05-01' }), kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-04-01' })]
    const { rerender } = render(<PlaceCard place={{ ...PLACE, petPolicies: others }} selected={false} onSelect={vi.fn()} />)
    expect(screen.queryByText('식약처 등록 업소')).not.toBeInTheDocument()

    const withMfds = [...others, mfds({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-03-01' })]
    rerender(<PlaceCard place={{ ...PLACE, petDedicated: true, petPolicies: withMfds }} selected={false} onSelect={vi.fn()} />)
    expect(screen.getByText('식약처 등록 업소')).toBeInTheDocument()
    expect(screen.getByText('반려동물 전용')).toBeInTheDocument()
  })
})
