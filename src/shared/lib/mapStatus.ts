/** 카카오맵 SDK 상태. 앱 키가 없으면 error다. 제보 진입점이 지도가 뜬 뒤에만 눌리게 하는 데 쓴다. */
export type MapStatus = 'loading' | 'ready' | 'error'
