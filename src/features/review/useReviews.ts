import { useInfiniteQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  deleteApiReviewsId,
  getApiPlacesIdReviews,
  getGetApiPlacesIdReviewsQueryKey,
  postApiPlacesIdReviews,
  putApiReviewsId,
  useGetApiMembersMeReviews,
  useGetApiPlacesIdReviewSummary,
  useSession,
  type Review,
  type ReviewRequest,
  type ReviewSummary,
} from '../../shared/api'

export const REVIEW_PAGE_SIZE = 10

/** 리뷰 요약 (GET /api/places/{id}/review-summary). */
export function useReviewSummary(placeId: number) {
  return useGetApiPlacesIdReviewSummary<ReviewSummary | undefined, Error>(placeId, {
    query: { select: (res) => (res.status === 200 ? res.data : undefined) },
  })
}

/** 장소 리뷰 목록 무한 쿼리 키. 로그인 왕복 신고 초안이 떠날 때 불러와 둔 쪽수를 읽는 데도 쓴다. */
export function reviewListQueryKey(placeId: number) {
  return [...getGetApiPlacesIdReviewsQueryKey(placeId, { size: REVIEW_PAGE_SIZE }), 'infinite'] as const
}

/**
 * 장소 리뷰 목록 (GET /api/places/{id}/reviews). 최신순으로 10개씩 이어 받는다.
 * @param options.enabled 거짓이면 요청하지 않는다(신고 복원은 상세가 성공한 뒤에 받는다, 설계안 3.2절)
 */
export function useReviewList(placeId: number, { enabled = true }: { enabled?: boolean } = {}) {
  return useInfiniteQuery({
    queryKey: reviewListQueryKey(placeId),
    enabled,
    queryFn: async ({ pageParam }) => {
      const res = await getApiPlacesIdReviews(placeId, { page: pageParam, size: REVIEW_PAGE_SIZE })
      // 2xx가 아니면 fetcher가 ApiError를 던지므로 여기에는 200만 온다. (타입을 좁히기 위한 분기)
      if (res.status !== 200) throw new Error('리뷰 목록을 불러오지 못했습니다.')
      return res.data
    },
    initialPageParam: 0,
    getNextPageParam: (last) => ((last.page + 1) * last.size < last.totalElements ? last.page + 1 : undefined),
  })
}

/**
 * 이 장소에 대한 내 리뷰 (GET /api/members/me/reviews). 로그인 상태에서만 요청한다.
 * @returns 내 리뷰, 없으면 null, 아직 모르면 undefined
 */
export function useMyReview(placeId: number) {
  const signedIn = useSession((s) => s.status === 'signedIn')
  const query = useGetApiMembersMeReviews<Review | null, Error>(
    { placeId },
    { query: { enabled: signedIn, select: (res) => (res.status === 200 ? (res.data.items[0] ?? null) : null) } },
  )
  return signedIn ? query : { ...query, data: undefined }
}

/** 리뷰를 바꾸면 장소 목록 카드 요약·상세·리뷰 목록·요약과 내 리뷰를 다시 불러온다. */
function invalidateReviewQueries(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: (query) => {
      const key = query.queryKey[0]
      return typeof key === 'string' && (key.startsWith('/api/places') || key === '/api/members/me/reviews')
    },
  })
}

/**
 * 리뷰 쓰기(reviewId 없음) 또는 수정(reviewId 있음).
 * onSaved는 훅 수준에서 부른다: 저장 뒤 내 리뷰를 다시 불러오면서 폼이 먼저 사라져도 호출된다.
 */
export function useSaveReview(placeId: number, reviewId: number | undefined, onSaved: () => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (request: ReviewRequest): Promise<void> => {
      if (reviewId === undefined) await postApiPlacesIdReviews(placeId, request)
      else await putApiReviewsId(reviewId, request)
    },
    // 새 내용을 받아 온 뒤 폼을 닫아, 닫힌 순간 예전 내용이 보이지 않게 한다.
    onSuccess: async () => {
      await invalidateReviewQueries(queryClient)
      onSaved()
    },
    // 409(이미 씀) 등 실패해도 내 리뷰를 다시 불러와 화면을 서버와 맞춘다.
    onError: () => invalidateReviewQueries(queryClient),
  })
}

export function useDeleteReview() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (reviewId: number) => deleteApiReviewsId(reviewId),
    onSettled: () => invalidateReviewQueries(queryClient),
  })
}
