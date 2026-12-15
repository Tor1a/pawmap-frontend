import { useId } from 'react'
import { PetSize, PetType, VisitedArea } from '../api'
import { AREA_LABEL, PET_LABEL, SIZE_LABEL } from '../lib/reviewLabels'
import { normalizeComment, REVIEW_COMMENT_MAX, reviewFieldId, type ReviewField, type ReviewFormValues } from '../lib/reviewValues'

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}

interface Props {
  values: ReviewFormValues
  onChange: (patch: Partial<ReviewFormValues>) => void
  /** 선택지를 44px 터치 영역 모양으로 그린다(review-form__choice--touch). 제보 폼에서만 켠다. */
  touch?: boolean
  /** 주면 항목마다 첫 입력에 reviewFieldId(idPrefix, 항목) id를 붙인다. 첫 오류 항목에 포커스를 줄 때 쓴다. */
  idPrefix?: string
}

/**
 * 리뷰 입력 항목(반려동물·크기·구역·또 가고 싶나요·한 줄 후기). 리뷰 폼과 장소 제보 폼이 함께 쓴다.
 * 오류 줄은 그리지 않는다. 각 폼이 자기 모양으로 그 아래에 둔다.
 */
export function ReviewFields({ values, onChange: set, touch = false, idPrefix }: Props) {
  // 같은 화면에 폼이 둘 있어도 라디오 묶음이 섞이지 않게 묶음 이름을 폼마다 따로 만든다.
  const name = useId()
  const withDog = values.pets.includes('DOG')
  const commentLength = normalizeComment(values.comment).length
  const choiceClass = touch ? 'review-form__choice review-form__choice--touch' : 'review-form__choice'
  const firstId = (field: ReviewField, index: number) => (idPrefix && index === 0 ? reviewFieldId(idPrefix, field) : undefined)

  return (
    <>
      <fieldset className="review-form__group">
        <legend>함께 간 반려동물</legend>
        {Object.values(PetType).map((pet, i) => (
          <label key={pet} className={choiceClass}>
            <input
              id={firstId('pets', i)}
              type="checkbox"
              checked={values.pets.includes(pet)}
              onChange={() => set({ pets: toggle(values.pets, pet) })}
            />
            {PET_LABEL[pet]}
          </label>
        ))}
      </fieldset>
      {withDog && (
        <fieldset className="review-form__group">
          <legend>강아지 크기</legend>
          {Object.values(PetSize).map((size, i) => (
            <label key={size} className={choiceClass}>
              <input
                id={firstId('sizes', i)}
                type="checkbox"
                checked={values.sizes.includes(size)}
                onChange={() => set({ sizes: toggle(values.sizes, size) })}
              />
              {SIZE_LABEL[size]}
            </label>
          ))}
        </fieldset>
      )}
      <fieldset className="review-form__group">
        <legend>함께 들어간 구역</legend>
        {Object.values(VisitedArea).map((area, i) => (
          <label key={area} className={choiceClass}>
            <input
              id={firstId('visitedArea', i)}
              type="radio"
              name={`${name}-visitedArea`}
              checked={values.visitedArea === area}
              onChange={() => set({ visitedArea: area })}
            />
            {AREA_LABEL[area]}
          </label>
        ))}
      </fieldset>
      <fieldset className="review-form__group">
        <legend>또 가고 싶나요?</legend>
        <label className={choiceClass}>
          <input
            id={firstId('revisit', 0)}
            type="radio"
            name={`${name}-revisit`}
            checked={values.revisit === true}
            onChange={() => set({ revisit: true })}
          />
          예
        </label>
        <label className={choiceClass}>
          <input type="radio" name={`${name}-revisit`} checked={values.revisit === false} onChange={() => set({ revisit: false })} />
          아니요
        </label>
      </fieldset>
      <label className="review-form__comment">
        한 줄 후기 (선택)
        <textarea id={firstId('comment', 0)} value={values.comment} rows={2} onChange={(e) => set({ comment: e.target.value })} />
        <span className="review-form__count" aria-hidden="true">
          {commentLength}/{REVIEW_COMMENT_MAX}
        </span>
      </label>
    </>
  )
}
