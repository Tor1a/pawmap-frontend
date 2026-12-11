import { useState } from 'react'
import { useSession, type Review, type ReviewSummary } from '../../shared/api'
import { ReviewForm } from './ReviewForm'
import { ReviewItem } from './ReviewItem'
import { useDeleteReview, useMyReview, useReviewList, useReviewSummary } from './useReviews'

function SummaryView({ summary }: { summary: ReviewSummary }) {
  const { pets, sizes, visitedAreas: areas } = summary
  return (
    <ul className="review-summary">
      <li>{`강아지 ${pets.DOG} · 고양이 ${pets.CAT}`}</li>
      <li>{`소형 ${sizes.SMALL} · 중형 ${sizes.MEDIUM} · 대형 ${sizes.LARGE}`}</li>
      <li>{`실내까지 ${areas.INDOOR} · 야외만 ${areas.OUTDOOR_ONLY} · 일부 구역 ${areas.PARTIAL}`}</li>
      <li>{`또 가고 싶어요 ${summary.revisitCount}/${summary.reviewCount}`}</li>
    </ul>
  )
}

function MyReview({ placeId, review }: { placeId: number; review: Review }) {
  const [editing, setEditing] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const remove = useDeleteReview()

  if (editing) return <ReviewForm placeId={placeId} review={review} onDone={() => setEditing(false)} />

  return (
    <ReviewItem
      review={review}
      label="내 리뷰"
      actions={
        confirming ? (
          <div className="review__actions">
            <span>정말 삭제할까요?</span>
            <button type="button" className="review-button review-button--danger" disabled={remove.isPending} onClick={() => remove.mutate(review.id)}>
              삭제하기
            </button>
            <button type="button" className="review-button" disabled={remove.isPending} onClick={() => setConfirming(false)}>
              취소
            </button>
            {remove.isError && <span role="alert">삭제하지 못했어요. 다시 시도해 주세요.</span>}
          </div>
        ) : (
          <div className="review__actions">
            <button type="button" className="review-button" onClick={() => setEditing(true)}>
              수정
            </button>
            <button type="button" className="review-button" onClick={() => setConfirming(true)}>
              삭제
            </button>
          </div>
        )
      }
    />
  )
}

/** 내 리뷰 자리: 로그아웃이면 안내, 로그인했으면 내 리뷰 또는 "리뷰 쓰기". */
function MyReviewArea({ placeId }: { placeId: number }) {
  const status = useSession((s) => s.status)
  const myReview = useMyReview(placeId)
  const [writing, setWriting] = useState(false)

  if (status === 'signedOut') {
    return <p className="reviews__hint">리뷰를 쓰려면 위의 '로그인'을 눌러 주세요.</p>
  }
  if (myReview.isError) {
    return (
      <p className="reviews__error" role="alert">
        내 리뷰를 불러오지 못했어요.{' '}
        <button type="button" className="review-button" onClick={() => void myReview.refetch()}>
          다시 시도
        </button>
      </p>
    )
  }
  if (myReview.data === undefined) return null
  if (myReview.data) return <MyReview key={myReview.data.id} placeId={placeId} review={myReview.data} />
  if (writing) return <ReviewForm placeId={placeId} onDone={() => setWriting(false)} />
  return (
    <button type="button" className="review-button review-button--primary" onClick={() => setWriting(true)}>
      리뷰 쓰기
    </button>
  )
}

/** 장소 상세의 반려동물 리뷰: 요약, 내 리뷰, 다른 리뷰 목록. */
export function ReviewSection({ placeId }: { placeId: number }) {
  const summary = useReviewSummary(placeId)
  const list = useReviewList(placeId)
  const myReviewId = useMyReview(placeId).data?.id
  // 내 리뷰는 위에 따로 보여 주므로 목록에서 뺀다.
  const others = (list.data?.pages.flatMap((page) => page.items) ?? []).filter((r) => r.id !== myReviewId)
  const count = summary.data?.reviewCount

  return (
    <section className="reviews" aria-labelledby={`reviews-title-${placeId}`}>
      <h3 id={`reviews-title-${placeId}`} className="reviews__title">
        {count === undefined ? '반려동물 리뷰' : `반려동물 리뷰 (${count})`}
      </h3>
      {summary.data && (summary.data.reviewCount > 0 ? <SummaryView summary={summary.data} /> : <p className="reviews__empty">아직 리뷰가 없어요.</p>)}
      {summary.isError && <p role="alert">리뷰를 불러오지 못했어요.</p>}
      <MyReviewArea placeId={placeId} />
      {others.length > 0 && (
        <div className="reviews__list">
          {others.map((review) => (
            <ReviewItem key={review.id} review={review} />
          ))}
        </div>
      )}
      {list.isError && (
        <p className="reviews__error" role="alert">
          리뷰 목록을 불러오지 못했어요.{' '}
          <button type="button" className="review-button" onClick={() => void list.refetch()}>
            다시 시도
          </button>
        </p>
      )}
      {list.hasNextPage && (
        <button type="button" className="review-button" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          더 보기
        </button>
      )}
    </section>
  )
}
