import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useSession, type Review, type ReviewSummary } from '../../shared/api'
import { LoginStart } from '../../shared/ui/LoginStart'
import { SIGN_IN_TO_REVIEW } from './labels'
import { ReviewForm } from './ReviewForm'
import { ReviewItem } from './ReviewItem'
import type { ReviewFormValues } from './reviewValues'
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

/** 내 리뷰를 다른 값으로 채운 수정 폼으로 열 때 넘기는 값 */
export type EditDraft = {
  values: ReviewFormValues
  /** 폼 맨 위 안내 문구 */
  notice?: ReactNode
}

function MyReview({ placeId, review, editDraft }: { placeId: number; review: Review; editDraft?: EditDraft }) {
  // editDraft는 한 번만 쓰는 초안이다. 그 값으로 채운 수정 폼으로 시작하고, 폼을 닫으면(취소·저장) 비운다.
  // 그 뒤 [수정]은 기존처럼 내 리뷰 값으로 연다(확정본 S-13: 고치기 버튼으로 갈 때만 입력값을 채운다).
  const [draft, setDraft] = useState(editDraft)
  const [editing, setEditing] = useState(editDraft !== undefined)
  const [confirming, setConfirming] = useState(false)
  const remove = useDeleteReview()
  // 수정 폼을 취소하면 [수정] 버튼으로 포커스를 돌려준다(디자인 팀장 결정, 일반 수정도 같음).
  const editButtonRef = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef(false)
  useEffect(() => {
    if (editing || !returnFocus.current) return
    returnFocus.current = false
    editButtonRef.current?.focus()
  }, [editing])

  const closeForm = () => {
    setDraft(undefined)
    setEditing(false)
  }

  if (editing)
    return (
      <ReviewForm
        placeId={placeId}
        review={review}
        initialValues={draft?.values}
        notice={draft?.notice}
        onDone={closeForm}
        onCancel={() => {
          returnFocus.current = true
          closeForm()
        }}
      />
    )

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
            <button
              ref={editButtonRef}
              type="button"
              className="review-button"
              onClick={() => setEditing(true)}
            >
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
function MyReviewArea({ placeId, autoOpenWrite = false, editDraft }: { placeId: number; autoOpenWrite?: boolean; editDraft?: EditDraft }) {
  const status = useSession((s) => s.status)
  const myReview = useMyReview(placeId)
  // autoOpenWrite면 내 리뷰가 없다고 확인될 때 쓰기 폼이 이미 열려 있다. 내 리뷰가 있으면 이 값은 쓰이지 않는다.
  const [writing, setWriting] = useState(autoOpenWrite)
  const hintId = useId()

  if (status === 'signedOut') {
    return (
      <>
        <p id={hintId} className="reviews__hint">
          {SIGN_IN_TO_REVIEW}
        </p>
        <LoginStart describedBy={hintId} />
      </>
    )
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
  if (myReview.data)
    return (
      <MyReview
        key={`${myReview.data.id}-${editDraft ? 'draft' : 'own'}`}
        placeId={placeId}
        review={myReview.data}
        editDraft={editDraft}
      />
    )
  if (writing) return <ReviewForm placeId={placeId} onDone={() => setWriting(false)} />
  return (
    <button type="button" className="review-button review-button--primary" onClick={() => setWriting(true)}>
      리뷰 쓰기
    </button>
  )
}

interface Props {
  placeId: number
  /** 다른 회원 리뷰마다 붙일 동작(신고 등). 내 리뷰 자리에는 붙이지 않는다. 다른 기능을 직접 import하지 않도록 조립 쪽이 넣어 준다 */
  reviewActions?: (review: Review) => ReactNode
  /** 리뷰 목록 맨 위에 둘 것(목록에서 빠진 리뷰의 신고 안내 등) */
  listTop?: ReactNode
  /** 내 리뷰가 없다고 확인되면 리뷰 쓰기 폼을 바로 연다(제보 결과 착지). 처음 그릴 때의 값만 본다 */
  autoOpenWrite?: boolean
  /** 내 리뷰를 이 값으로 채운 수정 폼으로 연다(F-S-16). 바뀌면 수정 폼을 새로 연다 */
  editDraft?: EditDraft
}

/** 장소 상세의 반려동물 리뷰: 요약, 내 리뷰, 다른 리뷰 목록. */
export function ReviewSection({ placeId, reviewActions, listTop, autoOpenWrite, editDraft }: Props) {
  const summary = useReviewSummary(placeId)
  const list = useReviewList(placeId)
  const myReviewQuery = useMyReview(placeId)
  const myReviewId = myReviewQuery.data?.id
  const signedOut = useSession((s) => s.status === 'signedOut')
  // 로그인 상태에서는 내 리뷰 조회가 성공하기 전(로딩·실패)에 내 리뷰가 목록에 섞여 보일 수 있다.
  // 그동안은 동작(신고)을 붙이지 않는다. 비로그인이면 내 리뷰가 없으므로 모든 리뷰에 붙인다.
  const canAct = signedOut || myReviewQuery.isSuccess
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
      <MyReviewArea placeId={placeId} autoOpenWrite={autoOpenWrite} editDraft={editDraft} />
      {listTop}
      {others.length > 0 && (
        <div className="reviews__list">
          {others.map((review) => (
            <ReviewItem key={review.id} review={review} actions={canAct ? reviewActions?.(review) : undefined} />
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
