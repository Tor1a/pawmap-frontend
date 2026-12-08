import { useEffect, useRef } from 'react'
import { useGetApiPlaces, type GetApiPlacesParams, type PetType, type Place } from '../../shared/api'
import { DEFAULT_RADIUS_M, roundCoord, type LatLng } from '../../shared/lib/geo'

type Params = {
  center: LatLng
  petType?: PetType
  radius?: number
  /** 값이 바뀌면 중심이 멀리 점프한 것이므로 이전 중심의 목록을 유지하지 않는다. */
  jumpId?: number
}

/** 지도 중심 기준 반경 내 반려동물 동반 장소 목록 (GET /api/places). */
export function usePlaces({ center, petType, radius = DEFAULT_RADIUS_M, jumpId = 0 }: Params) {
  // 현재 캐시된 목록이 어느 점프 시점에 받은 것인지.
  const dataJumpId = useRef(jumpId)
  const query = useGetApiPlaces<Place[], Error>(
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
          if (dataJumpId.current !== jumpId) return undefined
          return previousParams?.petType === petType ? previousData : undefined
        },
        staleTime: 30_000,
      },
    },
  )

  const settled = query.data !== undefined && !query.isPlaceholderData
  useEffect(() => {
    if (settled) dataJumpId.current = jumpId
  }, [settled, jumpId])

  return query
}
