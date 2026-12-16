import { create } from 'zustand'
import { DEFAULT_CENTER, DEFAULT_RADIUS_M, type LatLng } from '../../shared/lib/geo'
import type { MapStatus } from '../../shared/lib/mapStatus'

export type { MapStatus }

type MapState = {
  /** 장소 검색 기준이 되는 지도 중심. 지도 이동이 끝날 때(idle) 갱신된다. */
  center: LatLng
  /** 중심만 옮긴다(현재 위치 적용). 반경은 그대로 두고 다음 idle에서 다시 계산된다. */
  setCenter: (center: LatLng) => void
  /** 장소 검색 반경(미터). 지도에 보이는 범위로 정해진다. */
  radius: number
  /** 화면이 반경 상한보다 넓어 일부만 조회하는지. */
  radiusClamped: boolean
  /** 지도 이동이 끝났을 때 중심과 반경을 한 번에 바꾼다. 따로 바꾸면 요청이 두 번 나간다. */
  setView: (view: { center: LatLng; radius: number; radiusClamped: boolean }) => void
  /** 사용자가 지도를 움직이거나 장소를 골랐는지. true면 늦게 온 현재 위치로 중심을 옮기지 않는다. */
  explored: boolean
  markExplored: () => void
  /** 사용자가 지도를 직접 끌었을 때. 탐색 표시에 더해 검색 라벨을 지운다. */
  markDragged: () => void
  /** 지명 검색으로 고른 곳의 이름. 지도를 직접 움직이면 지워진다. */
  searchLabel: string | null
  /** 지명 검색 결과로 지도 중심을 옮긴다. 줌은 그대로이므로 반경은 바꾸지 않는다. */
  focusLocation: (center: LatLng, label: string) => void
  /** 지명 검색으로 중심을 옮긴 횟수. 값이 바뀌면 이전 중심의 결과는 새 중심과 무관하다. */
  jumpId: number
  mapStatus: MapStatus
  setMapStatus: (status: MapStatus) => void
}

export const useMapStore = create<MapState>((set) => ({
  center: DEFAULT_CENTER,
  setCenter: (center) => set({ center }),
  radius: DEFAULT_RADIUS_M,
  radiusClamped: false,
  setView: ({ center, radius, radiusClamped }) => set({ center, radius, radiusClamped }),
  explored: false,
  markExplored: () => set({ explored: true }),
  markDragged: () => set({ explored: true, searchLabel: null }),
  searchLabel: null,
  focusLocation: (center, label) =>
    set((s) => ({ center, searchLabel: label, explored: true, jumpId: s.jumpId + 1 })),
  jumpId: 0,
  mapStatus: 'loading',
  setMapStatus: (mapStatus) => set({ mapStatus }),
}))
