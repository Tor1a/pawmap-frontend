import { describe, expect, it } from 'vitest'
import { EMPTY_REVIEW_FORM, firstReviewError, validateReview, type ReviewFormValues } from './reviewValues'

const VALID: ReviewFormValues = { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '' }

describe('firstReviewError', () => {
  it('returns null when every field is valid', () => {
    expect(firstReviewError(VALID)).toBeNull()
  })

  it('reports the first invalid field in screen order', () => {
    expect(firstReviewError(EMPTY_REVIEW_FORM)).toEqual({ field: 'pets', message: '함께 간 반려동물을 골라 주세요.' })
    expect(firstReviewError({ ...EMPTY_REVIEW_FORM, pets: ['DOG'] })).toEqual({
      field: 'sizes',
      message: '함께 간 강아지 크기를 골라 주세요.',
    })
    expect(firstReviewError({ ...VALID, visitedArea: null, revisit: null })).toEqual({
      field: 'visitedArea',
      message: '함께 들어간 구역을 골라 주세요.',
    })
    expect(firstReviewError({ ...VALID, revisit: null })).toEqual({ field: 'revisit', message: '또 가고 싶은지 골라 주세요.' })
  })

  it('skips sizes when only a cat went', () => {
    expect(firstReviewError({ ...VALID, pets: ['CAT'], sizes: [], visitedArea: null })).toMatchObject({ field: 'visitedArea' })
  })

  it('checks the comment length after normalizing spaces (200 ok, 201 not)', () => {
    expect(firstReviewError({ ...VALID, comment: `  ${'가'.repeat(200)}   ` })).toBeNull()
    expect(firstReviewError({ ...VALID, comment: '가'.repeat(201) })).toEqual({
      field: 'comment',
      message: '한 줄 후기는 200자까지 쓸 수 있어요.',
    })
  })

  it('gives validateReview the same message', () => {
    expect(validateReview({ ...VALID, revisit: null })).toEqual({ ok: false, error: '또 가고 싶은지 골라 주세요.' })
  })
})
