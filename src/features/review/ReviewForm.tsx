import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ApiError, type Review } from '../../shared/api'
import { ReviewFields } from '../../shared/ui/ReviewFields'
import { EMPTY_REVIEW_FORM, formFromReview, validateReview, type ReviewFormValues } from './reviewValues'
import { useSaveReview } from './useReviews'

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) return '이미 이 장소에 리뷰를 썼어요.'
  if (error instanceof ApiError && error.status === 404) return '장소나 리뷰를 찾을 수 없어요.'
  if (error instanceof ApiError && error.status === 401) return '로그인이 풀렸어요. 다시 로그인해 주세요.'
  return '저장하지 못했어요. 잠시 후 다시 시도해 주세요.'
}

interface Props {
  placeId: number
  /** 수정할 내 리뷰. 없으면 새로 쓴다 */
  review?: Review
  /** 처음 채울 값. 없으면 수정은 내 리뷰 값, 쓰기는 빈 값 */
  initialValues?: ReviewFormValues
  /**
   * 폼 맨 위 안내 문구. 문단(reviews__hint)으로 감싸 그린다.
   * 있으면 폼이 열릴 때 이 문단으로 포커스를 옮기고, 폼을 aria-describedby로 이 문단과 잇는다.
   */
  notice?: ReactNode
  /** 저장했거나 취소했을 때 */
  onDone: () => void
  /** 취소만 따로 받을 때. 없으면 onDone을 부른다 */
  onCancel?: () => void
}

/** 리뷰 쓰기·수정 폼. 서버와 같은 조건으로 먼저 검사한다. */
export function ReviewForm({ placeId, review, initialValues, notice, onDone, onCancel = onDone }: Props) {
  const noticeId = useId()
  const noticeRef = useRef<HTMLParagraphElement>(null)
  const hasNotice = Boolean(notice)
  useEffect(() => {
    if (hasNotice) noticeRef.current?.focus()
  }, [hasNotice])

  const [values, setValues] = useState<ReviewFormValues>(() => initialValues ?? (review ? formFromReview(review) : EMPTY_REVIEW_FORM))
  const [invalid, setInvalid] = useState<string | null>(null)
  const save = useSaveReview(placeId, review?.id, onDone)
  const set = (patch: Partial<ReviewFormValues>) => setValues((v) => ({ ...v, ...patch }))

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
    <form className="review-form" onSubmit={submit} noValidate aria-describedby={hasNotice ? noticeId : undefined}>
      {hasNotice && (
        <p ref={noticeRef} id={noticeId} className="reviews__hint" tabIndex={-1}>
          {notice}
        </p>
      )}
      <ReviewFields values={values} onChange={set} />
      {error && (
        <p className="review-form__error" role="alert">
          {error}
        </p>
      )}
      <div className="review-form__actions">
        <button type="submit" className="review-button review-button--primary" disabled={save.isPending}>
          {review ? '수정 완료' : '등록'}
        </button>
        <button type="button" className="review-button" onClick={onCancel} disabled={save.isPending}>
          취소
        </button>
      </div>
    </form>
  )
}
