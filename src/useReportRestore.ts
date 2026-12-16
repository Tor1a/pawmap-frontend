import { useEffect, useState } from 'react'
import { usePlaceDetail } from './features/place/usePlaceDetail'
import type { ReportSnapshot } from './features/report/reportDraft'
import { useMyReview, useReviewList } from './features/review/useReviews'

// 로그인 왕복 뒤 신고 복원 결과(설계안 3.2절). 상세·리뷰 목록·내 리뷰 쿼리를 관찰해 펼칠지(open), 못 하는지(failed) 정한다.
// 같은 쿼리 키를 상세·리뷰 화면과 함께 보므로 요청이 늘지 않는다. 응답 데이터를 상태로 복사하지 않고 판정값 하나만 고정한다.

export type ReportRestoreOutcome = 'pending' | 'open' | 'failed'

export type ReportRestoreInput = {
  target: { type: 'PLACE' } | { type: 'REVIEW'; id: number; pages: number }
  detail: { status: 'pending' } | { status: 'error' } | { status: 'success'; userSubmitted: boolean }
  /** 내 리뷰 조회(리뷰 신고만 본다). 내 리뷰 id를 알면 함께 준다 */
  myReview: { status: 'pending' } | { status: 'error' } | { status: 'success'; id: number | null }
  /** 리뷰 목록 무한 쿼리(리뷰 신고만 본다). pages는 불러온 쪽마다 리뷰 id 목록 */
  list: { status: 'pending' } | { status: 'error' } | { status: 'success'; pages: number[][]; hasNextPage: boolean }
}

/**
 * 순수 판정. 위에서부터(설계안 3.2절 표):
 * 상세 받는 중 → pending / 상세 실패(404 포함) → failed / 장소 신고: userSubmitted면 open, 아니면 failed /
 * 리뷰 신고: 내 리뷰 받는 중 → pending, 실패 → failed / 목록 실패 → failed / 받는 중 → pending /
 * 불러온 쪽 < 저장 쪽수이고 다음 쪽 있음 → pending(다음 쪽을 받는다) / 저장 쪽수 범위 안에 같은 id → open / 아니면 failed.
 * 대상이 내 리뷰면(신고 버튼이 그려지지 않는다) failed다.
 */
export function reportRestoreOutcome({ target, detail, myReview, list }: ReportRestoreInput): ReportRestoreOutcome {
  if (detail.status === 'pending') return 'pending'
  if (detail.status === 'error') return 'failed'
  if (target.type === 'PLACE') return detail.userSubmitted ? 'open' : 'failed'

  if (myReview.status === 'pending') return 'pending'
  if (myReview.status === 'error') return 'failed'
  if (list.status === 'error') return 'failed'
  if (list.status === 'pending') return 'pending'
  if (list.pages.length < target.pages && list.hasNextPage) return 'pending'
  if (myReview.id === target.id) return 'failed'
  const found = list.pages.slice(0, target.pages).some((ids) => ids.includes(target.id))
  return found ? 'open' : 'failed'
}

/** 조립 쪽이 들고 있는 복원 요청. 장소 id에 묶인다 */
export type ReportRestore = ReportSnapshot

/**
 * 복원 요청을 받아 결과를 정한다. open·failed가 되면 고정하고 더 받지 않는다(그 뒤 재조회로 대상이 빠져도 되돌리지 않는다).
 * 리뷰 신고는 저장한 쪽수까지 차례로 다음 쪽을 받는다. 같은 쪽 요청이 겹치지 않게 cancelRefetch: false로 부른다(결재 C2-5).
 * @param restore 이 장소의 복원 요청. 없으면 null
 */
export function useReportRestore(restore: ReportRestore | null, placeId: number): ReportRestoreOutcome | null {
  const detail = usePlaceDetail(placeId)
  const detailOk = detail.isSuccess && detail.data !== null
  const reviewTarget = restore?.targetType === 'REVIEW'
  // 상세가 성공한 뒤에만 받는다(장소 404면 리뷰 요청이 나가지 않는다, 명세 R-10 "상세를 먼저").
  const list = useReviewList(placeId, { enabled: detailOk })
  const myReview = useMyReview(placeId)
  // 고정한 판정. 어느 복원 요청의 것인지 함께 둬서, 요청이 바뀌면(다른 장소·지움) 따라가지 않는다.
  const [decided, setDecided] = useState<{ for: ReportRestore; outcome: ReportRestoreOutcome } | null>(null)
  const fixed = decided && decided.for === restore ? decided.outcome : null

  const live: ReportRestoreOutcome | null = restore
    ? reportRestoreOutcome({
        target: restore.targetType === 'REVIEW' ? { type: 'REVIEW', id: restore.targetId, pages: restore.pages ?? 1 } : { type: 'PLACE' },
        detail: detail.isPending
          ? { status: 'pending' }
          : detail.isError || !detail.data
            ? { status: 'error' }
            : { status: 'success', userSubmitted: detail.data.userSubmitted },
        myReview: myReview.isError
          ? { status: 'error' }
          : myReview.data === undefined
            ? { status: 'pending' }
            : { status: 'success', id: myReview.data?.id ?? null },
        list: list.isError
          ? { status: 'error' }
          : !list.data
            ? { status: 'pending' }
            : { status: 'success', pages: list.data.pages.map((page) => page.items.map((r) => r.id)), hasNextPage: list.hasNextPage },
      })
    : null

  // 렌더 중 상태 조정으로 고정한다(이펙트를 거치지 않아 한 번 더 그리는 사이 판정이 흔들리지 않는다).
  if (restore && fixed === null && (live === 'open' || live === 'failed')) setDecided({ for: restore, outcome: live })

  const loaded = list.data?.pages.length ?? 0
  // 목록 조회가 실패한 상태면 다음 쪽을 다시 요청하지 않는다. 내 리뷰가 늦으면 판정이 pending에 머물러
  // '받는 중'이 끝날 때마다 같은 쪽을 거듭 요청할 수 있다(Codex 3 #3). 판정은 내 리뷰가 온 뒤 목록 오류로 failed가 된다.
  const wantNext =
    fixed === null && reviewTarget && live === 'pending' && list.data !== undefined && !list.isError && loaded < (restore?.pages ?? 1)
  const { hasNextPage, isFetching, fetchNextPage } = list
  useEffect(() => {
    if (wantNext && hasNextPage && !isFetching) void fetchNextPage({ cancelRefetch: false })
  }, [wantNext, hasNextPage, isFetching, fetchNextPage])

  if (!restore) return null
  return fixed ?? live
}
