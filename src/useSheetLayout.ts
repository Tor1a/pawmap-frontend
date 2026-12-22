import { type CSSProperties, type PointerEvent as ReactPointerEvent, useCallback, useLayoutEffect, useRef, useState } from 'react'
import { clampStop, type SheetStop } from './shared/lib/sheetSnap'
import type { BottomSheetHandle } from './shared/ui/BottomSheet'
import { bodyHiddenHeight, frameHeight, mobileViewport, orderStops, rawStopTops } from './sheetViewport'

/**
 * 시트 머리·본문이 무엇을 보여 주는지(설계 v3 5절 제보 중 시트 표, 6절).
 * - list: 목록. 세 단계
 * - detail: 장소 상세. 중간·올림만
 * - pick: 제보 위치 고르기 S-03(로그인). 내림 고정
 * - pickSignedOut: S-03 비로그인(문구 PR 병합 전). 중간 고정
 * - form: 제보 근처 확인·양식 S-04~. 올림 고정
 */
export type SheetMode = 'list' | 'detail' | 'pick' | 'pickSignedOut' | 'form'

/** 고정 단계 하나만 쓰는 화면. 손잡이 줄을 그리지 않고 단계 순서 규칙을 적용하지 않는다 */
const FIXED_STOP: Partial<Record<SheetMode, SheetStop>> = { pick: 'peek', pickSignedOut: 'mid', form: 'full' }

/** 화면 종류별 허용 단계(참조를 고정해 시트 쪽 effect가 렌더마다 다시 돌지 않게 한다). 목록은 단계 순서 규칙이 정한다 */
const ALLOWED: Record<Exclude<SheetMode, 'list'>, readonly SheetStop[]> = {
  detail: ['mid', 'full'],
  pick: ['peek'],
  pickSignedOut: ['mid'],
  form: ['full'],
}

/** 첫 진입·목록 복귀 기본 단계(명세 1.1) */
const FIRST_STOP: SheetStop = 'mid'

/** 제보 위치 고르기(S-03)의 아래 막대. 이 화면의 머리는 비어 있어 내림 높이를 이 상자로 잰다(C1-0 v3 F-2) */
const PICK_BAR_SELECTOR = '.submission-step--pick'

/** 측정이 끝나기 전 첫 값(설계 v3 4.2): 가린 위쪽 72px(안전 영역 0), 머리 160px(문구 PR 뒤 목록 머리) */
const DEFAULT_COVER_TOP = 72
const DEFAULT_HEAD_H = 160

const STOP_WORD: Record<SheetStop, string> = { peek: '접힘', mid: '반쯤 펼침', full: '모두 펼침' }

/** 단계 알림 문구(기획 확정 r3, 명세 1.2). 제보 고정 단계에는 알림이 없다 */
const ANNOUNCE: Partial<Record<SheetMode, Record<SheetStop, string>>> = {
  list: { peek: '목록을 접었어요.', mid: '목록을 반쯤 펼쳤어요.', full: '목록을 모두 펼쳤어요.' },
  // 상세에는 내림이 없다(허용 단계가 막는다). 표를 채우려고 중간 문구를 둔다
  detail: { peek: '상세를 반쯤 펼쳤어요.', mid: '상세를 반쯤 펼쳤어요.', full: '상세를 모두 펼쳤어요.' },
}

type SettleTrack = {
  settled: SheetStop
  quiet: SheetStop | null
  /** 숨은 status 영역에 둘 마지막 단계 알림 */
  announcement: string
}

type Geometry = {
  /** 시트 부모(`.layout`) 높이 */
  parentH: number
  /** 조회 높이(숨은 탐침 `100lvh`) */
  queryH: number
  /** 가린 위쪽 띠 높이(떠 있는 검색 줄 아래끝 + 여백, 명세 6절). 떠 있는 줄 상자가 아래 여백까지 품어 그 아래끝을 잰다 */
  coverTop: number
  /** 그 순간 그려진 시트 머리 높이(손잡이 줄 포함). S-03은 아래 막대 아래끝 − 시트 위끝 */
  headH: number
}

