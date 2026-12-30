import { useEffect } from 'react'
import { useMapStore } from './useMapStore'

// 묶음 확대(useClusterLayer)와 같은 움직임 줄이기 규칙. 그 파일의 상수는 내보내지 않고 그 파일은 고치지 않으므로(D-1c ①) 같은 문자열을 둔다
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/**
 * [지도 넓게 보기] 처리기를 스토어에 등록한다(D-1c ⑤~⑦). 보이는 중심(focusCenter)을 고정한 채 한 단계 넓힌다.
 * - 처리기는 [map]에만 걸린 effect 안에서 한 번 만들어 등록한다(H-2). 렌더마다 새로 등록하면 넓히기 기다림이 매번 지워진다.
 * - 조회값은 여기서 정하지 않는다. setLevel 뒤 SDK의 zoom_start → idle이 KakaoMap의 기존 경로로 정한다.
 * - SDK 이벤트 구독·flags·타이머·setView는 쓰지 않는다(D-1c ⑥).
 * - map이 바뀌거나 언마운트되면 해제한다. 해제 뒤 zoomOut()은 아무 일도 하지 않는다(D-1c ⑦).
 *   "내가 등록한 것일 때만 해제" 비교는 하지 않는다. 지도는 하나뿐이다(설계 v2 2.1).
 */
export function useMapZoomer(map: kakao.maps.Map | null) {
  useEffect(() => {
    if (!map) return
    useMapStore.getState().registerZoomer(() => {
      const { lat, lng } = useMapStore.getState().focusCenter
      const anchor = new kakao.maps.LatLng(lat, lng)
      const animate = !window.matchMedia(REDUCED_MOTION_QUERY).matches
      map.setLevel(map.getLevel() + 1, { anchor, animate })
    })
    return () => useMapStore.getState().registerZoomer(null)
  }, [map])
}
