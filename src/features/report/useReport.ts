import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  ApiError,
  getGetApiPlacesIdQueryKey,
  getGetApiPlacesIdReviewSummaryQueryKey,
  getGetApiPlacesIdReviewsQueryKey,
  getGetApiPlacesQueryKey,
  postApiReports,
  type ReportRequest,
} from '../../shared/api'
import { reportTargetKey, useReportedTargets } from './reportedTargetsContext'

export interface ReportVariables {
  request: ReportRequest
  /** 재조회 범위. 리뷰 신고도 그 리뷰가 있는 장소 ID를 함께 넘긴다 */
  placeId: number
}

/** 신고한 대상을 다시 불러온다(설계 3.2). 장소: 상세 + 목록(지도 마커). 리뷰: 리뷰 목록 + 요약 + 목록(카드의 리뷰 수). */
function refetchTarget(queryClient: QueryClient, { request, placeId }: ReportVariables) {
  const keys =
    request.targetType === 'PLACE'
      ? [getGetApiPlacesIdQueryKey(placeId)]
      : [getGetApiPlacesIdReviewsQueryKey(placeId), getGetApiPlacesIdReviewSummaryQueryKey(placeId)]
  return Promise.all([...keys, getGetApiPlacesQueryKey()].map((queryKey) => queryClient.invalidateQueries({ queryKey })))
}

/**
 * 장소·리뷰 신고 (POST /api/reports, 201 본문 없음).
 * 기록과 재조회는 훅 수준 콜백에서 한다: 신고 입력이나 상세가 사라져도 요청은 끝까지 가고,
 * 접수되면 "신고함"으로 기억한다(P-C-10).
 */
export function useReport() {
  const queryClient = useQueryClient()
  const { markReported } = useReportedTargets()
  return useMutation({
    mutationFn: async ({ request }: ReportVariables): Promise<void> => {
      await postApiReports(request)
    },
    // 재조회는 기다리지 않는다. 기다리면 재조회 결과(404 등)로 신고 버튼이 먼저 사라져
    // 입력 닫기·결과 띠(mutate별 콜백)가 불리지 않는다. 순서는 명세 R-05대로 결과 표시 → 재조회다.
    onSuccess: (_data, variables) => {
      markReported(reportTargetKey(variables.request.targetType, variables.request.targetId))
      void refetchTarget(queryClient, variables)
    },
    // 404: 이미 숨겨졌거나 없어진 대상. 화면을 서버와 맞춘다. 403·409 등은 기록도 재조회도 하지 않는다.
    onError: (error, variables) => {
      if (error instanceof ApiError && error.status === 404) void refetchTarget(queryClient, variables)
    },
  })
}
