import { useGetApiLocationsSearch, type LocationCandidate } from '../../shared/api'

/** 지명 검색 후보 조회 (GET /api/locations/search). query가 비어 있거나 enabled가 false면 요청하지 않는다. */
export function useLocationSearch(query: string, enabled = true) {
  return useGetApiLocationsSearch<LocationCandidate[], Error>(
    { q: query },
    {
      query: {
        // 2xx가 아니면 fetcher가 던지므로 여기에는 200만 온다. (타입을 좁히기 위한 분기)
        select: (res) => (res.status === 200 ? res.data : []),
        enabled: enabled && query.length > 0,
        staleTime: 60_000,
        // 입력 중 즉시 안내해야 하고, 실패 요청마다 서버가 카카오를 부르므로 재시도하지 않는다.
        // (앱 전역 정책은 5xx를 3번 재시도한다.)
        retry: false,
      },
    },
  )
}
