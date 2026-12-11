import { useState, type FormEvent } from 'react'
import { ApiError, PetSize, PetType, VisitedArea, type Review } from '../../shared/api'
import { AREA_LABEL, PET_LABEL, SIZE_LABEL } from './labels'
import { EMPTY_REVIEW_FORM, formFromReview, normalizeComment, REVIEW_COMMENT_MAX, validateReview, type ReviewFormValues } from './reviewValues'
import { useSaveReview } from './useReviews'

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) return '이미 이 장소에 리뷰를 썼어요.'
  if (error instanceof ApiError && error.status === 404) return '장소나 리뷰를 찾을 수 없어요.'
  if (error instanceof ApiError && error.status === 401) return '로그인이 풀렸어요. 다시 로그인해 주세요.'
  return '저장하지 못했어요. 잠시 후 다시 시도해 주세요.'
}

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}

interface Props {
  placeId: number
  /** 수정할 내 리뷰. 없으면 새로 쓴다 */
  review?: Review
  onDone: () => void
}

/** 리뷰 쓰기·수정 폼. 서버와 같은 조건으로 먼저 검사한다. */
export function ReviewForm({ placeId, review, onDone }: Props) {
  const [values, setValues] = useState<ReviewFormValues>(() => (review ? formFromReview(review) : EMPTY_REVIEW_FORM))
  const [invalid, setInvalid] = useState<string | null>(null)
  const save = useSaveReview(placeId, review?.id, onDone)
  const set = (patch: Partial<ReviewFormValues>) => setValues((v) => ({ ...v, ...patch }))
  const withDog = values.pets.includes('DOG')
  const commentLength = normalizeComment(values.comment).length

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const result = validateReview(values)
    if (!result.ok) {
      setInvalid(result.error)
      return
    }
    setInvalid(null)
    save.mutate(result.request)
  }

  const error = invalid ?? (save.isError ? errorMessage(save.error) : null)

  return (
    <form className="review-form" onSubmit={submit} noValidate>
      <fieldset className="review-form__group">
        <legend>함께 간 반려동물</legend>
        {Object.values(PetType).map((pet) => (
          <label key={pet} className="review-form__choice">
            <input type="checkbox" checked={values.pets.includes(pet)} onChange={() => set({ pets: toggle(values.pets, pet) })} />
            {PET_LABEL[pet]}
          </label>
        ))}
      </fieldset>
      {withDog && (
        <fieldset className="review-form__group">
          <legend>강아지 크기</legend>
          {Object.values(PetSize).map((size) => (
            <label key={size} className="review-form__choice">
              <input type="checkbox" checked={values.sizes.includes(size)} onChange={() => set({ sizes: toggle(values.sizes, size) })} />
              {SIZE_LABEL[size]}
            </label>
          ))}
        </fieldset>
      )}
      <fieldset className="review-form__group">
        <legend>함께 들어간 구역</legend>
        {Object.values(VisitedArea).map((area) => (
          <label key={area} className="review-form__choice">
            <input type="radio" name="visitedArea" checked={values.visitedArea === area} onChange={() => set({ visitedArea: area })} />
            {AREA_LABEL[area]}
          </label>
        ))}
      </fieldset>
      <fieldset className="review-form__group">
        <legend>또 가고 싶나요?</legend>
        <label className="review-form__choice">
          <input type="radio" name="revisit" checked={values.revisit === true} onChange={() => set({ revisit: true })} />예
        </label>
        <label className="review-form__choice">
          <input type="radio" name="revisit" checked={values.revisit === false} onChange={() => set({ revisit: false })} />
          아니요
        </label>
      </fieldset>
      <label className="review-form__comment">
        한 줄 후기 (선택)
        <textarea value={values.comment} rows={2} onChange={(e) => set({ comment: e.target.value })} />
        <span className="review-form__count" aria-hidden="true">
          {commentLength}/{REVIEW_COMMENT_MAX}
        </span>
      </label>
      {error && (
        <p className="review-form__error" role="alert">
          {error}
        </p>
      )}
      <div className="review-form__actions">
        <button type="submit" className="review-button review-button--primary" disabled={save.isPending}>
          {review ? '수정 완료' : '등록'}
        </button>
        <button type="button" className="review-button" onClick={onDone} disabled={save.isPending}>
          취소
        </button>
      </div>
    </form>
  )
}
