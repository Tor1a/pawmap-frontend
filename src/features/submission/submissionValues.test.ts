import { describe, expect, it } from 'vitest'
import { EMPTY_REVIEW_FORM, validateReview, type ReviewFormValues } from '../../shared/lib/reviewValues'
import { EMPTY_DRAFT, type Draft } from './submissionFlow'
import { firstErrorField, SUBMISSION_CATEGORIES, validateSubmission } from './submissionValues'

const POINT = { lat: 37.57, lng: 126.982 }
const REVIEW_OK: ReviewFormValues = { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '' }
const OK: Draft = { name: '초코네 카페', category: 'CAFE', review: REVIEW_OK }

describe('validateSubmission — 이름', () => {
  it.each(['', '   ', '\t\n'])('비었거나 공백뿐(%j)이면 이름 오류다 (AC-F-S-11-1)', (name) => {
    expect(validateSubmission({ ...OK, name }, POINT)).toEqual({ ok: false, errors: { name: '장소 이름을 입력해 주세요.' } })
  })

  it('앞뒤 공백을 뺀 이름을 보낸다. 가운데 공백은 그대로다 (AC-F-S-10-3)', () => {
    const a = validateSubmission({ ...OK, name: '초코네 카페' }, POINT)
    const b = validateSubmission({ ...OK, name: '  초코네 카페  ' }, POINT)
    expect(a.ok && a.request.name).toBe('초코네 카페')
    expect(b.ok && b.request.name).toBe('초코네 카페')
  })

  it('앞뒤 공백을 뺀 길이로 1자·100자는 통과, 101자는 오류다 (AC-F-S-11-2)', () => {
    expect(validateSubmission({ ...OK, name: 'a' }, POINT).ok).toBe(true)
    expect(validateSubmission({ ...OK, name: ` ${'가'.repeat(100)} ` }, POINT).ok).toBe(true)
    expect(validateSubmission({ ...OK, name: '가'.repeat(101) }, POINT)).toEqual({
      ok: false,
      errors: { name: '장소 이름은 100자까지 쓸 수 있어요.' },
    })
  })
})

describe('validateSubmission — 카테고리', () => {
  it('고르지 않으면 카테고리 오류다 (AC-F-S-11-3)', () => {
    expect(validateSubmission({ ...OK, category: null }, POINT)).toEqual({ ok: false, errors: { category: '카테고리를 골라 주세요.' } })
  })

  it('선택지는 명세의 6종뿐이다 (AC-F-S-10-2)', () => {
    expect(SUBMISSION_CATEGORIES).toEqual(['CAFE', 'RESTAURANT', 'PARK', 'ACCOMMODATION', 'TOURIST_SPOT', 'CULTURE'])
  })
})

describe('validateSubmission — 리뷰', () => {
  it.each<[string, Partial<ReviewFormValues>]>([
    ['반려동물 없음', { pets: [] }],
    ['강아지인데 크기 없음', { sizes: [] }],
    ['구역 없음', { visitedArea: null }],
    ['또 가고 싶은지 없음', { revisit: null }],
    ['후기 201자', { comment: 'a'.repeat(201) }],
  ])('%s: 리뷰 폼과 같은 문구의 첫 오류 하나다 (AC-F-S-10-4, AC-F-S-11-4)', (_, patch) => {
    const review = { ...REVIEW_OK, ...patch }
    const result = validateSubmission({ ...OK, review }, POINT)
    const reviewForm = validateReview(review)
    expect(reviewForm.ok).toBe(false)
    expect(result.ok).toBe(false)
    if (!result.ok && !reviewForm.ok) expect(result.errors.review?.message).toBe(reviewForm.error)
  })

  it('여러 리뷰 항목이 틀려도 첫 오류 하나만 둔다', () => {
    const result = validateSubmission({ ...OK, review: EMPTY_REVIEW_FORM }, POINT)
    expect(result).toEqual({ ok: false, errors: { review: { field: 'pets', message: '함께 간 반려동물을 골라 주세요.' } } })
  })

  it('고양이만 고르면 sizes는 빈 배열이다 (AC-F-S-11-6)', () => {
    const result = validateSubmission({ ...OK, review: { ...REVIEW_OK, pets: ['CAT'], sizes: ['SMALL'] } }, POINT)
    expect(result.ok && result.request.review.sizes).toEqual([])
  })
})

describe('validateSubmission — 여러 항목 동시', () => {
  it('이름·카테고리는 각각, 리뷰는 첫 오류 하나가 함께 나온다 (AC-F-S-11-5·7)', () => {
    const result = validateSubmission(EMPTY_DRAFT, POINT)
    expect(result).toEqual({
      ok: false,
      errors: {
        name: '장소 이름을 입력해 주세요.',
        category: '카테고리를 골라 주세요.',
        review: { field: 'pets', message: '함께 간 반려동물을 골라 주세요.' },
      },
    })
    if (!result.ok) expect(firstErrorField(result.errors)).toBe('name')
  })

  it('첫 오류 항목은 이름 → 카테고리 → 리뷰 순이다', () => {
    expect(firstErrorField({ category: 'x', review: { field: 'revisit', message: 'y' } })).toBe('category')
    expect(firstErrorField({ review: { field: 'revisit', message: 'y' } })).toBe('revisit')
    expect(firstErrorField({})).toBeNull()
  })
})

describe('validateSubmission — 요청 내용', () => {
  it('통과하면 이름·카테고리·근처 확인 좌표·리뷰를 그대로 담는다', () => {
    expect(validateSubmission({ ...OK, review: { ...REVIEW_OK, comment: '  조용  해요 ' } }, POINT)).toEqual({
      ok: true,
      request: {
        name: '초코네 카페',
        category: 'CAFE',
        lat: 37.57,
        lng: 126.982,
        review: { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '조용 해요' },
      },
    })
  })
})
