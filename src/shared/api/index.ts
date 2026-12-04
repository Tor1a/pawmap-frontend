// 기능(feature)에서는 이 파일을 통해서만 API 타입·훅을 가져온다.
export { PetPolicyScope, PetType, useGetApiPlaces, useGetApiPlacesId } from './generated/pawmap'
export type { GetApiPlacesParams, PetPolicy, Place } from './generated/pawmap'
export { ApiError } from './fetcher'
