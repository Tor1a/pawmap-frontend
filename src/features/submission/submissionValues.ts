import { PlaceSubmissionRequestCategory, type PlaceSubmissionRequest } from '../../shared/api'
import type { LatLng } from '../../shared/lib/geo'
import { firstReviewError, validateReview, type ReviewFieldError } from '../../shared/lib/reviewValues'
import { FIELD_ERROR } from './copy'
import type { Draft } from './submissionFlow'

// 제보 입력 검사. 서버(PlaceSubmissionRequest)와 같은 조건으로 보내기 전에 막는다.
// 리뷰 부분은 리뷰 폼과 같은 검사(shared/lib/reviewValues)를 그대로 쓴다(F-S-10 "같은 검증").

/** 장소 이름 최대 글자 수(앞뒤 공백을 뺀 길이). openapi PlaceSubmissionRequest.name maxLength와 같다. */
export const PLACE_NAME_MAX = 100

/** 카테고리 선택지. 명세의 enum 6종만 그린다. */
export const SUBMISSION_CATEGORIES = Object.values(PlaceSubmissionRequestCategory)

/** 항목별 오류. 이름·카테고리는 항목마다, 리뷰는 첫 오류 하나만 둔다. */
export type FieldErrors = {
  name?: string
  category?: string
  review?: ReviewFieldError
}

export type SubmissionValidation = { ok: true; request: PlaceSubmissionRequest } | { ok: false; errors: FieldErrors }

/** 이름은 앞뒤 공백만 지운다(가운데 공백은 그대로). */
export const trimName = (name: string) => name.trim()

/**
 * 전송 직전 한 번에 검사한다. 틀린 항목이 여럿이면 이름·카테고리는 모두, 리뷰는 첫 오류 하나를 돌려준다.
 * 좌표는 근처 확인을 보낸 좌표 그대로 쓴다.
 */
export function validateSubmission(draft: Draft, point: LatLng): SubmissionValidation {
  const errors: FieldErrors = {}
  const name = trimName(draft.name)
  if (name === '') errors.name = FIELD_ERROR.nameEmpty
  else if (name.length > PLACE_NAME_MAX) errors.name = FIELD_ERROR.nameTooLong(PLACE_NAME_MAX)
  if (draft.category === null) errors.category = FIELD_ERROR.category
  const reviewError = firstReviewError(draft.review)
  if (reviewError) errors.review = reviewError

  const review = validateReview(draft.review)
  if (errors.name || errors.category || !review.ok || draft.category === null) return { ok: false, errors }
  return { ok: true, request: { name, category: draft.category, lat: point.lat, lng: point.lng, review: review.request } }
}

/** 포커스를 옮길 첫 오류 항목(화면 위에서부터). */
export function firstErrorField(errors: FieldErrors): 'name' | 'category' | ReviewFieldError['field'] | null {
  if (errors.name) return 'name'
  if (errors.category) return 'category'
  return errors.review?.field ?? null
}
