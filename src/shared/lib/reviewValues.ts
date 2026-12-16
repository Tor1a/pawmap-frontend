import type { PetSize, PetType, Review, ReviewRequest, VisitedArea } from '../api'
import { normalizeSpaces } from './text'

// 리뷰 폼 값과 검사. 서버(ReviewRequest)와 같은 조건으로 보내기 전에 막는다.
// 리뷰 폼(features/review)과 장소 제보 폼(features/submission)이 같은 검사를 쓴다.

export const REVIEW_COMMENT_MAX = 200

/** 아직 고르지 않은 항목은 null. */
export interface ReviewFormValues {
  pets: PetType[]
  sizes: PetSize[]
  visitedArea: VisitedArea | null
  revisit: boolean | null
  comment: string
}

/** 리뷰 입력 항목 이름. 오류가 난 항목에 포커스를 줄 때 쓴다. */
export type ReviewField = keyof ReviewFormValues

export const EMPTY_REVIEW_FORM: ReviewFormValues = { pets: [], sizes: [], visitedArea: null, revisit: null, comment: '' }

export function formFromReview(review: Review): ReviewFormValues {
  return {
    pets: review.pets,
    sizes: review.sizes,
    visitedArea: review.visitedArea,
    revisit: review.revisit,
    comment: review.comment ?? '',
  }
}

/** 서버처럼 앞뒤 공백을 지우고 연속 공백을 하나로 줄인다. */
export const normalizeComment = normalizeSpaces

/** ReviewFields에 idPrefix를 주면 각 항목의 첫 입력이 이 id를 가진다. */
export function reviewFieldId(idPrefix: string, field: ReviewField): string {
  return `${idPrefix}-${field}`
}

export interface ReviewFieldError {
  field: ReviewField
  message: string
}

/** 화면 위에서부터 첫 번째로 틀린 항목. 모두 맞으면 null. */
export function firstReviewError(values: ReviewFormValues): ReviewFieldError | null {
  if (values.pets.length === 0) return { field: 'pets', message: '함께 간 반려동물을 골라 주세요.' }
  if (values.pets.includes('DOG') && values.sizes.length === 0) {
    return { field: 'sizes', message: '함께 간 강아지 크기를 골라 주세요.' }
  }
  if (values.visitedArea === null) return { field: 'visitedArea', message: '함께 들어간 구역을 골라 주세요.' }
  if (values.revisit === null) return { field: 'revisit', message: '또 가고 싶은지 골라 주세요.' }
  if (normalizeComment(values.comment).length > REVIEW_COMMENT_MAX) {
    return { field: 'comment', message: `한 줄 후기는 ${REVIEW_COMMENT_MAX}자까지 쓸 수 있어요.` }
  }
  return null
}

export type ReviewValidation = { ok: true; request: ReviewRequest } | { ok: false; error: string }

export function validateReview(values: ReviewFormValues): ReviewValidation {
  const invalid = firstReviewError(values)
  if (invalid) return { ok: false, error: invalid.message }
  // firstReviewError가 null이면 visitedArea·revisit은 골라진 상태다.
  const visitedArea = values.visitedArea as VisitedArea
  const revisit = values.revisit as boolean
  const withDog = values.pets.includes('DOG')
  const comment = normalizeComment(values.comment)
  return {
    ok: true,
    request: {
      pets: values.pets,
      // 고양이만 데려갔으면 크기를 보내지 않는다(서버가 400으로 거절한다).
      sizes: withDog ? values.sizes : [],
      visitedArea,
      revisit,
      ...(comment ? { comment } : {}),
    },
  }
}
