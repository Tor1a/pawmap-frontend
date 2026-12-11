import type { ReactNode } from 'react'
import type { Review } from '../../shared/api'
import { AREA_LABEL, PET_LABEL, SIZE_LABEL } from './labels'

/** "강아지·소형 · 실내까지 · 또 가고 싶어요" */
function reviewTags(review: Review): string {
  const pets = [...review.pets.map((p) => PET_LABEL[p]), ...review.sizes.map((s) => SIZE_LABEL[s])].join('·')
  return [pets, AREA_LABEL[review.visitedArea], review.revisit ? '또 가고 싶어요' : '또 가진 않을래요'].join(' · ')
}

function formatDate(iso: string, now = new Date()): string {
  const date = new Date(iso)
  const monthDay = `${date.getMonth() + 1}월 ${date.getDate()}일`
  return date.getFullYear() === now.getFullYear() ? monthDay : `${date.getFullYear()}년 ${monthDay}`
}

interface Props {
  review: Review
  /** 접근성 이름. 내 리뷰는 "내 리뷰" */
  label?: string
  /** 수정·삭제 버튼 등 */
  actions?: ReactNode
}

export function ReviewItem({ review, label, actions }: Props) {
  return (
    <article className="review" aria-label={label ?? `${review.nickname}님의 리뷰`}>
      <p className="review__meta">
        <span className="review__author">{review.nickname}</span>
        <time dateTime={review.createdAt}>{formatDate(review.createdAt)}</time>
      </p>
      <p className="review__tags">{reviewTags(review)}</p>
      {review.comment && <p className="review__comment">{review.comment}</p>}
      {review.hidden && <p className="review__hidden">신고가 쌓여 다른 사람에게 보이지 않아요.</p>}
      {actions}
    </article>
  )
}
