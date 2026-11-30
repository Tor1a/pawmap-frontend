import { create } from 'zustand'
import { DEFAULT_CENTER, type LatLng } from '../../shared/lib/geo'

type MapState = {
  /** 장소 검색 기준이 되는 지도 중심. 지도 이동이 끝날 때(idle) 갱신된다. */
  center: LatLng
  setCenter: (center: LatLng) => void
}

export const useMapStore = create<MapState>((set) => ({
  center: DEFAULT_CENTER,
  setCenter: (center) => set({ center }),
}))
