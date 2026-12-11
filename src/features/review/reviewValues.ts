import type { PetSize, PetType, Review, ReviewRequest, VisitedArea } from '../../shared/api'

// 리뷰 폼 값과 검사. 서버(ReviewRequest)와 같은 조건으로 보내기 전에 막는다.

export const REVIEW_COMMENT_MAX = 200

/** 아직 고르지 않은 항목은 null. */
export interface ReviewFormValues {
  pets: PetType[]
  sizes: PetSize[]
  visitedArea: VisitedArea | null
  revisit: boolean | null
  comment: string
}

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
export function normalizeComment(comment: string): string {
  return comment.trim().replace(/\s+/g, ' ')
}

export type ReviewValidation = { ok: true; request: ReviewRequest } | { ok: false; error: string }

export function validateReview(values: ReviewFormValues): ReviewValidation {
  if (values.pets.length === 0) return { ok: false, error: '함께 간 반려동물을 골라 주세요.' }
  const withDog = values.pets.includes('DOG')
  if (withDog && values.sizes.length === 0) return { ok: false, error: '함께 간 강아지 크기를 골라 주세요.' }
  if (values.visitedArea === null) return { ok: false, error: '함께 들어간 구역을 골라 주세요.' }
  if (values.revisit === null) return { ok: false, error: '또 가고 싶은지 골라 주세요.' }
  const comment = normalizeComment(values.comment)
  if (comment.length > REVIEW_COMMENT_MAX) {
    return { ok: false, error: `한 줄 후기는 ${REVIEW_COMMENT_MAX}자까지 쓸 수 있어요.` }
  }
  return {
    ok: true,
    request: {
      pets: values.pets,
      // 고양이만 데려갔으면 크기를 보내지 않는다(서버가 400으로 거절한다).
      sizes: withDog ? values.sizes : [],
      visitedArea: values.visitedArea,
      revisit: values.revisit,
      ...(comment ? { comment } : {}),
    },
  }
}
