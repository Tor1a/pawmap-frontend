import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  getGetApiMembersMeReviewsQueryKey,
  getGetApiPlacesIdQueryKey,
  getGetApiPlacesIdReviewsQueryKey,
  getGetApiPlacesIdReviewSummaryQueryKey,
  getGetApiPlacesQueryKey,
  postApiPlaceSubmissions,
  type PlaceSubmissionRequest,
  type PlaceSubmissionResult,
} from '../../shared/api'

/**
 * 장소 제보 (POST /api/place-submissions). 재시도하지 않는다(뮤테이션 기본).
 * 201이면 그 장소의 상세·리뷰 목록·요약·내 리뷰 캐시를 지우고 장소 목록을 다시 불러온다(설계 v1 3.2절).
 * - 지우는 이유: 연결된 장소의 "내 리뷰 없음" 캐시가 남아 있으면 상세를 여는 순간 쓰기 폼이 잠깐 열린다.
 * 단계 전이는 mutate를 부르는 쪽 콜백이 한다. 여기서 목록 재조회를 기다리지 않아 그 콜백이 바로 실행된다.
 */
export function useSubmitPlace() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (request: PlaceSubmissionRequest): Promise<PlaceSubmissionResult> => {
      const res = await postApiPlaceSubmissions(request)
      // 2xx가 아니면 fetcher가 ApiError를 던지므로 여기에는 201만 온다. (타입을 좁히기 위한 분기)
      if (res.status !== 201) throw new Error('제보하지 못했습니다.')
      return res.data
    },
    onSuccess: ({ placeId }) => {
      queryClient.removeQueries({ queryKey: getGetApiPlacesIdQueryKey(placeId) })
      queryClient.removeQueries({ queryKey: getGetApiPlacesIdReviewsQueryKey(placeId) })
      queryClient.removeQueries({ queryKey: getGetApiPlacesIdReviewSummaryQueryKey(placeId) })
      queryClient.removeQueries({ queryKey: getGetApiMembersMeReviewsQueryKey({ placeId }) })
      void queryClient.invalidateQueries({ queryKey: getGetApiPlacesQueryKey() })
    },
  })
}
