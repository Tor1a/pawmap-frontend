import { useCallback, useEffect, useRef } from 'react'
import { useGetApiPlaces, type getApiPlacesResponse, type GetApiPlacesParams, type Place } from '../../shared/api'
import { DEFAULT_RADIUS_M, roundCoord, type LatLng } from '../../shared/lib/geo'
import type { PlaceFilters } from './usePlaceFilters'

type Params = {
  center: LatLng
  radius?: number
  /** 값이 바뀌면 중심이 멀리 점프한 것이므로 이전 중심의 목록을 유지하지 않는다. */
  jumpId?: number
  filters: PlaceFilters
}

/**
 * 장소가 화면 필터(업종·대형견 가능·추가 요금 없음·전용만)에 맞는지. 필터 조건식은 이 함수 한 곳에만 둔다.
 * petType은 서버가 이미 걸렀으므로 보지 않는다.
 */
export function matchesPlaceFilters(place: Place, f: PlaceFilters): boolean {
  return (
    (f.category === undefined || place.category === f.category) &&
    (!f.largeDogOk || place.sizeAllowance === 'LARGE_OK' || place.sizeAllowance === 'CONDITIONAL') &&
    (!f.noExtraFee || place.extraFeeStatus === 'NONE') &&
    (!f.dedicatedOnly || place.petDedicated)
  )
}

/**
 * 조회 결과. all은 서버가 준 목록(화면 필터 전) 그대로, filtered는 화면 필터로 거른 목록이다.
 * 핀·목록은 filtered를 쓰고, 빈 결과의 원인 판정·[끄기] 곳 수만 all을 쓴다(설계 v2 1.2).
 */
export type PlacesData = { all: Place[]; filtered: Place[] }

/**
 * 지도 중심 기준 반경 내 반려동물 동반 장소 목록 (GET /api/places).
 * data.filtered는 화면 필터로 이미 거른 목록이라 핀·목록이 같은 결과를 쓴다.
 * 화면 필터는 쿼리 키에 넣지 않으므로 바꿔도 다시 조회하지 않는다(select만 다시 계산).
 * 같은 응답·같은 필터로 다시 렌더하면 select를 다시 부르지 않아 filtered도 같은 배열이다(H-5).
 */
export function usePlaces({ center, radius = DEFAULT_RADIUS_M, jumpId = 0, filters }: Params) {
  const { petType, category, largeDogOk, noExtraFee, dedicatedOnly } = filters
  // 현재 캐시된 목록이 어느 점프 시점에 받은 것인지.
  const dataJumpId = useRef(jumpId)

  const select = useCallback(
    // 2xx가 아니면 fetcher가 ApiError를 던지므로 여기에는 200만 온다. (타입을 좁히기 위한 분기)
    (res: getApiPlacesResponse): PlacesData => {
      const all = res.status === 200 ? res.data : []
      const filtered = all.filter((place) => matchesPlaceFilters(place, { petType, category, largeDogOk, noExtraFee, dedicatedOnly }))
      return { all, filtered }
    },
    [petType, category, largeDogOk, noExtraFee, dedicatedOnly],
  )

  const query = useGetApiPlaces<PlacesData, Error>(
    { lat: roundCoord(center.lat), lng: roundCoord(center.lng), radius, petType },
    {
      query: {
        select,
        // 지도를 옮겨 다시 불러오는 동안 이전 목록을 유지해 깜빡임을 줄인다.
        // 반려동물 종류가 바뀌면 다른 조회 결과이므로 유지하지 않는다.
        // 화면 필터는 select가 이전 목록에도 적용되므로 유지해도 조건에 안 맞는 장소가 보이지 않는다.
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
