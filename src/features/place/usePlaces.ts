import { keepPreviousData } from '@tanstack/react-query'
import { useGetApiPlaces, type PetType, type Place } from '../../shared/api'
import { DEFAULT_RADIUS_M, roundCoord, type LatLng } from '../../shared/lib/geo'

type Params = {
  center: LatLng
  petType?: PetType
  radius?: number
}

/** 지도 중심 기준 반경 내 반려동물 동반 장소 목록 (GET /api/places). */
export function usePlaces({ center, petType, radius = DEFAULT_RADIUS_M }: Params) {
  return useGetApiPlaces<Place[]>(
    { lat: roundCoord(center.lat), lng: roundCoord(center.lng), radius, petType },
    {
      query: {
        select: (res) => res.data,
        // 지도를 옮겨 다시 불러오는 동안 이전 목록을 유지해 깜빡임을 줄인다.
        placeholderData: keepPreviousData,
        staleTime: 30_000,
      },
    },
  )
}
