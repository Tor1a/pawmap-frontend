import { ApiError, useGetApiPlacesId, type Place } from '../../shared/api'

/** 장소 상세 (GET /api/places/{id}). id가 null이면 요청하지 않는다. */
export function usePlaceDetail(id: number | null) {
  return useGetApiPlacesId<Place | null, Error>(id ?? 0, {
    query: {
      enabled: id !== null,
      select: (res) => (res.status === 200 ? res.data : null),
      // 404는 재시도해도 결과가 같다.
      retry: (failureCount, error) => !(error instanceof ApiError && error.status === 404) && failureCount < 2,
      staleTime: 60_000,
    },
  })
}
