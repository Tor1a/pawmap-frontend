import { create } from 'zustand'
import { DEFAULT_CENTER, type LatLng } from '../../shared/lib/geo'

type MapState = {
  /** 장소 검색 기준이 되는 지도 중심. 지도 이동이 끝날 때(idle) 갱신된다. */
  center: LatLng
  setCenter: (center: LatLng) => void
  /** 사용자가 지도를 움직이거나 장소를 골랐는지. true면 늦게 온 현재 위치로 중심을 옮기지 않는다. */
  explored: boolean
  markExplored: () => void
}

export const useMapStore = create<MapState>((set) => ({
  center: DEFAULT_CENTER,
  setCenter: (center) => set({ center }),
  explored: false,
  markExplored: () => set({ explored: true }),
}))
