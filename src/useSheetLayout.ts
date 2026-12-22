import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { clampStop, type SheetStop, type StopTops } from './shared/lib/sheetSnap'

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

/** 화면 종류별 허용 단계(참조를 고정해 시트 쪽 effect가 렌더마다 다시 돌지 않게 한다) */
const ALLOWED: Record<SheetMode, readonly SheetStop[]> = {
  list: ['peek', 'mid', 'full'],
  detail: ['mid', 'full'],
  pick: ['peek'],
  pickSignedOut: ['mid'],
  form: ['full'],
}

/** 첫 진입·목록 복귀 기본 단계(명세 1.1) */
const FIRST_STOP: SheetStop = 'mid'

/** 중간 단계 윗선 = 부모 높이 × 이 비율(토큰 `--sheet-stop-mid` 65% = 시트 높이) */
const MID_TOP_RATIO = 0.35
/** 올림 단계 카카오 로고 띠(토큰 `--logo-strip`) */
const LOGO_STRIP_PX = 28

/** 측정이 끝나기 전 첫 값(설계 v3 4.2): 가린 위쪽 72px(안전 영역 0), 머리 160px(문구 PR 뒤 목록 머리) */
const DEFAULT_COVER_TOP = 72
const DEFAULT_HEAD_H = 160

const STOP_WORD: Record<SheetStop, string> = { peek: '접힘', mid: '반쯤 펼침', full: '모두 펼침' }

type Geometry = {
  /** 시트 부모(`.layout`) 높이 */
  parentH: number
  /** 조회 높이(숨은 탐침 `100lvh`) */
  queryH: number
  /** 가린 위쪽 띠 높이(떠 있는 검색 줄 아래끝 + 여백). C1-3에서 잰다 */
  coverTop: number
  /** 그 순간 그려진 시트 머리 높이(손잡이 줄 포함) */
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

  const [geo, setGeo] = useState<Geometry>(initialGeometry)

  const fixed = FIXED_STOP[mode]
  const allowed = ALLOWED[mode]

  const [stop, setStop] = useState<SheetStop>(FIRST_STOP)
  const [settled, setSettled] = useState<SheetStop>(FIRST_STOP)
  const [dragging, setDragging] = useState(false)
  // 제보를 시작하기 전 단계. 제보를 마치거나 그만두면 이 단계로 돌아간다(명세 8.2-1)
  const [stopBeforeSubmission, setStopBeforeSubmission] = useState<SheetStop | null>(null)

  // ── 화면 종류·켜짐이 바뀐 렌더에서 단계를 바로 맞춘다(그린 뒤 맞추면 한 프레임 엉뚱한 단계가 보인다) ──
  const [seen, setSeen] = useState({ enabled, fixed, allowed })
  if (seen.enabled !== enabled || seen.fixed !== fixed || seen.allowed !== allowed) {
    setSeen({ enabled, fixed, allowed })
    let next = stop
    if (fixed !== seen.fixed) {
      if (fixed && !seen.fixed) {
        // 제보로 들어감: 시작 전 단계를 기억하고 고정 단계로
        setStopBeforeSubmission(stop)
        next = fixed
      } else if (!fixed) {
        // 제보에서 나옴: 시작 전 단계로(그 단계가 빠졌으면 가까운 허용 단계)
        next = stopBeforeSubmission ?? FIRST_STOP
        setStopBeforeSubmission(null)
      } else {
        next = fixed
      }
    }
    // 허용 단계에서 빠진 단계(상세의 내림 등)는 가까운 허용 단계로. 알림 없음(사용자가 바꾼 단계가 아님)
    next = clampStop(next, allowed)
    if (next !== stop) setStop(next)
    // 켜짐·꺼짐 전환에서는 멈춤 알림(onSettle)이 오지 않는다. 끄던 중이었어도 여기서 멈춘 것으로 맞춘다(C1-0 v3 4.1)
    if (seen.enabled !== enabled) {
      setDragging(false)
      setSettled(next)
    } else if (!enabled) {
      // 꺼진 동안(데스크톱)에는 시트가 움직이지 않으므로 멈춘 단계도 함께 옮긴다
      setSettled(next)
    }
  }

  // 켜짐이 바뀌면 끄는 중 내 위치 버튼 위치(--sheet-live-top)도 지운다(onDragMove(null)이 와도 같은 결과)
  useLayoutEffect(() => {
    layoutRef.current?.style.removeProperty('--sheet-live-top')
  }, [enabled])

  // ── 기하 측정: 켜진 동안만. 알림 여러 개는 rAF 한 번으로 묶어 그 프레임 마지막 값만 쓴다(Q-6) ──
  useLayoutEffect(() => {
    if (!enabled) return
    const read = () =>
      setGeo((prev) => {
        const next: Geometry = {
          parentH: measured(layoutRef.current?.clientHeight, prev.parentH),
          queryH: measured(probeRef.current?.getBoundingClientRect().height, prev.queryH),
          coverTop: prev.coverTop,
          headH: measured(headBoxRef.current?.getBoundingClientRect().height, prev.headH),
        }
        return next.parentH === prev.parentH && next.queryH === prev.queryH && next.headH === prev.headH ? prev : next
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
    for (const el of [layoutRef.current, probeRef.current, headBoxRef.current]) if (el) observer.observe(el)
    return () => {
      observer.disconnect()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [enabled])

  const stopTops: StopTops = {
    peek: geo.parentH - geo.headH,
    mid: Math.round(geo.parentH * MID_TOP_RATIO),
    full: geo.coverTop + LOGO_STRIP_PX,
  }

  const requestStop = useCallback((next: SheetStop) => setStop(next), [])
  const onDragStart = useCallback(() => setDragging(true), [])
  const onSettle = useCallback((s: SheetStop) => {
    setSettled(s)
    setDragging(false)
  }, [])

  const handleLabel = `${mode === 'detail' ? '상세' : '목록'} 높이 조절, 지금 ${STOP_WORD[stop]}`

  return {
    layoutRef,
    probeRef,
    headBoxRef,
    geometry: geo,
    stop,
    settled,
    dragging,
    allowed,
    stopTops,
    handleLabel,
    requestStop,
    onDragStart,
    onSettle,
  }
}
