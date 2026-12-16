import { PetSize, PetType, VisitedArea, type PlaceSubmissionRequestCategory } from '../../shared/api'
import { normalizeComment, REVIEW_COMMENT_MAX, type ReviewFormValues } from '../../shared/lib/reviewValues'
import type { SubmissionSnapshot, SubmissionStage } from './submissionFlow'
import { PLACE_NAME_MAX, SUBMISSION_CATEGORIES, trimName } from './submissionValues'

// 로그인 왕복 제보 초안의 본문(설계안 1.2절 "제보 payload"). 봉투(shared/lib/loginDraft)에 실려 sessionStorage에 간다.
// 두는 값: 떠날 때 단계, 핀 좌표, 장소 이름, 카테고리, 리뷰 다섯 항목(PRD "두는 값: 제보"). 작성 회원·저장 시각은 봉투에 있다.
// 값은 사용자가 쓴 원문 그대로 둔다(설계 Q4). 정리(공백)는 길이를 셀 때만 한다.

export type SubmissionDraftPayload = {
  stage: SubmissionStage
  lat: number
  lng: number
  name: string
  category: PlaceSubmissionRequestCategory | null
  review: ReviewFormValues
}

const STAGES: readonly string[] = ['pick', 'nearby'] satisfies SubmissionStage[]
const PETS: readonly string[] = Object.values(PetType)
const SIZES: readonly string[] = Object.values(PetSize)
const AREAS: readonly string[] = Object.values(VisitedArea)
const CATEGORIES: readonly string[] = SUBMISSION_CATEGORIES

/**
 * 저장할 본문을 만든다. 필드를 하나씩 골라 새 객체로 만든다(펼쳐 넣지 않는다, AC-F-S-23-15).
 * 토큰·닉네임·근처 후보 같은 값이 초안 객체에 붙어 있어도 따라 들어가지 않는다.
 */
export function toSubmissionPayload({ stage, point, draft }: SubmissionSnapshot): SubmissionDraftPayload {
  const { review } = draft
  return {
    stage,
    lat: point.lat,
    lng: point.lng,
    name: draft.name,
    category: draft.category,
    review: {
      pets: [...review.pets],
      sizes: [...review.sizes],
      visitedArea: review.visitedArea,
      revisit: review.revisit,
      comment: review.comment,
    },
  }
}

/**
 * Q3(기획 확인): 길이 한도 안인지. 떠날 때 이 함수가 거짓이면 저장하지 않고 이전 저장본도 지운다.
 * 돌아와서의 형식 검사(parseSubmissionPayload)도 이 함수를 그대로 쓴다. 두 쪽 기준이 같아야
 * "저장됐는데 돌아와서 지워지는" 경우가 생기지 않는다(기획 확인 Q3 조건).
 * 이름은 앞뒤 공백을 뺀 100자(제보 전송 검사와 같다), 후기는 공백을 정리한 200자(리뷰 검사와 같다).
 */
export function fitsSubmissionLimits(payload: { name: string; review: { comment: string } }): boolean {
  return trimName(payload.name).length <= PLACE_NAME_MAX && normalizeComment(payload.review.comment).length <= REVIEW_COMMENT_MAX
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const inRange = (value: unknown, limit: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit

const isListOf = (value: unknown, allowed: readonly string[]): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string' && allowed.includes(item))

/**
 * 저장소에서 꺼낸 본문을 검사해 되살릴 값으로 바꾼다. 하나라도 형식에 맞지 않으면 null(P-S-35, AC-F-S-23-20).
 * 되살린 값도 필드를 하나씩 골라 만든다. 저장값에 다른 키가 있어도 따라오지 않는다.
 */
export function parseSubmissionPayload(raw: unknown): SubmissionSnapshot | null {
  if (!isRecord(raw)) return null
  const { stage, lat, lng, name, category, review } = raw
  if (typeof stage !== 'string' || !STAGES.includes(stage)) return null
  if (!inRange(lat, 90) || !inRange(lng, 180)) return null
  if (typeof name !== 'string') return null
  if (category !== null && (typeof category !== 'string' || !CATEGORIES.includes(category))) return null
  if (!isRecord(review)) return null
  const { pets, sizes, visitedArea, revisit, comment } = review
  if (!isListOf(pets, PETS) || !isListOf(sizes, SIZES)) return null
  if (visitedArea !== null && (typeof visitedArea !== 'string' || !AREAS.includes(visitedArea))) return null
  if (revisit !== null && typeof revisit !== 'boolean') return null
  if (typeof comment !== 'string') return null
  if (!fitsSubmissionLimits({ name, review: { comment } })) return null

  return {
    stage: stage as SubmissionStage,
    point: { lat, lng },
    draft: {
      name,
      category: category as PlaceSubmissionRequestCategory | null,
      review: {
        pets: [...pets] as PetType[],
        sizes: [...sizes] as PetSize[],
        visitedArea: visitedArea as VisitedArea | null,
        revisit,
        comment,
      },
    },
  }
}
