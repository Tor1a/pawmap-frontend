import { type MouseEvent, type PointerEvent, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { loginStartOptions } from './features/auth/loginOptions'
import { useRefreshMemberOnSignIn, useRestoreSession } from './features/auth/useAuthActions'
import { KakaoMap, type MapViewport } from './features/map/KakaoMap'
import { LocateButton } from './features/map/LocateButton'
import { LocateNotice } from './features/map/LocateNotice'
import { useCurrentLocation, useRelocate } from './features/map/useCurrentLocation'
import { useMapStore } from './features/map/useMapStore'
import { emptyCause, type RelaxKey } from './features/place/appliedFilters'
import { PlaceList } from './features/place/PlaceList'
import {
  nextFilterChange,
  useFilterAnnouncement,
  widenOutcome,
  type FilterChangeSignal,
  type WidenSignal,
} from './features/place/useFilterAnnouncement'
import { usePlaceFilters } from './features/place/usePlaceFilters'
import { usePlaces } from './features/place/usePlaces'
import { useSelectionScroll } from './features/place/useSelectionScroll'
import { SEARCH_DISABLED } from './features/submission/copy'
import { SubmissionListEntry, SubmissionSignInBand } from './features/submission/SubmissionEntry'
import { SubmissionPanel } from './features/submission/SubmissionPanel'
import type { LocationCandidate } from './shared/api'
import { MAX_RADIUS_M, MIN_RADIUS_M } from './shared/lib/geo'
import { watchBfcacheReturn } from './shared/lib/loginDraft'
import { LoginStartContext } from './shared/lib/loginStart'
import { useIsMobile } from './shared/lib/useMediaQuery'
import { isTextEntry } from './shared/lib/useSheetDrag'
import { BottomSheet } from './shared/ui/BottomSheet'
import { MapTopBar } from './MapTopBar'
import { MobileMenu } from './MobileMenu'
import { SheetHead } from './SheetHead'
import { SidebarDetail, type SidebarDetailHandle } from './SidebarDetail'
import { SidebarHeader } from './SidebarHeader'
import { useDetailHistory } from './useDetailHistory'
import { useLanding } from './useLanding'
import { useLoginDraft } from './useLoginDraft'
import type { ReportRestore } from './useReportRestore'
import { useSheetLayout, type SheetMode } from './useSheetLayout'
import { useSubmissionAssembly } from './useSubmissionAssembly'

/**
 * 데스크톱 지도 틀 쓰임(C2, 설계 v3 4.3·4.5 ③). 고른 핀이 틀 안이면 옮기지 않는다.
 * queryHeight·focusArea는 넘기지 않아 조회는 develop과 같다(KakaoMap 예외 분기 D-2)
 */
const DESKTOP_VIEWPORT: MapViewport = { anchor: 'center', panOnlyIfOutside: true }

/** 사용자가 지도를 직접 옮기는 키(카카오 지도 키보드 조작) */
const MAP_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '='])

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
  const radius = useMapStore((s) => s.radius)
  const radiusClamped = useMapStore((s) => s.radiusClamped)
  const markExplored = useMapStore((s) => s.markExplored)
  const focusLocation = useMapStore((s) => s.focusLocation)
  const jumpId = useMapStore((s) => s.jumpId)
  const focusCenter = useMapStore((s) => s.focusCenter)
  // [지도 넓게 보기] 처리기(지도가 준비되면 등록됨). 없으면 버튼을 숨긴다(설계 v2 3절)
  const zoomer = useMapStore((s) => s.zoomer)
  const zoomerReady = zoomer !== null
  const zoomOut = useMapStore((s) => s.zoomOut)
  const [selectedPlaceId, setSelectedPlaceId] = useState<number | null>(null)
  // 모바일 내림에서 핀을 누르면 상세를 열지 않고 카드만 고른다(명세 4절). 선택이 바뀌면 함께 지운다
  const [previewPlaceId, setPreviewPlaceId] = useState<number | null>(null)
  const firstCategoryRef = useRef<HTMLButtonElement>(null)
  // 필터를 바꾼 신호(결과 알림용). 조회 결과는 아래 usePlaces 뒤에 읽는다.
  const [filterChange, setFilterChange] = useState<FilterChangeSignal | null>(null)
  // [지도 넓게 보기]를 누른 뒤 끝남을 기다리는 값(설계 v2 1.5). 누른 때의 조회 값과 처리기를 담는다. 마지막 누름 하나만 산다
  // focusCenter: 최소 반경에서 넓혀 조회 키가 그대로일 때 끝을 판정하는 값(F-X R-1)
  const [widenWait, setWidenWait] = useState<{ seq: number; center: typeof center; radius: number; focusCenter: typeof focusCenter; zoomer: () => void } | null>(null)
  const widenSeq = useRef(0)
  // 넓힌 조회가 끝났다는 표시. 아래 레이아웃 effect가 seq마다 한 번만 포커스·알림을 낸다
  const [widenDone, setWidenDone] = useState<{ seq: number } | null>(null)
  // 넓힌 뒤 알림 신호(W-1~W-3). 레이아웃 effect가 "가로채지 않기"를 통과하고 오류가 아닐 때만 올린다
  const [widenSignal, setWidenSignal] = useState<WidenSignal | null>(null)

  // 제보 결과 착지(S-11~S-13). 착지는 그 장소가 선택돼 있는 동안만 산다.
  const landing = useLanding()
  // 로그인 왕복 뒤 되살릴 신고(R-09·R-10). 착지처럼 그 장소가 선택돼 있는 동안만 산다(설계안 3.1절).
  const [reportRestore, setReportRestore] = useState<ReportRestore | null>(null)

  /**
   * 선택을 바꾸는 유일한 길. 다른 장소(또는 선택 해제)로 바뀌면 착지를 버린다(디자인 2.3 "사라지는 때").
   * 그래서 다른 장소 선택·상세 닫기·검색 후보 선택·필터 변경이 따로 착지를 지우지 않아도 된다.
   */
  const changeSelection = (id: number | null) => {
    // 선택이 생기면 넓히기 기다림을 버린다(가로채지 않기). 해제(null)로는 지우지 않는다(부르는 쪽이 각자 지움)
    if (id !== null) setWidenWait(null)
    if (id !== selectedPlaceId) {
      landing.clear()
      setReportRestore(null)
    }
    setSelectedPlaceId(id)
    setPreviewPlaceId(null)
  }

  // 필터가 실제로 바뀌면 S-02 띠를 닫는다. 띠는 아래 제보 조립이 갖고 있어(그 조립이 필터 결과를 받는다) 조립 뒤에 이어 준다.
  const clearSignInNoticeRef = useRef<() => void>(() => {})
  // 상세에 표시된 장소가 새 필터에 맞지 않을 수 있으므로 어떤 필터든 바뀌면 선택을 해제한다(착지·복원 요청도 함께 버린다).
  // 제보 중에는 필터가 막혀 있어 여기로 오지 않는다.
  const { filters, activeCount, setPetType, toggleCategory, toggle, reset } = usePlaceFilters((kind) => {
    clearSignInNoticeRef.current()
    setWidenWait(null)
    changeSelection(null)
    setFilterChange((prev) => nextFilterChange(prev, kind))
  })

  const places = usePlaces({ center, radius, jumpId, filters })
  const isMobile = useIsMobile()
  // 상세를 여닫을 때 위치를 저장·복원하는 바깥 스크롤: 모바일은 시트 본문, 데스크톱은 목록 상자(명세 3.2).
  const outerScroll = isMobile ? 'sheet' : 'list'
  const { sidebarRef, bodyRef, listRef, scrollOnSelect, scrollOnReset, revealAtTop } = useSelectionScroll(
    selectedPlaceId,
    places.data?.filtered,
    outerScroll,
  )
  const filterAnnouncement = useFilterAnnouncement({
    change: filterChange,
    filtersActive: activeCount > 0,
    count: places.data?.filtered.length,
    settled: !places.isFetching && !places.isPlaceholderData,
    isError: places.isError,
    widen: widenSignal,
  })

  // 다시 시도 버튼은 조회 중 문단으로 바뀌며 사라지므로 포커스를 목록 영역으로 옮긴다.
  const retryPlaces = () => {
    void places.refetch()
    listRef.current?.focus()
  }

  // 초기화 버튼은 사라지므로 포커스를 첫 업종 칩으로 옮긴다(필터 줄·0곳 안내 두 곳 모두).
  // 모바일에서는 접힌 머리가 다시 펴진 뒤라야 칩에 포커스할 수 있으므로 그린 뒤에 옮긴다.
  const focusFirstChip = useRef(false)
  const resetFilters = () => {
    reset()
    scrollOnReset()
    focusFirstChip.current = true
  }
  useLayoutEffect(() => {
    if (!focusFirstChip.current) return
    focusFirstChip.current = false
    firstCategoryRef.current?.focus()
  })

  // 목록 맨 위로 올리고 첫 카드에 포커스한다(없으면 목록 영역). 선택하지 않는다. [끄기](D9)와 넓힌 뒤(F-1·F-3·F-4)가 같이 쓴다
  const focusListTop = () => {
    const list = listRef.current
    if (!list) return
    list.scrollTop = 0
    ;(list.querySelector<HTMLElement>('.place-card') ?? list).focus()
  }

  // [끄기](D9, 설계 v2 1.4): 그 조건 하나만 끈다. 필터 변경 경로라 선택 해제·S-02 띠 닫기·결과 알림이 함께 일어난다.
  // 초기화처럼 바깥 스크롤을 맨 위로 올리고 함께 닫히는 상세의 위치 되돌리기를 건너뛴 뒤, 그린 다음 첫 카드에 포커스한다
  const focusAfterRelax = useRef(false)
  const relaxFilter = (key: RelaxKey) => {
    if (key === 'category') {
      if (filters.category) toggleCategory(filters.category)
    } else toggle(key)
    scrollOnReset()
    focusAfterRelax.current = true
  }
  useLayoutEffect(() => {
    if (!focusAfterRelax.current) return
    focusAfterRelax.current = false
    focusListTop()
  })

  const openPlace = (id: number) => {
    markExplored()
    changeSelection(id)
    scrollOnSelect()
  }

  const submission = useSubmissionAssembly({
    places: places.data?.filtered,
    selectedPlaceId,
    // 제보 중 마커·근처 항목으로 닫고 연 상세도 카드·핀과 같은 열 때 포커스를 준다(C1b BUG-1·2, 설계 2.8 정정, C2-1 데스크톱 포함)
    openPlace: (id, from) => {
      if (from === 'exit') focusDetailOnOpen.current = true
      openPlace(id)
    },
    // 제보 시작(진입점)이 부른다. 넓히기 기다림도 여기서 버린다(설계 v2 1.5 지우기 표)
    clearSelection: () => {
      setWidenWait(null)
      changeSelection(null)
    },
    land: landing.land,
    clearLanding: landing.clear,
  })

  useEffect(() => {
    clearSignInNoticeRef.current = submission.clearSignInNotice
  })

  const detailRef = useRef<SidebarDetailHandle>(null)

  // 로그인 왕복 초안: 모든 로그인 입구에서 저장하고, 앱이 열리면 회원을 대조해 되살린다(설계안 1.4·1.5절).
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

  // 띠·안내 옆 [로그인]이 펼치는 제공자 목록. 모두 같은 loginDraft.onLogin을 부른다(문구 PR 설계안 1.2절).
  // 머리의 AccountMenu와 같이 렌더마다 만든다. 이 값을 받는 [로그인]은 이 레이아웃의 자손이라 어차피 함께 다시 그려진다.
  const loginOptions = loginStartOptions(loginDraft.onLogin)

  const selectPlace = (id: number) => {
    // 제보 중 마커를 누르면 선택하지 않고 제보 중단 규칙을 따른다.
    if (submission.interceptPlace(id)) return
    submission.clearSignInNotice()
    // 카드·핀으로 상세를 열면 이름 제목(없으면 상세 머리 줄 [✕])으로 포커스를 옮긴다(명세 3.1·3.2, 모바일·데스크톱 같음)
    focusDetailOnOpen.current = true
    openPlace(id)
  }
  const focusDetailOnOpen = useRef(false)

  const selectLocation = (c: LocationCandidate) => {
    submission.clearSignInNotice()
    setWidenWait(null)
    focusLocation({ lat: c.lat, lng: c.lng }, c.name)
    changeSelection(null)
  }

  const closeDetail = () => {
    submission.clearSignInNotice()
    changeSelection(null)
  }
  // 상세 머리 줄의 [✕](모바일 시트 머리, 데스크톱 브랜드 줄 아래). 이름이 없는 상세에서 포커스가 갈 곳이다(C1-0 v3 F-1)
  const detailCloseRef = useRef<HTMLButtonElement>(null)

  // S-02 띠를 ✕로 닫으면 상세가 열려 있으면 상세 머리(디자인 2.3), 없으면 띠를 띄운 진입점으로 포커스를 돌려준다
  // (components.md 5.1 접근성, C1b 설계 v2 2.8절). 진입점 ref와 출처는 아래 "제보를 닫은 뒤 포커스"에 있다.
  const entryRef = useRef<HTMLButtonElement>(null)
  const closeSignInNotice = () => {
    submission.clearSignInNotice()
    if (detailRef.current) detailRef.current.focusHead()
    else focusEntryOrigin()
  }

  // 제보 중에는 상세를 그리지 않으므로(아래) 머리도 접지 않는다.
  const detailOpen = !submission.active && selectedPlaceId !== null
  // 브라우저 뒤로 = [✕](명세 3.1 r4). 상세가 닫히는 모든 길(N1~N4)은 이 훅 한 곳에서 기록 칸을 지운다
  useDetailHistory(detailOpen, closeDetail)
  // 상세가 열린 동안은 창 높이와 상관없이 브랜드 줄(데스크톱은 그 아래 상세 머리 줄)만 남기고 머리를 접는다(명세 3.2).
  const headCollapsed = detailOpen
  // 머리 [필터 초기화]가 같은 화면에 보이고 누를 수 있는지(dev-lead 3절 조건 1). 머리에 넘기는 값(켠 필터 수, 제보 중 비활성, 접힘)으로
  // 여기서 한 번만 계산한다. 참이고 [끄기] 원인 묶음이 있을 때만 빈 결과 안의 [필터 초기화]를 숨긴다
  const headResetUsable = activeCount > 0 && !submission.header.filterDisabled && !headCollapsed
  // 거른 목록이 0곳일 때만 원인을 판정한다(D5·D10). 새 요청 없이 화면 필터 전 목록(all)을 다시 센다
  const cause = places.data && places.data.filtered.length === 0 ? emptyCause(places.data.all, filters) : null
  // 넓힐 수 있음(설계 v2 1.3): 처리기가 있고 상한이 아니다. 49~50km 구간도 막는다. 판정은 여기 한 곳이다
  const capped = radiusClamped || radius >= MAX_RADIUS_M
  const canWiden = zoomerReady && !capped

  // [지도 넓게 보기](설계 v2 1.5): 기다림을 렌더 때 읽은 값으로 먼저 담고 넓힌다. 움직임 줄이기로 idle이 zoomOut 안에서
  // 동기로 와도 담긴 값은 누른 때의 값이다
  const widen = () => {
    if (!zoomer) return
    widenSeq.current += 1
    setWidenWait({ seq: widenSeq.current, center, radius, focusCenter, zoomer })
    zoomOut()
  }

  // 머리 상한 안내를 조용히 그릴지(디자인팀장 결정 (다), H-3). 끝남·지우기 판정보다 먼저, 이전 radiusClamped와 비교한다.
  // 기다리는 동안 안내가 새로 나타나면 role 없이 그리고, 안내가 사라질 때까지 그대로 둔다
  const [seenClamped, setSeenClamped] = useState(radiusClamped)
  const [clampHintQuiet, setClampHintQuiet] = useState(false)
  if (seenClamped !== radiusClamped) {
    setSeenClamped(radiusClamped)
    setClampHintQuiet(radiusClamped && widenWait !== null)
  }
  // 넓히기 기다림: 제보가 켜졌거나 처리기가 바뀌었으면 버린다. 조회 값이 누른 때와 다르고 조회가 끝났으면 끝이다
  if (widenWait) {
    if (submission.active || zoomer !== widenWait.zoomer) setWidenWait(null)
    // 최소 반경에서는 한 단계 넓혀도 조회 키가 같을 수 있다. 그때는 보이는 중심(focusCenter)이 새로 정해진 것으로 끝을 본다(F-X R-1)
    else if (
      (center !== widenWait.center || radius !== widenWait.radius || (widenWait.radius === MIN_RADIUS_M && focusCenter !== widenWait.focusCenter)) &&
      !places.isFetching &&
      !places.isPlaceholderData
    ) {
      setWidenWait(null)
      setWidenDone({ seq: widenWait.seq })
    }
  }
  // 기다리는 동안 넓히기 버튼 밖을 누르면(포커스를 받지 않는 곳 포함) 기다림을 버린다
  const widenWaiting = widenWait !== null
  useEffect(() => {
    if (!widenWaiting) return
    const onPointerDown = (e: globalThis.PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-widen]')) return
      setWidenWait(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [widenWaiting])
  // 넓힌 조회가 끝나면 포커스를 옮기고 알림을 올린다(1.5 표 F-1~F-4). 포커스가 넓히기 버튼이나 본문(없음)에 있을 때만 한다
  // 판정 값은 끝난 렌더의 값이다
  const settleWiden = useEffectEvent((seq: number) => {
    const list = listRef.current
    const active = document.activeElement
    const onButton = active instanceof Element && active.closest('[data-widen]') !== null && list?.contains(active) === true
    if (!onButton && active !== null && active !== document.body) return
    const count = places.data?.filtered.length ?? 0
    const outcome = widenOutcome({ isError: places.isError, count, capped, hasZoomer: zoomer !== null })
    if (outcome.focus === 'top') scrollOnReset() // F-1은 바깥 스크롤(모바일 시트 본문)도 맨 위로 올린다(F-X R-3)
    if (outcome.focus === 'top') focusListTop()
    else if (outcome.focus === 'list') list?.focus()
    else {
      const button = list?.querySelector<HTMLElement>('[data-widen]')
      if (button && document.activeElement !== button) button.focus()
    }
    if (outcome.announce) setWidenSignal({ seq, count, capped })
  })
  useLayoutEffect(() => {
    if (widenDone) settleWiden(widenDone.seq)
  }, [widenDone])

  // 모바일 시트(설계 v3 3.2, 5절 제보 중 시트 표). 데스크톱은 시트를 끄고(감싸개 display: contents) 지금 배치 그대로다.
  const { flow } = submission.submission
  // 위치 고르기는 비로그인이어도 내림 고정이다(C1b, 명세 8.2-1 "문구 PR 병합 뒤")
  const sheetMode: SheetMode = submission.active ? (flow.step === 'pick' ? 'pick' : 'form') : detailOpen ? 'detail' : 'list'
  const { layoutRef, probeRef, topBarRef, headBoxRef, sheetHandleRef, ...sheet } = useSheetLayout({ enabled: isMobile, mode: sheetMode })
  const picking = sheetMode === 'pick'

  // P-1(C1b 보충 3.3절): 모바일 위치 고르기(내림 고정) 동안 시트 본문 scrollTop은 늘 0이다.
  // 잠긴 본문이 코드로 올라가면(펼친 제공자 줄 보정 L-5a, 포커스 스크롤) 막대 윗부분이 잘린 채 되돌릴 수 없고,
  // 막대 측정(useSheetLayout)이 스크롤만큼 작게 잰다. scroll은 위로 올라오지 않으므로 본문 상자에 직접 단다(MA-4)
  const lockBodyTop = isMobile && sheetMode === 'pick'
  useEffect(() => {
    const body = bodyRef.current
    if (!lockBodyTop || !body) return
    body.scrollTop = 0
    const onScroll = () => {
      if (body.scrollTop !== 0) body.scrollTop = 0
    }
    body.addEventListener('scroll', onScroll, { passive: true })
    return () => body.removeEventListener('scroll', onScroll)
  }, [lockBodyTop, bodyRef])

  // ── [내 위치](모바일, PR-C 설계 v3 5절). 실패해도 지도는 그대로이고 S-5b 한 줄을 띄운다 ──
  const relocator = useRelocate()
  // 성공 표시: 결과 줄 {위치}를 "현재 위치 주변"으로. 스토어는 고치지 않는다
  const [located, setLocated] = useState(false)
  // S-5b: 실패 횟수(0이면 없음)와 띄운 자리(목록 머리 / S-03 막대). 자리를 떠나면 지운다
  // 근처 확인·입력 단계에는 띄울 자리가 없다(null). 그 단계에서 온 실패는 저장하지 않는다(C1-X 8).
  // 상세는 목록 자리로 둔다: 상세를 닫으면 목록 머리에 다시 보인다(구현 문서 13절 2번, 의도)
  const noticeScope: 'pick' | 'list' | null = picking ? 'pick' : submission.active ? null : 'list'
  const [locateFailure, setLocateFailure] = useState<{ count: number; scope: 'pick' | 'list' | null }>({ count: 0, scope: noticeScope })
  if (locateFailure.count > 0 && locateFailure.scope !== noticeScope) setLocateFailure({ count: 0, scope: noticeScope })
  // 실패 결과는 응답이 온 때의 자리에 띄운다. 기다리는 동안 목록 → 위치 고르기로 넘어갈 수 있다(C1-R 낮음)
  const noticeScopeRef = useRef(noticeScope)
  useLayoutEffect(() => {
    noticeScopeRef.current = noticeScope
  })
  // 제보를 시작하면 성공 표시를 지운다(되돌린 곳이 내 위치와 다를 수 있음, 설계 v3 5절 ③)
  if (submission.active && located) setLocated(false)

  // 사용자가 지도를 직접 다룬 신호(설계 v3 5절, C1-0 v3 9.1 (2)). 켜진 뒤 첫 조회 중심 변화(목록) 또는
  // 보이는 중심 변화(S-03)에서 S-5b·성공 표시를 지우고 끈다. 지도 SDK·KakaoMap은 건드리지 않고 틀 감싸개에서 캡처로만 읽는다.
  const userMovedMap = useRef(false)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const fromLock = (target: EventTarget) => target instanceof Element && target.closest('.map-lock') !== null
  const markUserMove = () => {
    userMovedMap.current = true
    // 지도를 직접 다루면 넓히기 기다림을 버린다(가로채지 않기)
    setWidenWait(null)
  }
  const mapSignals = {
    onPointerDownCapture: (e: PointerEvent) => {
      if (fromLock(e.target)) return
      // 주 포인터의 누름은 새 몸짓의 시작이다. 틀 밖에서 놓아 남은 항목을 비워 다음 한 손가락 누름이 두 손가락으로 읽히지 않게 한다(C1-R 낮음)
      if (e.isPrimary) pointers.current.clear()
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.current.size >= 2) markUserMove()
    },
    onPointerMoveCapture: (e: PointerEvent) => {
      const start = pointers.current.get(e.pointerId)
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) markUserMove()
    },
    onPointerUpCapture: (e: PointerEvent) => pointers.current.delete(e.pointerId),
    onPointerCancelCapture: (e: PointerEvent) => pointers.current.delete(e.pointerId),
    // 잠금 막 위의 휠·더블클릭은 지도를 움직이지 않는다(C1-X 10)
    onWheelCapture: (e: { target: EventTarget }) => {
      if (!fromLock(e.target)) markUserMove()
    },
    onDoubleClickCapture: (e: { target: EventTarget }) => {
      if (!fromLock(e.target)) markUserMove()
    },
    onKeyDownCapture: (e: { key: string }) => {
      if (MAP_KEYS.has(e.key)) markUserMove()
    },
    // 묶음 동그라미 누름은 한 단계 확대다. 제보 중(inert)에는 확대하지 않으므로 신호도 켜지 않는다
    onClickCapture: (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('.cluster-marker:not(.cluster-marker--inert)')) markUserMove()
    },
  }
  useEffect(() => {
    if (picking || !userMovedMap.current) return
    userMovedMap.current = false
    setLocated(false)
    setLocateFailure((prev) => (prev.count > 0 ? { ...prev, count: 0 } : prev))
  }, [center, picking])
  useEffect(() => {
    if (!picking || !userMovedMap.current) return
    userMovedMap.current = false
    setLocateFailure((prev) => (prev.count > 0 ? { ...prev, count: 0 } : prev))
  }, [focusCenter, picking])
  // 지명 검색으로 옮기면 결과 줄은 "{지명} 주변"이다
  const [seenJumpId, setSeenJumpId] = useState(jumpId)
  if (seenJumpId !== jumpId) {
    setSeenJumpId(jumpId)
    setLocated(false)
  }

  // 지도 핀(모바일 내림): 시트를 중간으로 올리고 카드만 골라 목록 맨 위에 보인다. 상세는 열지 않는다(명세 4절).
  // 내림이 빠진 화면·상세·제보 중에는 지금 규칙(selectPlace) 그대로다
  const selectPin = (id: number) => {
    if (!isMobile || sheetMode !== 'list' || sheet.stop !== 'peek') {
      selectPlace(id)
      return
    }
    submission.clearSignInNotice()
    markExplored()
    setPreviewPlaceId(id)
    sheet.requestStop('mid')
    revealAtTop(id)
  }

  // 미리 고른 카드는 모바일 목록에서만 쓴다. 데스크톱 폭으로 넘어가면 지운다(C1-X 6)
  if (!isMobile && previewPlaceId !== null) setPreviewPlaceId(null)

  // S-02 띠가 새로 생기거나 다시 보이면(진입점을 다시 누름) 모바일 목록에서 띠를 보이게 한다(C1-X 2, 디자인팀장 c1x_item2).
  // 명세 밖 동작(명세 개정 대기): 내림이면 알림 없이 중간으로 올리고(중간·올림은 그대로), 본문을 띠까지 스크롤한 뒤 띠가 포커스한다.
  // 입력 방식과 상관없다. 순서: 렌더 중 중간 요청 → 레이아웃 effect에서 본문 스크롤 → 띠의 effect에서 포커스
  const signInRequests = submission.signInNotice
  const [seenSignInRequests, setSeenSignInRequests] = useState(signInRequests)
  const [revealSignInBand, setRevealSignInBand] = useState(0)
  if (seenSignInRequests !== signInRequests) {
    setSeenSignInRequests(signInRequests)
    if (signInRequests > seenSignInRequests && isMobile && sheetMode === 'list') {
      if (sheet.stop === 'peek') sheet.raiseQuietly('mid')
      setRevealSignInBand((n) => n + 1)
    }
  }
  useLayoutEffect(() => {
    if (revealSignInBand === 0) return
    const body = bodyRef.current
    const band = body?.querySelector('.notice-band')
    if (!body || !band) return
    const offset = band.getBoundingClientRect().top - body.getBoundingClientRect().top
    if (offset < 0) body.scrollTop += offset
  }, [revealSignInBand, bodyRef])

  // 키보드로 시트 본문 안에 포커스가 가면 보이게 한다(명세 1.2 "가려진 곳의 포커스", 설계 v3 4.4).
  // 내림이면 중간으로 올리고, 중간에서 포커스한 요소가 보이는 면 밖이면 본문을 그 요소가 맨 위에 오도록 맞춘다. 포인터 포커스는 뺀다
  const lastInput = useRef<'key' | 'pointer'>('pointer')
  useEffect(() => {
    if (!isMobile) return
    const onKey = () => {
      lastInput.current = 'key'
    }
    const onPointer = () => {
      lastInput.current = 'pointer'
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointer, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPointer, true)
    }
  }, [isMobile])
  const revealFocused = (e: { target: EventTarget }) => {
    const body = bodyRef.current
    if (!isMobile || lastInput.current !== 'key' || sheet.stop === 'full' || !body || !(e.target instanceof HTMLElement)) return
    // 사용자가 단계를 바꿀 수 있는 목록·상세에서만 한다. 제보 고정 단계(위치 고르기 내림 등)는 그대로 둔다(C1-X 1)
    if (sheetMode !== 'list' && sheetMode !== 'detail') return
    if (sheet.stop === 'peek') sheet.requestStop('mid')
    const box = e.target.getBoundingClientRect()
    const offset = box.top - body.getBoundingClientRect().top
    // 중간 단계에서 본문이 보이는 높이 = 화면 아래끝 − (중간 윗선 + 머리)
    const visible = sheet.geometry.parentH - sheet.stopTops.mid - sheet.geometry.headH
    if (offset < 0 || offset + box.height > visible) body.scrollTop += offset
  }

  useLayoutEffect(() => {
    if (!focusDetailOnOpen.current || selectedPlaceId === null) return
    focusDetailOnOpen.current = false
    detailRef.current?.focusHead()
  }, [selectedPlaceId])
  // "열 때 포커스" 표시는 그 커밋에서만 산다. 같은 장소를 다시 골라 선택이 그대로면 위 effect가 돌지 않으므로
  // 커밋 끝에 지워, 표시를 켜지 않는 다음 열기(로그인 복귀 신고 복원 등)에 쓰이지 않게 한다(C2-4, 명세 3.1 "열 때 한 번")
  useLayoutEffect(() => {
    focusDetailOnOpen.current = false
  })

  // Esc: 상세 닫기(명세 3.1·3.2, 모바일·데스크톱). 포커스가 어디 있든(문서 본문 포함) 받는다.
  // 검색 후보·제보 확인 상자·글 입력 칸은 자기 Esc를 먼저 쓴다
  const closeDetailRef = useRef(closeDetail)
  useLayoutEffect(() => {
    closeDetailRef.current = closeDetail
  })
  useEffect(() => {
    if (!detailOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isTextEntry(e.target)) return
      if (e.target instanceof Element && e.target.closest('.location-search, .confirm-box')) return
      closeDetailRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [detailOpen])

  const locate = () => {
    setWidenWait(null)
    void relocator
      .relocate(() => {
        // 지도를 옮기기 전에 신호부터 끈다(이 이동은 사용자 조작이 아니다, C1-0 v3 9.1 (1))
        userMovedMap.current = false
        setLocated(true)
        setLocateFailure((prev) => (prev.count > 0 ? { ...prev, count: 0 } : prev))
      })
      .then((found) => {
        if (found) return
        // S-5b가 나타나 머리·막대가 높아지며 초점이 바뀌어도 스스로 지워지지 않게 신호를 끈다
        userMovedMap.current = false
        const scope = noticeScopeRef.current
        if (scope === null) return
        setLocateFailure((prev) => ({ count: prev.scope === scope ? prev.count + 1 : 1, scope }))
      })
  }
  const locateNotice = locateFailure.count > 0 ? <LocateNotice attempt={locateFailure.count} /> : undefined

  // ── 모바일 메뉴 서랍(C1b 설계 v2 2.4·2.5절) ──
  // 열림은 여기 useState 하나이고 저장·복원하지 않는다(새로고침·로그인 복귀·복원 뒤 늘 닫힘, 디자인팀장 D-c 조건 3).
  // 뒤 화면 inert는 이 값으로 같은 렌더에서 건다. 그래서 닫힌 뒤 도는 effect는 모두 inert가 풀린 DOM을 본다(C-4).
  const [drawerOpen, setDrawerOpen] = useState(false)
  const menuId = useId()
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const focusMenuAfterClose = useRef(false)
  // 열린 채 데스크톱 폭이 되면 닫는다. 메뉴 버튼이 없어지므로 포커스는 옮기지 않는다
  if (!isMobile && drawerOpen) setDrawerOpen(false)
  // [✕]·Esc·가림막: 닫고 다음 커밋 뒤 메뉴 버튼으로 돌려준다
  const closeDrawer = () => {
    focusMenuAfterClose.current = true
    setDrawerOpen(false)
  }
  useEffect(() => {
    if (drawerOpen || !focusMenuAfterClose.current) return
    focusMenuAfterClose.current = false
    menuButtonRef.current?.focus()
  }, [drawerOpen])
  // 제공자 화면에서 뒤로 가기로 bfcache에서 돌아오면(persisted) 앱이 다시 마운트되지 않는다.
  // 열려 있던 서랍은 [✕]와 같은 경로로 닫는다(D-c 조건 3, 디자인팀장 c1bx 2번). 닫힘 움직임·낭독은 없다
  useEffect(() => {
    if (!drawerOpen) return
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      focusMenuAfterClose.current = true
      setDrawerOpen(false)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [drawerOpen])
  // "장소 제보": 같은 처리기에서 닫고 제보를 시작한다(한 렌더). 포커스는 S-02 띠·단계 이름이 가져간다
  const startFromMenu = () => {
    entryOrigin.current = 'menu'
    setDrawerOpen(false)
    submission.header.entry.onStart()
  }

  // ── 제보를 닫은 뒤 포커스(C1b 설계 v2 2.8절, 디자인팀장 D-b) ──
  // 진입점을 누를 때 출처를 적어 둔다. 제보가 끝나 S-00으로 돌아오면(상세가 열려 있지 않으면) 그 버튼으로 돌려준다.
  // 마커·근처 항목으로 버림과 등록 성공은 같은 처리기에서 상세를 열므로(useSubmissionFlow.run → onExit) 이 조건에 걸러진다.
  // 로그인 복귀로 되살린 제보처럼 출처가 없으면 대체 자리로 간다.
  const entryOrigin = useRef<'header' | 'listEnd' | 'empty' | 'menu' | null>(null)
  const listEndEntryRef = useRef<HTMLButtonElement>(null)
  const emptyEntryRef = useRef<HTMLButtonElement>(null)
  // 연 버튼이 사라졌을 때(빈 결과가 목록으로 바뀜, 숨김, 비활성)의 대체 자리. 모바일·데스크톱 모두 결과 줄(G-1 1).
  // 모바일 SheetHead와 데스크톱 SidebarHeader가 같은 ref를 받는다. 그리는 쪽이 하나라 폭이 바뀌어도 보이는 쪽을 가리킨다
  const resultLineRef = useRef<HTMLParagraphElement>(null)
  const startFrom = (origin: 'header' | 'listEnd' | 'empty') => () => {
    entryOrigin.current = origin
    submission.header.entry.onStart()
  }
  const focusEntryOrigin = () => {
    const refs = { header: entryRef, listEnd: listEndEntryRef, empty: emptyEntryRef, menu: menuButtonRef }
    const origin = entryOrigin.current ? refs[entryOrigin.current].current : null
    const usable = (el: HTMLElement | null) =>
      el !== null && el.isConnected && !(el instanceof HTMLButtonElement && el.disabled) && !el.closest('[hidden]')
    // L-3 안전 규칙: 대체 자리도 같은 판정으로 못 쓰면 옮기지 않는다(결과 줄은 상세가 없으면 늘 그려져 도달 장면은 없다)
    const target = usable(origin) ? origin : usable(resultLineRef.current) ? resultLineRef.current : null
    target?.focus()
  }
  const wasSubmitting = useRef(submission.active)
  useEffect(() => {
    const was = wasSubmitting.current
    wasSubmitting.current = submission.active
    if (!was || submission.active || selectedPlaceId !== null) return
    focusEntryOrigin()
    // 판단은 제보가 끝난 커밋에서 한 번만 한다(M-4)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submission.active, selectedPlaceId])

  return (
    <LoginStartContext.Provider value={loginOptions}>
      <div
        ref={layoutRef}
        className={submission.layoutClass ? `layout ${submission.layoutClass}` : 'layout'}
        style={sheet.layoutStyle}
        data-sheet-dragging={isMobile && sheet.dragging ? '' : undefined}
        inert={drawerOpen}
      >
        {isMobile && (
          <MapTopBar
            ref={topBarRef}
            onSelectLocation={selectLocation}
            searchDisabled={submission.header.searchDisabled}
            disabledPlaceholder={SEARCH_DISABLED}
            menuOpen={drawerOpen}
            menuId={menuId}
            onOpenMenu={() => setDrawerOpen(true)}
            menuButtonRef={menuButtonRef}
          />
        )}
        {/* 이름은 모바일 시트 영역에만 붙인다. 데스크톱 DOM은 바꾸지 않는다(명세 8절, fe-part-lead 결정 12-22, E-8) */}
        <aside ref={sidebarRef} className="sidebar" aria-label={isMobile ? '장소 목록과 필터' : undefined}>
          <BottomSheet
            ref={sheetHandleRef}
            enabled={isMobile}
            stop={sheet.stop}
            allowed={sheet.allowed}
            stopTops={sheet.stopTops}
            onRequestStop={sheet.requestStop}
            onDragStart={sheet.onDragStart}
            onSettle={sheet.onSettle}
            onDragMove={sheet.onDragMove}
            headBoxRef={headBoxRef}
            handleLabel={sheet.handleLabel}
            bodyRef={bodyRef}
            raiseOnInputFocus
            keyboardInsetVar
            head={
              isMobile ? (
                <SheetHead
                  mode={sheetMode}
                  locationStatus={locationStatus}
                  located={located}
                  count={places.isError || places.isPlaceholderData ? undefined : places.data?.filtered.length}
                  filterBar={{
                    filters,
                    activeCount,
                    onSetPetType: setPetType,
                    onToggleCategory: toggleCategory,
                    onToggle: toggle,
                    onReset: resetFilters,
                    firstCategoryRef,
                  }}
                  filterDisabled={submission.header.filterDisabled}
                  resultRef={resultLineRef}
                  locateNotice={noticeScope === 'list' ? locateNotice : undefined}
                  onCloseDetail={closeDetail}
                  detailCloseRef={detailCloseRef}
                  clampHintQuiet={clampHintQuiet}
                />
              ) : (
                <SidebarHeader
                  locationStatus={locationStatus}
                  located={isMobile && located}
                  count={places.isError || places.isPlaceholderData ? undefined : places.data?.filtered.length}
                  resultRef={resultLineRef}
                  onSelectLocation={selectLocation}
                  filterBar={{
                    filters,
                    activeCount,
                    onSetPetType: setPetType,
                    onToggleCategory: toggleCategory,
                    onToggle: toggle,
                    onReset: resetFilters,
                    firstCategoryRef,
                  }}
                  collapsed={headCollapsed}
                  submission={{ ...submission.header, entry: { ...submission.header.entry, onStart: startFrom('header') } }}
                  entryRef={entryRef}
                  onLogin={loginDraft.onLogin}
                  onCloseDetail={closeDetail}
                  detailCloseRef={detailCloseRef}
                  clampHintQuiet={clampHintQuiet}
                />
              )
            }
          >
            <div ref={bodyRef} className="sidebar__body" data-testid="panel-scroll" onFocus={revealFocused}>
              {submission.signInNotice > 0 && <SubmissionSignInBand requests={submission.signInNotice} onClose={closeSignInNotice} />}
              {submission.active ? (
                <SubmissionPanel
                  submission={submission.submission}
                  pickNotice={isMobile && noticeScope === 'pick' ? locateNotice : undefined}
                />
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
                    externalCloseRef={detailCloseRef}
                  />
                )
              )}
              {/* 제보 중에는 목록을 숨긴다. 스크롤 맞춤이 같은 요소를 계속 보도록 지우지 않고 숨긴다.
                  상세가 열린 동안에도 마운트를 유지한 채 숨긴다(설계 v3 덧붙임 2.1: App.css가 이 속성으로 접는다. 모바일·데스크톱 같음). */}
              <div
                ref={listRef}
                className="sidebar__list"
                data-testid="list-scroll"
                tabIndex={-1}
                hidden={submission.active}
                data-detail-open={detailOpen ? '' : undefined}
              >
                <PlaceList
                  places={places.data?.filtered}
                  isPending={places.isPending}
                  isError={places.isError}
                  onRetry={retryPlaces}
                  selectedPlaceId={selectedPlaceId ?? previewPlaceId}
                  onSelect={selectPlace}
                  filtersActive={activeCount > 0}
                  onResetFilters={resetFilters}
                  clampedKm={radiusClamped ? MAX_RADIUS_M / 1000 : undefined}
                  emptyResult={cause ? { ...cause, onRelax: relaxFilter, onWiden: canWiden ? widen : undefined, headResetUsable, countPending: places.isPlaceholderData } : undefined}
                  emptyAction={
                    <SubmissionListEntry {...submission.header.entry} onStart={startFrom('empty')} showReason={isMobile} ref={emptyEntryRef} />
                  }
                  listEnd={
                    <SubmissionListEntry {...submission.header.entry} onStart={startFrom('listEnd')} showReason={isMobile} ref={listEndEntryRef} />
                  }
                />
              </div>
            </div>
          </BottomSheet>
          {/* 머리를 접을 때 함께 숨지 않도록 머리 밖에 둔다(C-5). */}
          <p className="visually-hidden" role="status" aria-live="polite" data-testid="filter-announcement">
            {filterAnnouncement}
          </p>
          {/* 시트 단계 알림(명세 1.2). 머리 높이가 흔들리지 않게 머리 밖에 둔다(C1-0 v3 4.3). 모바일에만 */}
          {isMobile && (
            <p className="visually-hidden" role="status" aria-live="polite" data-testid="sheet-announcement">
              {sheet.announcement}
            </p>
          )}
        </aside>
        <main className="map-area" {...mapSignals}>
          {/* 조회가 실패하면 남아 있는 이전 결과를 지금 결과처럼 그리지 않는다. */}
          <KakaoMap
            places={places.isError ? [] : (places.data?.filtered ?? [])}
            selectedPlaceId={selectedPlaceId ?? previewPlaceId}
            onSelectPlace={selectPin}
            rangeCircle={radiusClamped ? { center, radius: MAX_RADIUS_M } : undefined}
            {...submission.map}
            viewport={isMobile ? sheet.viewport : DESKTOP_VIEWPORT}
          />
        </main>
        {isMobile && relocator.supported && (
          // 올림에서는 숨긴다. 올림으로 가는 중·올림에서 내려오는 중에도 숨겨 움직이는 시트 위에 겹치지 않게 한다(1차 리뷰 낮음 ①)
          <LocateButton
            busy={relocator.busy}
            onLocate={locate}
            hidden={!sheet.dragging && (sheet.stop === 'full' || sheet.settled === 'full')}
          />
        )}
        {/* 조회 높이 탐침(height: 100lvh). 키보드·주소창에 흔들리지 않는 높이를 잰다(설계 v3 4.2). 모바일에만 둔다 */}
        {isMobile && <div ref={probeRef} className="sheet-probe" aria-hidden="true" />}
      </div>
      {/* 서랍은 document.body로 포털한다(.layout 밖이라 inert에 막히지 않음). 서랍 [로그인]이 같은 제공자 목록을 받도록 공급자 안에 둔다(D-4, MA-2) */}
      {isMobile && (
        <MobileMenu open={drawerOpen} id={menuId} onClose={closeDrawer} onStart={startFromMenu} entry={submission.header.entry} />
      )}
    </LoginStartContext.Provider>
  )
}
