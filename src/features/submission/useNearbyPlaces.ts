import {
  getGetApiPlaceSubmissionsNearbyQueryKey,
  useGetApiPlaceSubmissionsNearby,
  type SubmissionCandidate,
} from '../../shared/api'
import type { LatLng } from '../../shared/lib/geo'

/** 근처 조회 쿼리 키. attempt를 넣어 같은 좌표를 다시 확인해도 이전 결과를 쓰지 않는다. */
export function nearbyQueryKey(point: LatLng, attempt: number) {
  return [...getGetApiPlaceSubmissionsNearbyQueryKey({ lat: point.lat, lng: point.lng }), { attempt }] as const
}

const NO_POINT: LatLng = { lat: 0, lng: 0 }

/**
 * 제보 위치 근처의 이미 있는 장소 (GET /api/place-submissions/nearby).
 * 근처 확인 단계에서만 요청하고, 단계를 떠나면 결과를 버린다(gcTime 0). 순서는 응답 그대로다.
 *
 * signedIn이 거짓이면 탭 복귀·네트워크 재연결로 다시 조회하지 않는다. 제보 중 비로그인이 되면 화면을 그대로 두고
 * 요청을 보내지 않는다(디자인 2.2절). 다시 조회하면 인증이 필요한 요청이 401로 돌아와 지키던 화면이 S-07 401로 바뀐다.
 * enabled에 세션을 넣지 않은 까닭: 그러면 다시 로그인되는 순간 오래된(staleTime 0) 결과를 다시 조회한다.
 * 다시 로그인 때 자동 재조회는 결과를 버린 경우(2.2절 9.1)에만 명세에 있다.
 */
export function useNearbyPlaces(point: LatLng | null, attempt: number, signedIn: boolean) {
  const params = point ?? NO_POINT
  return useGetApiPlaceSubmissionsNearby<SubmissionCandidate[], Error>(
    { lat: params.lat, lng: params.lng },
    {
      query: {
        queryKey: nearbyQueryKey(params, attempt),
        enabled: point !== null,
        gcTime: 0,
        staleTime: 0,
        refetchOnWindowFocus: signedIn,
        refetchOnReconnect: signedIn,
        // 2xx가 아니면 fetcher가 ApiError를 던지므로 여기에는 200만 온다.
        select: (res) => (res.status === 200 ? res.data : []),
      },
    },
  )
}
