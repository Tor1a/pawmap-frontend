import { useEffect, useRef, useState } from 'react'
import { useRefreshMemberOnSignIn, useRestoreSession } from './features/auth/useAuthActions'
import { KakaoMap } from './features/map/KakaoMap'
import { useCurrentLocation } from './features/map/useCurrentLocation'
import { useMapStore } from './features/map/useMapStore'
import { PlaceList } from './features/place/PlaceList'
import { usePlaces } from './features/place/usePlaces'
import { useSelectionScroll } from './features/place/useSelectionScroll'
import { SubmissionListEntry, SubmissionSignInBand } from './features/submission/SubmissionEntry'
import { SubmissionPanel } from './features/submission/SubmissionPanel'
import type { LocationCandidate, PetType } from './shared/api'
import { watchBfcacheReturn } from './shared/lib/loginDraft'
import { SidebarDetail, type SidebarDetailHandle } from './SidebarDetail'
import { SidebarHeader } from './SidebarHeader'
import { useLanding } from './useLanding'
import { useLoginDraft } from './useLoginDraft'
import type { ReportRestore } from './useReportRestore'
import { useSubmissionAssembly } from './useSubmissionAssembly'

// 지도(features/map)와 장소(features/place)를 조립하는 화면.
// 두 기능은 서로를 import하지 않고, 이 컴포넌트가 props로 연결한다.
export function AppLayout() {
  useRestoreSession()
  // 페이지 안에서 다시 로그인되면 회원 정보를 다시 받는다(설계 R7, 결재 C1). 앱에 한 번만 건다.
  useRefreshMemberOnSignIn()
  // bfcache로 돌아오면 로그인 왕복 저장본을 지운다(설계 Q7).
  useEffect(() => watchBfcacheReturn(), [])
  const locationStatus = useCurrentLocation()
  const center = useMapStore((s) => s.center)
  const markExplored = useMapStore((s) => s.markExplored)
  const focusLocation = useMapStore((s) => s.focusLocation)
  const jumpId = useMapStore((s) => s.jumpId)
  const [petType, setPetType] = useState<PetType | undefined>(undefined)
  const [selectedPlaceId, setSelectedPlaceId] = useState<number | null>(null)

  const places = usePlaces({ center, petType, jumpId })
  const { bodyRef, listRef, scrollOnSelect } = useSelectionScroll(selectedPlaceId, places.data)

  // 제보 결과 착지(S-11~S-13). 착지는 그 장소가 선택돼 있는 동안만 산다.
  const landing = useLanding()
  // 로그인 왕복 뒤 되살릴 신고(R-09·R-10). 착지처럼 그 장소가 선택돼 있는 동안만 산다(설계안 3.1절).
  const [reportRestore, setReportRestore] = useState<ReportRestore | null>(null)

  /**
   * 선택을 바꾸는 유일한 길. 다른 장소(또는 선택 해제)로 바뀌면 착지를 버린다(디자인 2.3 "사라지는 때").
   * 그래서 다른 장소 선택·상세 닫기·검색 후보 선택·필터 변경이 따로 착지를 지우지 않아도 된다.
   */
  const changeSelection = (id: number | null) => {
    if (id !== selectedPlaceId) {
      landing.clear()
      setReportRestore(null)
    }
    setSelectedPlaceId(id)
  }

  const openPlace = (id: number) => {
    markExplored()
    changeSelection(id)
    scrollOnSelect(id)
  }

  const submission = useSubmissionAssembly({
    places: places.data,
    selectedPlaceId,
    openPlace,
    clearSelection: () => changeSelection(null),
    land: landing.land,
    clearLanding: landing.clear,
  })

  const detailRef = useRef<SidebarDetailHandle>(null)

  // 로그인 왕복 초안: 머리 '로그인'에서 저장하고, 앱이 열리면 회원을 대조해 되살린다(설계안 1.4·1.5절).
  const loginDraft = useLoginDraft({
    readSubmission: submission.submission.snapshot,
    restoreSubmission: submission.restore,
    readReport: () => detailRef.current?.readReportDraft() ?? null,
    // 상세를 열고(지도 이동·스크롤 포함, 기존 장소 선택과 같다) 그 장소에 복원 요청을 둔다.
    // openPlace의 선택 변경이 복원 요청을 지우므로 그 뒤에 둔다(설계안 3.1절 순서).
    restoreReport: (snapshot) => {
      openPlace(snapshot.placeId)
      setReportRestore(snapshot)
    },
    isBusy: () => submission.active || selectedPlaceId !== null,
  })

  const selectPlace = (id: number) => {
    // 제보 중 마커를 누르면 선택하지 않고 제보 중단 규칙을 따른다.
    if (submission.interceptPlace(id)) return
    submission.clearSignInNotice()
    openPlace(id)
  }

  const selectLocation = (c: LocationCandidate) => {
    submission.clearSignInNotice()
    focusLocation({ lat: c.lat, lng: c.lng }, c.name)
    changeSelection(null)
  }

  // 상세에 표시된 장소가 새 필터에 맞지 않을 수 있으므로 선택을 해제한다.
  const changePetType = (next: PetType | undefined) => {
    if (next === petType) return
    submission.clearSignInNotice()
    setPetType(next)
    changeSelection(null)
  }

  const closeDetail = () => {
    submission.clearSignInNotice()
    changeSelection(null)
  }

  // S-02 띠를 ✕로 닫으면 상세가 열려 있으면 상세 머리(디자인 2.3), 없으면 띠 바로 앞 요소인 머리 진입점으로
  // 포커스를 돌려준다(components.md 5.1 접근성 "띠가 있던 자리 바로 앞 요소").
  const entryRef = useRef<HTMLButtonElement>(null)
  const closeSignInNotice = () => {
    submission.clearSignInNotice()
    if (detailRef.current) detailRef.current.focusHead()
    else entryRef.current?.focus()
  }

  return (
    <div className={submission.layoutClass ? `layout ${submission.layoutClass}` : 'layout'}>
      <aside className="sidebar">
        <SidebarHeader
          locationStatus={locationStatus}
          petType={petType}
          onSelectLocation={selectLocation}
          onChangePetType={changePetType}
          submission={submission.header}
          entryRef={entryRef}
          onLogin={loginDraft.onLogin}
        />
        <div ref={bodyRef} className="sidebar__body" data-testid="panel-scroll">
          {submission.signInNotice > 0 && (
            <SubmissionSignInBand requests={submission.signInNotice} onClose={closeSignInNotice} />
          )}
          {submission.active ? (
            <SubmissionPanel submission={submission.submission} />
          ) : (
            selectedPlaceId !== null && (
              <SidebarDetail
                ref={detailRef}
                placeId={selectedPlaceId}
                onClose={closeDetail}
                landing={landing.landing}
                onCloseLanding={landing.clear}
                onEditLanding={landing.edit}
                reportRestore={reportRestore}
                onCloseReportRestore={() => setReportRestore(null)}
              />
            )
          )}
          {/* 제보 중에는 목록을 숨긴다. 스크롤 맞춤이 같은 요소를 계속 보도록 지우지 않고 숨긴다. */}
          <div ref={listRef} className="sidebar__list" data-testid="list-scroll" hidden={submission.active}>
            <PlaceList
              places={places.data}
              isPending={places.isPending}
              isError={places.isError}
              onRetry={() => void places.refetch()}
              selectedPlaceId={selectedPlaceId}
              onSelect={selectPlace}
              emptyAction={<SubmissionListEntry {...submission.header.entry} />}
            />
          </div>
        </div>
      </aside>
      <main className="map-area">
        <KakaoMap places={places.data ?? []} selectedPlaceId={selectedPlaceId} onSelectPlace={selectPlace} {...submission.map} />
      </main>
    </div>
  )
}
