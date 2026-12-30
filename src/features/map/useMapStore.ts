import { create } from 'zustand'
import { DEFAULT_CENTER, DEFAULT_RADIUS_M, type LatLng } from '../../shared/lib/geo'
import type { MapStatus } from '../../shared/lib/mapStatus'

export type { MapStatus }

/** 이동 처리기가 지도를 옮긴 뒤 돌려주는 값. 조회 중심·반경과 보이는 중심을 한 번에 정한다 */
export type MoveResult = { center: LatLng; radius: number; radiusClamped: boolean; focusCenter: LatLng }

/** 지도를 target으로 옮기는 처리기. 지도(KakaoMap)가 만들어질 때 등록한다 */
export type MapMover = (target: LatLng) => MoveResult

type MapState = {
  /** 장소 검색 기준이 되는 조회 중심. 지도 이동이 끝날 때(idle) 갱신된다. */
  center: LatLng
  /**
   * 지도를 target으로 옮겨 달라는 요청(현재 위치, 제보 되돌리기·복원). 줌은 그대로다.
   * 지도가 있으면 처리기가 옮기고 조회 중심·반경을 한 번에 정한다. 지도가 없으면 조회 중심과 보이는 중심만 target으로 둔다.
   */
  setCenter: (center: LatLng) => void
  /** 장소 검색 반경(미터). 지도에 보이는 범위로 정해진다. */
  radius: number
  /** 화면이 반경 상한보다 넓어 일부만 조회하는지. */
  radiusClamped: boolean
  /** 지도 이동이 끝났을 때 중심과 반경을 한 번에 바꾼다. 따로 바꾸면 요청이 두 번 나간다. focusCenter를 주면 함께 바꾼다. */
  setView: (view: { center: LatLng; radius: number; radiusClamped: boolean; focusCenter?: LatLng }) => void
  /** 보이는 중심: 초점 영역 가운데의 지리 좌표. 제보 위치 확정이 읽고, 지도를 다시 만들 때 첫 중심이 된다. */
  focusCenter: LatLng
  setFocusCenter: (focusCenter: LatLng) => void
  /** 지금 등록된 이동 처리기. 직접 부르지 말고 setCenter·focusLocation을 쓴다 */
  mover: MapMover | null
  /** 이동 처리기를 등록한다. null이면 해제 */
  registerMover: (mover: MapMover | null) => void
  /** [지도 넓게 보기] 처리기(보이는 중심을 고정한 채 한 단계 넓힘). 지도(useMapZoomer)가 등록한다. 직접 부르지 말고 zoomOut을 쓴다 */
  zoomer: (() => void) | null
  registerZoomer: (zoomer: (() => void) | null) => void
  /** 지도를 한 단계 넓힌다. 처리기가 없으면 아무것도 하지 않는다. 조회값은 바꾸지 않는다(이동이 끝난 idle이 정함, D-1c ④) */
  zoomOut: () => void
  /** 사용자가 지도를 움직이거나 장소를 골랐는지. true면 늦게 온 현재 위치로 중심을 옮기지 않는다. */
  explored: boolean
  markExplored: () => void
  /** 사용자가 지도를 직접 끌었을 때. 탐색 표시에 더해 검색 라벨을 지운다. */
  markDragged: () => void
  /** 지명 검색으로 고른 곳의 이름. 지도를 직접 움직이면 지워진다. */
  searchLabel: string | null
  /** 지명 검색 결과로 지도를 옮겨 달라는 요청. 줌은 그대로다. 지도가 없으면 반경은 바꾸지 않는다. */
  focusLocation: (center: LatLng, label: string) => void
  /** 지명 검색으로 중심을 옮긴 횟수. 값이 바뀌면 이전 중심의 결과는 새 중심과 무관하다. */
  jumpId: number
  mapStatus: MapStatus
  setMapStatus: (status: MapStatus) => void
}

export const useMapStore = create<MapState>((set, get) => {
  /** 처리기가 있으면 지도를 옮기고 그 결과를, 없으면 조회 중심·보이는 중심만 target으로 바꾼 값을 돌려준다 */
  const move = (target: LatLng): Partial<MapState> => {
    const mover = get().mover
    return mover ? mover(target) : { center: target, focusCenter: target }
  }
  return {
    center: DEFAULT_CENTER,
    setCenter: (center) => set(move(center)),
    radius: DEFAULT_RADIUS_M,
    radiusClamped: false,
    setView: ({ center, radius, radiusClamped, focusCenter }) =>
      set(focusCenter ? { center, radius, radiusClamped, focusCenter } : { center, radius, radiusClamped }),
    focusCenter: DEFAULT_CENTER,
    setFocusCenter: (focusCenter) => set({ focusCenter }),
    mover: null,
    registerMover: (mover) => set({ mover }),
    zoomer: null,
    registerZoomer: (zoomer) => set({ zoomer }),
    zoomOut: () => {
      const zoomer = get().zoomer
      if (!zoomer) return
      get().markExplored()
      zoomer()
    },
    explored: false,
    markExplored: () => set({ explored: true }),
    markDragged: () => set({ explored: true, searchLabel: null }),
    searchLabel: null,
    focusLocation: (center, label) => {
      const moved = move(center)
      set((s) => ({ ...moved, searchLabel: label, explored: true, jumpId: s.jumpId + 1 }))
    },
    jumpId: 0,
    mapStatus: 'loading',
    setMapStatus: (mapStatus) => set({ mapStatus }),
  }
})
