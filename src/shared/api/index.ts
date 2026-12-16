// 기능(feature)에서는 이 파일을 통해서만 API 타입·훅을 가져온다.
export { ExtraFeeStatus, LocationCandidateKind, PetPolicySource, PetPolicyScope, PetType, PlaceCategory, SizeAllowance, useGetApiLocationsSearch, useGetApiPlaces, useGetApiPlacesId } from './generated/pawmap'
export type { GetApiLocationsSearchParams, GetApiPlacesParams, getApiPlacesResponse, LocationCandidate, PetPolicy, Place, ReviewSummary } from './generated/pawmap'
export { ApiError } from './fetcher'
export { refreshSession, useSession } from './session'
export type { SessionStatus } from './session'
export { getGetApiMembersMeQueryKey, postApiAuthLogout, postApiAuthProviderLogin, useGetApiMembersMe } from './generated/pawmap'
export type { LoginResponse, MemberSummary } from './generated/pawmap'
export {
  deleteApiReviewsId,
  getApiPlacesIdReviews,
  getGetApiMembersMeReviewsQueryKey,
  getGetApiPlacesIdReviewsQueryKey,
  PetSize,
  postApiPlacesIdReviews,
  putApiReviewsId,
  useGetApiMembersMeReviews,
  useGetApiPlacesIdReviewSummary,
  VisitedArea,
} from './generated/pawmap'
export type { Review, ReviewPage, ReviewRequest } from './generated/pawmap'
export { postApiReports, ReportRequestReason, ReportRequestTargetType } from './generated/pawmap'
export type { ReportRequest } from './generated/pawmap'
// 제보·신고 전송은 생성 요청 함수를 feature 훅의 useMutation으로 감싼다. 생성된 usePost*는 useQuery 기반이라 내보내지 않는다.
export { PlaceSubmissionRequestCategory, postApiPlaceSubmissions, useGetApiPlaceSubmissionsNearby } from './generated/pawmap'
export type { PlaceSubmissionRequest, PlaceSubmissionResult, SubmissionCandidate } from './generated/pawmap'
// 제보·신고 뒤 무효화에 쓰는 쿼리 키
export {
  getGetApiPlacesIdQueryKey,
  getGetApiPlacesIdReviewSummaryQueryKey,
  getGetApiPlacesQueryKey,
  getGetApiPlaceSubmissionsNearbyQueryKey,
} from './generated/pawmap'
