import { describe, expect, it } from 'vitest'
import { EMPTY_REVIEW_FORM, formFromReview, validateReview, type ReviewFormValues } from './reviewValues'

const VALID: ReviewFormValues = { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '' }

describe('validateReview', () => {
  it('builds a request and drops an empty comment', () => {
    expect(validateReview(VALID)).toEqual({
      ok: true,
      request: { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true },
    })
  })

  it('normalizes the comment like the server', () => {
    const result = validateReview({ ...VALID, comment: '  물그릇   있어요 ' })
    expect(result).toMatchObject({ ok: true, request: { comment: '물그릇 있어요' } })
  })

  it('cat only sends no sizes', () => {
    const result = validateReview({ ...VALID, pets: ['CAT'], sizes: ['LARGE'] })
    expect(result).toMatchObject({ ok: true, request: { pets: ['CAT'], sizes: [] } })
  })

  it.each<[Partial<ReviewFormValues>, string]>([
    [{ pets: [] }, '함께 간 반려동물을 골라 주세요.'],
    [{ sizes: [] }, '함께 간 강아지 크기를 골라 주세요.'],
    [{ visitedArea: null }, '함께 들어간 구역을 골라 주세요.'],
    [{ revisit: null }, '또 가고 싶은지 골라 주세요.'],
    [{ comment: '가'.repeat(201) }, '한 줄 후기는 200자까지 쓸 수 있어요.'],
  ])('rejects %o', (patch, error) => {
    expect(validateReview({ ...VALID, ...patch })).toEqual({ ok: false, error })
  })

  it('allows exactly 200 chars after normalizing', () => {
    expect(validateReview({ ...VALID, comment: ` ${'가'.repeat(200)} ` }).ok).toBe(true)
  })

  it('empty form is invalid', () => {
    expect(validateReview(EMPTY_REVIEW_FORM).ok).toBe(false)
  })
})

describe('formFromReview', () => {
  it('fills the form from an existing review', () => {
    expect(
      formFromReview({
        id: 1, nickname: 'a', pets: ['CAT'], sizes: [], visitedArea: 'PARTIAL', revisit: false,
        createdAt: '', updatedAt: '', hidden: false,
      }),
    ).toEqual({ pets: ['CAT'], sizes: [], visitedArea: 'PARTIAL', revisit: false, comment: '' })
  })
})