type Options = {
  /** 모바일 폭이면 true. 데스크톱은 시트를 끄고 아무것도 재지 않는다 */
  enabled: boolean
  mode: SheetMode
}

const initialGeometry = (): Geometry => {
  const h = typeof window === 'undefined' ? 0 : window.innerHeight
  return { parentH: h, queryH: h, coverTop: DEFAULT_COVER_TOP, headH: DEFAULT_HEAD_H }
}

/** 재지 못한 값(0, jsdom 등)은 버리고 이전 값을 둔다 */
const measured = (value: number | undefined, fallback: number) => (value && value > 0 ? Math.round(value) : fallback)

/**
 * 모바일 시트 조립 훅(설계 v3 3.2·4.1·4.2, C1-0 v3 4절). 단계 상태(목표·멈춘 단계·끄는 중)와 기하 측정을 갖는다.
 * 쓰는 곳은 AppLayout 하나라 Zustand로 올리지 않는다.
 */
export function useSheetLayout({ enabled, mode }: Options) {
  const layoutRef = useRef<HTMLDivElement>(null)
  const probeRef = useRef<HTMLDivElement>(null)
  const headBoxRef = useRef<HTMLDivElement>(null)
  const topBarRef = useRef<HTMLDivElement>(null)

  const [geo, setGeo] = useState<Geometry>(initialGeometry)

  const fixed = FIXED_STOP[mode]
  // 고정 단계 화면은 날 값 그대로, 그 밖은 단계 순서 규칙(명세 1.1 r4b)을 적용한다
  const raw = rawStopTops(geo.parentH, geo.headH, geo.coverTop)
  const ordered = orderStops(raw)
  const stopTops = fixed ? raw : ordered.tops
  const allowed = mode === 'list' ? ordered.available : ALLOWED[mode]

  const [stop, setStop] = useState<SheetStop>(FIRST_STOP)
  // 멈춘 단계와 단계 알림. quiet = 사용자가 바꾼 것이 아니라 화면 종류 전환으로 맞춘 목표 단계(그 멈춤은 알리지 않는다)
  const [track, setTrack] = useState<SettleTrack>({ settled: FIRST_STOP, quiet: null, announcement: '' })
  const settled = track.settled
  const [dragging, setDragging] = useState(false)
  // 제보를 시작하기 전 단계. 제보를 마치거나 그만두면 이 단계로 돌아간다(명세 8.2-1)
  const [stopBeforeSubmission, setStopBeforeSubmission] = useState<SheetStop | null>(null)
  // 상세를 열기 전 단계. 상세를 닫으면 이 단계로 돌아간다(명세 3.1)
  const [stopBeforeDetail, setStopBeforeDetail] = useState<SheetStop | null>(null)

  // ── 화면 종류·켜짐이 바뀐 렌더에서 단계를 바로 맞춘다(그린 뒤 맞추면 한 프레임 엉뚱한 단계가 보인다) ──
  const [seen, setSeen] = useState({ enabled, mode, allowed })
  if (seen.enabled !== enabled || seen.mode !== mode || seen.allowed !== allowed) {
    setSeen({ enabled, mode, allowed })
    let next = stop
    const was = seen.mode
    if (mode !== was) {
      const wasFixed = FIXED_STOP[was]
      if (fixed) {
        // 제보로 들어감: 시작 전 단계를 기억한다(상세에서 시작했으면 상세를 열기 전 단계). 고정 단계끼리 옮길 때는 그대로 둔다
        if (!wasFixed) setStopBeforeSubmission(was === 'detail' ? (stopBeforeDetail ?? stop) : stop)
        if (was === 'detail') setStopBeforeDetail(null)
        next = fixed
      } else if (mode === 'detail') {
        // 상세를 엶: 열기 전 단계를 기억하고 올림으로(제보 결과 착지면 제보 시작 전 단계를 기억, 명세 3.1·8.2-1)
        setStopBeforeDetail(wasFixed ? (stopBeforeSubmission ?? FIRST_STOP) : stop)
        if (wasFixed) setStopBeforeSubmission(null)
        next = 'full'
      } else if (was === 'detail') {
        // 상세를 닫음: 열기 전 단계로
        next = stopBeforeDetail ?? FIRST_STOP
        setStopBeforeDetail(null)
      } else if (wasFixed) {
        // 제보에서 나옴: 시작 전 단계로(그 단계가 빠졌으면 가까운 허용 단계)
        next = stopBeforeSubmission ?? FIRST_STOP
        setStopBeforeSubmission(null)
      }
    }
    // 허용 단계에서 빠진 단계(상세의 내림 등)는 가까운 허용 단계로. 알림 없음(사용자가 바꾼 단계가 아님)
    next = clampStop(next, allowed)
    if (next !== stop) setStop(next)
    // 켜짐·꺼짐 전환에서는 멈춤 알림(onSettle)이 오지 않는다. 끄던 중이었어도 여기서 멈춘 것으로 맞춘다(C1-0 v3 4.1)
    if (seen.enabled !== enabled) {
      setDragging(false)
      setTrack((prev) => ({ ...prev, settled: next, quiet: null }))
    } else if (!enabled) {
      // 꺼진 동안(데스크톱)에는 시트가 움직이지 않으므로 멈춘 단계도 함께 옮긴다
      setTrack((prev) => ({ ...prev, settled: next, quiet: null }))
    } else if (next !== stop) {
      // 켜진 채 화면 종류가 바뀌어 맞춘 단계: 시트가 그 단계에 멈춰도 알리지 않는다(4.5)
      setTrack((prev) => ({ ...prev, quiet: next }))
    }
  }

  // 켜짐이 바뀌면 끄는 중 내 위치 버튼 위치(--sheet-live-top)도 지운다(onDragMove(null)이 와도 같은 결과)
  useLayoutEffect(() => {
    layoutRef.current?.style.removeProperty('--sheet-live-top')
  }, [enabled])

  // ── 기하 측정: 켜진 동안만. 알림 여러 개는 rAF 한 번으로 묶어 그 프레임 마지막 값만 쓴다(Q-6) ──
  // S-03은 머리가 비어 있어 .sheet__head가 0이 된다. 그래서 아래 막대 아래끝 − 시트 위끝을 잰다(같은 시트 안이라 translateY와 무관).
  const picking = enabled && mode === 'pick'
  useLayoutEffect(() => {
    if (!enabled) return
    const headBox = headBoxRef.current
    const pickBar = picking ? (headBox?.parentElement?.querySelector<HTMLElement>(PICK_BAR_SELECTOR) ?? null) : null
    const readHead = (): number | undefined => {
      if (!pickBar) return headBox?.getBoundingClientRect().height
      const sheetTop = headBox?.parentElement?.getBoundingClientRect().top ?? 0
      return pickBar.getBoundingClientRect().bottom - sheetTop
    }
    const topBar = topBarRef.current
    const readCover = (): number | undefined => {
      const layout = layoutRef.current
      if (!topBar || !layout) return undefined
      return topBar.getBoundingClientRect().bottom - layout.getBoundingClientRect().top
    }
    const read = () =>
      setGeo((prev) => {
        const next: Geometry = {
          parentH: measured(layoutRef.current?.clientHeight, prev.parentH),
          queryH: measured(probeRef.current?.getBoundingClientRect().height, prev.queryH),
          coverTop: measured(readCover(), prev.coverTop),
          headH: measured(readHead(), prev.headH),
        }
        return next.parentH === prev.parentH && next.queryH === prev.queryH && next.coverTop === prev.coverTop && next.headH === prev.headH
          ? prev
          : next
      })
    // 조회 높이는 첫 페인트 전에 정한다(지도 첫 조회보다 앞서게, 설계 v3 4.2)
    read()
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        read()
      })
    }
    const observer = new ResizeObserver(schedule)
    for (const el of [layoutRef.current, probeRef.current, topBar, headBox, pickBar]) if (el) observer.observe(el)
    return () => {
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [enabled, picking])

  // 알림 문구는 멈춘 그 순간의 화면 종류로 정한다(이벤트 때 읽으려고 ref에 둔다)
  const modeRef = useRef(mode)
  useLayoutEffect(() => {
    modeRef.current = mode
  })

  const requestStop = useCallback((next: SheetStop) => {
    setStop(next)
    // 사용자·조립 화면이 바꾼 단계다. 앞서 맞춘 조용한 단계 표시는 버린다
    setTrack((prev) => (prev.quiet === null ? prev : { ...prev, quiet: null }))
  }, [])
  // 조립 화면이 알림 없이 올리는 단계(C1-X 2, S-02 띠). 띠 낭독과 단계 알림이 겹치지 않게 그 멈춤은 알리지 않는다
  const raiseQuietly = useCallback((next: SheetStop) => {
    setStop(next)
    setTrack((prev) => (prev.quiet === next ? prev : { ...prev, quiet: next }))
  }, [])
  const onDragStart = useCallback(() => setDragging(true), [])
  // 단계 알림은 멈춤 알림(onSettle)에서만, 직전에 멈춘 단계와 다를 때만 낸다(C1-0 v3 4.5, 1차 리뷰 낮음 ③).
  // 화면 종류 전환으로 맞춘 단계(quiet)·제보 고정 단계에서는 내지 않는다(명세 8.2-1)
  const onSettle = useCallback((s: SheetStop) => {
    const words = ANNOUNCE[modeRef.current]
    setTrack((prev) => {
      const say = prev.quiet !== s && s !== prev.settled && words !== undefined
      return { settled: s, quiet: null, announcement: say ? words[s] : prev.announcement }
    })
    setDragging(false)
  }, [])

  // 끄는 동안 시트 윗선. React 상태로 받지 않고 .layout의 CSS 변수만 쓴다(내 위치 버튼이 따라감, PR-A 계약 결정 1.3)
  const onDragMove = useCallback((top: number | null) => {
    const style = layoutRef.current?.style
    if (!style) return
    if (top === null) style.removeProperty('--sheet-live-top')
    else style.setProperty('--sheet-live-top', `${top}px`)
  }, [])

  // 잠금 막(올림 28px 띠)을 누르면 시트 끌기로 받는다(넘김 11). 시트 손잡이는 콜백 ref로 받아 상태에 둔다(렌더 중 ref 읽기 없음)
  const [sheetHandle, setSheetHandle] = useState<BottomSheetHandle | null>(null)
  const startDragFromLock = useCallback((e: ReactPointerEvent) => sheetHandle?.startDragFrom(e), [sheetHandle])

  const handleLabel = `${mode === 'detail' ? '상세' : '목록'} 높이 조절, 지금 ${STOP_WORD[stop]}`

  // 지도 틀 높이는 멈춘 단계, 내 위치 버튼 자리는 목표 단계를 따른다. 데스크톱은 아무것도 넘기지 않는다(develop과 같음)
  const layoutStyle: CSSProperties | undefined = enabled
    ? ({
        '--map-frame-h': `${frameHeight(settled, dragging, stopTops, geo.parentH)}px`,
        '--sheet-top': `${stopTops[stop]}px`,
        // 본문 아래 여백에 더해 코드 스크롤(맨 위로 보이기)이 끝 카드까지 닿게 한다(C1-X 3)
        '--sheet-body-hidden': `${bodyHiddenHeight(stop, settled, stopTops)}px`,
      } as CSSProperties)
    : undefined
  const viewport = enabled
    ? mobileViewport({
        stop,
        settled,
        dragging,
        tops: stopTops,
        coverTop: geo.coverTop,
        queryH: geo.queryH,
        onLockPointerDown: startDragFromLock,
      })
    : undefined

  return {
    layoutRef,
    probeRef,
    topBarRef,
    headBoxRef,
    sheetHandleRef: setSheetHandle,
    layoutStyle,
    viewport,
    onDragMove,
    geometry: geo,
    stop,
    settled,
    dragging,
    allowed,
    stopTops,
    handleLabel,
    announcement: track.announcement,
    requestStop,
    raiseQuietly,
    onDragStart,
    onSettle,
  }
}
