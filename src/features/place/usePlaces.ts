import { useGetApiPlaces, type GetApiPlacesParams, type PetType, type Place } from '../../shared/api'
import { DEFAULT_RADIUS_M, roundCoord, type LatLng } from '../../shared/lib/geo'

type Params = {
  center: LatLng
  petType?: PetType
  radius?: number
}

/** 지도 중심 기준 반경 내 반려동물 동반 장소 목록 (GET /api/places). */
export function usePlaces({ center, petType, radius = DEFAULT_RADIUS_M }: Params) {
  return useGetApiPlaces<Place[], Error>(
    { lat: roundCoord(center.lat), lng: roundCoord(center.lng), radius, petType },
    {
      query: {
        // 2xx가 아니면 fetcher가 ApiError를 던지므로 여기에는 200만 온다. (타입을 좁히기 위한 분기)
        select: (res) => (res.status === 200 ? res.data : []),
        // 지도를 옮겨 다시 불러오는 동안 이전 목록을 유지해 깜빡임을 줄인다.
        // 필터가 바뀌면 조건에 맞지 않는 장소를 고를 수 있으므로 유지하지 않는다.
        placeholderData: (previousData, previousQuery) => {
          // 생성된 쿼리 키는 ['/api/places', params] 형태다 (getGetApiPlacesQueryKey).
          const previousParams = previousQuery?.queryKey[1] as GetApiPlacesParams | undefined
          return previousParams?.petType === petType ? previousData : undefined
        },
        staleTime: 30_000,
      },
    },
  )
}
