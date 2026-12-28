import { useMapStore } from './features/map/useMapStore'
import { usePlaceDetail } from './features/place/usePlaceDetail'
import { PIN_LABEL } from './features/submission/copy'
import type { SubmissionSnapshot } from './features/submission/submissionFlow'
import { useSubmissionFlow } from './features/submission/useSubmissionFlow'
import type { Place } from './shared/api'
import type { LatLng } from './shared/lib/geo'
import type { Landing } from './useLanding'

type Options = {
  places: Place[] | undefined
  selectedPlaceId: number | null
  /** 장소 상세를 연다(선택 + 스크롤). 근처 항목·마커로 제보를 닫고 갈 때 쓴다 */
  openPlace: (id: number, from?: 'exit') => void
  /** 선택 장소를 해제한다(P-C-09) */
  clearSelection: () => void
  /** 제보 결과 착지(S-11~S-13)를 정한다 */
  land: (landing: NonNullable<Landing>) => void
  /** 진입점을 누르면 결과 띠를 내린다 */
  clearLanding: () => void
}

/**
 * 제보 흐름(features/submission)을 지도·머리·사이드바에 잇는다(설계 v1 2.3절의 App 쪽 계약).
 * 화면 규칙은 feature에 두고, 여기서는 상태를 나눠 주고 이벤트를 다른 feature 동작으로 잇기만 한다.
 */
export function useSubmissionAssembly({ places, selectedPlaceId, openPlace, clearSelection, land, clearLanding }: Options) {
  const mapStatus = useMapStore((s) => s.mapStatus)

  const submission = useSubmissionFlow({
    // 제보 좌표는 보이는 중심(초점 영역 가운데 = 가운데 핀 끝)이다. 조회 중심(center)은 가상 틀 기준이라 다를 수 있다.
    readCenter: () => useMapStore.getState().focusCenter,
    onStart: clearSelection,
    onExit: (exit) => {
      if (exit.kind === 'place') {
        openPlace(exit.placeId, 'exit')
        // 근처 항목을 고른 것만 결과 착지(S-12)다. 마커로 나간 것은 평소 장소 선택과 같다.
        if (exit.via === 'nearby') land({ placeId: exit.placeId, kind: 'picked' })
      }
      // 등록(또는 연결)되면 그 장소 상세를 열고 결과 띠를 띄운다(S-11, S-13).
      if (exit.kind === 'submitted') {
        openPlace(exit.result.placeId)
        land({ placeId: exit.result.placeId, kind: exit.result.linkedToExisting ? 'linked' : 'new', draft: exit.review })
      }
    },
    // 검색 라벨·jumpId는 건드리지 않고 중심만 되돌린다.
    onRecenter: (point) => useMapStore.getState().setCenter(point),
  })
  const { flow, session } = submission
  const active = flow.step !== 'idle'

  // 목록에 없는 장소(필터·반경 밖)를 열면 상세 좌표로 지도를 옮긴다. 상세와 같은 쿼리라 요청이 늘지 않는다.
  const detail = usePlaceDetail(selectedPlaceId)
  const inList = places?.some((p) => p.id === selectedPlaceId) ?? false
  const selectedPosition: LatLng | undefined =
    !inList && detail.data && detail.data.id === selectedPlaceId ? { lat: detail.data.lat, lng: detail.data.lng } : undefined

  // 좁은 화면 배치: 위치 고르기는 지도를 크게(비로그인도 같다. [로그인]은 아래 막대 안 C-01 띠에 있다, C1b), 그 뒤 단계는 머리를 접는다.
  // .layout--picking 규칙은 모두 모바일 폭 안에 있어 데스크톱 화면은 그대로다.
  const layoutClass = flow.step === 'pick' ? 'layout--picking' : flow.step === 'nearby' || flow.step === 'form' ? 'layout--submitting' : ''

  return {
    submission,
    active,
    layoutClass,
    /** 비로그인으로 진입점을 눌렀을 때의 S-02 띠 요청 번호. 0이면 띠 없음 */
    signInNotice: flow.step === 'idle' && session === 'signedOut' ? flow.signInNotice : 0,
    /** 다음 행동(다른 장소 선택, 상세 닫기, 검색, 필터)에서 S-02 띠를 내린다 */
    clearSignInNotice: submission.clearSignInNotice,
    /**
     * 로그인 왕복 뒤 제보 초안을 되살린다(설계안 2.2절).
     * 늦게 온 현재 위치가 지도를 옮기지 않게 먼저 탐색 표시를 하고, 지도 중심을 저장한 좌표로 옮긴다.
     * S-03이면 중심이 저장한 핀이 되고, S-04면 근처 확인 핀이 있는 곳이 보인다. 지도 준비와 상관없이 되살린다(설계 Q13).
     */
    restore: (snapshot: SubmissionSnapshot) => {
      const map = useMapStore.getState()
      map.markExplored()
      map.setCenter({ ...snapshot.point })
      submission.restore(snapshot)
    },
    /**
     * 제보 중 마커 클릭은 선택하지 않고 중단 규칙으로 보낸다(P-C-06). 전송 중이면 무시한다(S-10). 가로챘으면 true.
     */
    interceptPlace: (id: number) => {
      if (!active) return false
      submission.requestExit({ kind: 'place', placeId: id, via: 'marker' })
      return true
    },
    header: {
      entry: {
        session,
        mapStatus,
        active,
        onStart: () => {
          clearLanding()
          submission.start()
        },
      },
      // 위치 고르기(데스크톱)에서는 검색으로 지도를 옮길 수 있다. 그 뒤 단계에서는 막는다(P-C-07).
      searchDisabled: flow.step === 'nearby' || flow.step === 'form',
      filterDisabled: active,
    },
    map: {
      selectedPosition,
      centerPin: flow.step === 'pick' ? { label: PIN_LABEL } : undefined,
      pinned: flow.step === 'nearby' || flow.step === 'form' ? { position: flow.point, label: PIN_LABEL } : undefined,
      // 제보 중에는 묶음 동그라미를 눌러도 확대하지 않는다(F-6).
      clustersInert: active,
    },
  }
}
