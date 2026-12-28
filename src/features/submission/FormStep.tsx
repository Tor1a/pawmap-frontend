import { useEffect, useId, useRef } from 'react'
import { categoryLabel } from '../../shared/lib/category'
import { reviewFieldId } from '../../shared/lib/reviewValues'
import { AUTH_LOST } from '../../shared/ui/copy'
import { FieldError } from '../../shared/ui/FieldError'
import { LoginStart } from '../../shared/ui/LoginStart'
import { NoticeBand } from '../../shared/ui/NoticeBand'
import { ReviewFields } from '../../shared/ui/ReviewFields'
import {
  CHANGE_POINT,
  FORM_LABEL,
  FORM_LOCATION,
  SIGN_IN_REQUIRED,
  SUBMIT,
  SUBMIT_FAILED,
  SUBMIT_NOTE,
  SUBMITTING,
} from './copy'
import type { Draft, Flow } from './submissionFlow'
import { firstErrorField, PLACE_NAME_MAX, SUBMISSION_CATEGORIES, trimName } from './submissionValues'

type FormFlow = Extract<Flow, { step: 'form' }>

type Props = {
  flow: FormFlow
  submitting: boolean
  onEdit: (patch: Partial<Draft>) => void
  onSubmit: () => void
  onShowOnMap: () => void
  onChangePoint: () => void
  onCloseBand: () => void
}

/**
 * S-08~S-10, S-15 입력 단계 본문. 위치 확인 → 이름 → 카테고리 → 리뷰 → 고정 안내 → (띠) → [제보 등록].
 * 검사는 [제보 등록]을 누를 때 한 번에 한다(입력 중 실시간 검사 없음, 기존 리뷰 폼과 같음).
 */
export function FormStep({ flow, submitting, onEdit, onSubmit, onShowOnMap, onChangePoint, onCloseBand }: Props) {
  const id = useId()
  const nameId = `${id}-name`
  const nameErrorId = `${id}-name-error`
  const categoryId = `${id}-category`
  const categoryErrorId = `${id}-category-error`
  const reviewTitleId = `${id}-review`
  const reviewPrefix = `${id}-review`
  const noteId = `${id}-note`
  const bandTextId = `${id}-band`
  const { draft, errors } = flow

  // 검사에 실패할 때마다 첫 오류 항목으로 포커스를 옮긴다(이름 → 카테고리 첫 선택지 → 리뷰 첫 오류 항목).
  useEffect(() => {
    if (flow.focusError === 0) return
    const field = firstErrorField(errors)
    if (!field) return
    const target = field === 'name' ? nameId : field === 'category' ? categoryId : reviewFieldId(reviewPrefix, field)
    document.getElementById(target)?.focus()
    // 포커스 요청 번호가 바뀔 때만 옮긴다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow.focusError])

  // [제보 등록] 바로 위 띠(S-15 자리). 401은 C-10, 비로그인으로 누름은 C-01 정보 띠. login이면 띠 안에 [로그인]을 둔다.
  const band =
    flow.auth === 'signInRequired'
      ? { tone: 'info' as const, text: SIGN_IN_REQUIRED, login: true }
      : flow.auth === 'lost'
        ? { tone: 'error' as const, text: AUTH_LOST, login: false }
        : flow.submitError
          ? { tone: 'error' as const, text: SUBMIT_FAILED[flow.submitError], login: false }
          : null

  // 띠가 [제보 등록] 앞에 끼어들면 버튼이 보이는 영역 밖으로 밀린다(좁은 화면, S-15 N-03).
  // 띠가 새로 뜰 때마다 버튼까지 필요한 만큼만 스크롤해 띠와 버튼이 함께 보이게 한다.
  // 자식 NoticeBand의 포커스 effect가 먼저 돌므로 포커스는 띠에 남는다.
  const submitRef = useRef<HTMLButtonElement>(null)
  const bandKey = band ? `${band.tone}-${flow.focusSubmit}` : null
  useEffect(() => {
    if (bandKey !== null) submitRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [bandKey])

  return (
    <form
      className="submission-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
    >
      <div className="submission-form__location">
        <p>
          <strong>{FORM_LOCATION.title}</strong>
        </p>
        <p>{FORM_LOCATION.text}</p>
        <div className="submission-step__actions">
          <button type="button" className="review-button review-button--touch" disabled={submitting} onClick={onShowOnMap}>
            {FORM_LOCATION.showOnMap}
          </button>
          <button type="button" className="review-button review-button--touch" disabled={submitting} onClick={onChangePoint}>
            {CHANGE_POINT}
          </button>
        </div>
      </div>

      <div className="field">
        <label className="field__label" htmlFor={nameId}>
          {FORM_LABEL.name}
        </label>
        <input
          id={nameId}
          type="text"
          className="location-search__input field__input"
          value={draft.name}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? nameErrorId : undefined}
          onChange={(e) => onEdit({ name: e.target.value })}
        />
        <span className="review-form__count" aria-hidden="true">
          {trimName(draft.name).length}/{PLACE_NAME_MAX}
        </span>
        {errors.name && <FieldError id={nameErrorId}>{errors.name}</FieldError>}
      </div>

      <fieldset className="review-form__group" aria-describedby={errors.category ? categoryErrorId : undefined}>
        <legend>{FORM_LABEL.category}</legend>
        {SUBMISSION_CATEGORIES.map((category, i) => (
          <label key={category} className="review-form__choice review-form__choice--touch">
            <input
              id={i === 0 ? categoryId : undefined}
              type="radio"
              name={categoryId}
              checked={draft.category === category}
              onChange={() => onEdit({ category })}
            />
            {categoryLabel(category)}
          </label>
        ))}
      </fieldset>
      {errors.category && <FieldError id={categoryErrorId}>{errors.category}</FieldError>}

      <section className="submission-form__review" aria-labelledby={reviewTitleId}>
        <h3 id={reviewTitleId} className="reviews__title">
          {FORM_LABEL.review}
        </h3>
        <ReviewFields values={draft.review} onChange={(patch) => onEdit({ review: { ...draft.review, ...patch } })} touch idPrefix={reviewPrefix} />
        {/* 리뷰는 기존 리뷰 폼처럼 첫 오류 한 줄만 보인다. */}
        {errors.review && <FieldError alert>{errors.review.message}</FieldError>}
      </section>

      <p id={noteId} className="submit-note">
        {SUBMIT_NOTE}
      </p>
      {band && (
        <NoticeBand key={bandKey} tone={band.tone} focusOnMount onClose={onCloseBand} actions={band.login ? <LoginStart describedBy={bandTextId} /> : undefined}>
          <p id={bandTextId}>{band.text}</p>
        </NoticeBand>
      )}
      <div className="review-form__actions">
        <button
          ref={submitRef}
          type="submit"
          className="review-button review-button--primary review-button--touch"
          aria-describedby={noteId}
          disabled={submitting}
          aria-busy={submitting ? true : undefined}
        >
          {submitting ? SUBMITTING : SUBMIT}
        </button>
      </div>
    </form>
  )
}
