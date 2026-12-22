import type { FocusArea } from './features/map/mapFocus'
import type { MapViewport } from './features/map/KakaoMap'
import type { SheetStop, StopTops } from './shared/lib/sheetSnap'

/**
 * 모바일 시트 단계와 지도 틀의 관계(PR-C 설계 v3 4.3, 명세 1.1·1.2·5·6절). DOM·SDK를 쓰지 않는 순수 함수만 둔다.
 * 위치는 모두 시트 부모(`.layout`) 맨 위 기준 px다.
 */

/** 중간 단계 윗선 = 부모 높이 × 이 비율(토큰 `--sheet-stop-mid` 65%는 시트 높이) */
export const MID_TOP_RATIO = 0.35
/** 올림 단계 카카오 로고 띠(토큰 `--logo-strip`) */
export const LOGO_STRIP_PX = 28
/** 이웃 단계 사이 최소 간격 = 선택 핀 크기(토큰 `--pin-size-on`, 명세 1.1 r4b) */
export const STOP_GAP_PX = 52

const ALL_STOPS: readonly SheetStop[] = ['peek', 'mid', 'full']
const WITHOUT_PEEK: readonly SheetStop[] = ['mid', 'full']

/** 날 값: 내림 = 부모 − 머리, 중간 = 부모 × 0.35, 올림 = 가린 위쪽 + 로고 띠(명세 1.1) */
export function rawStopTops(parentH: number, headH: number, coverTop: number): StopTops {
  return { peek: parentH - headH, mid: Math.round(parentH * MID_TOP_RATIO), full: coverTop + LOGO_STRIP_PX }
}

/**
 * 단계 순서 규칙(명세 1.1 r4b, 디자인 추가 결정 C). 사용자가 바꿀 수 있는 단계에만 쓴다(고정 단계 화면은 날 값 그대로).
 * ① 중간이 올림 + gap보다 높으면 중간 = 올림 + gap ② 그 뒤 내림이 중간 + gap보다 높으면 내림을 뺀다.
 */
export function orderStops(raw: StopTops, gap: number = STOP_GAP_PX): { tops: StopTops; available: readonly SheetStop[] } {
  const mid = Math.max(raw.mid, raw.full + gap)
  const tops = { ...raw, mid }
  return { tops, available: raw.peek - mid < gap ? WITHOUT_PEEK : ALL_STOPS }
}

/** 초점 영역: 가린 위쪽 띠 아래부터 "목표 단계와 중간 중 아래쪽 윗선"까지(명세 6절). 올림·상세는 중간 값 */
export function focusArea(stop: SheetStop, tops: StopTops, coverTop: number): FocusArea {
  return { top: coverTop, bottom: Math.max(tops[stop], tops.mid) }
}

/** 지도 틀 높이: 끄는 동안은 부모 전체, 멈추면 멈춘 단계 윗선(명세 1.2 A1) */
export function frameHeight(settled: SheetStop, dragging: boolean, tops: StopTops, parentH: number): number {
  return dragging ? parentH : tops[settled]
}

/**
 * 화면 밖에 있는 본문 높이(C1-X 3, fe-part-lead c1x_item3). 시트 높이는 올림 기준 고정이라 단계 s에서는 본문 아래
 * tops[s] − tops.full만큼이 화면 밖이다. 목표·멈춘 단계 중 낮은 쪽을 따라, 올라가는 동안은 여백을 유지하고 올림에 멈춘 뒤 뺀다
 */
export function bodyHiddenHeight(stop: SheetStop, settled: SheetStop, tops: StopTops): number {
  return Math.max(0, Math.max(tops[stop], tops[settled]) - tops.full)
}

/** 잠금 막(28px 띠): 올림에 멈춘 동안만. 제보 올림 고정도 같다(명세 5절 r4) */
export function isLocked(settled: SheetStop, dragging: boolean): boolean {
  return settled === 'full' && !dragging
}

type MobileViewportInput = {
  stop: SheetStop
  settled: SheetStop
  dragging: boolean
  tops: StopTops
  coverTop: number
  queryH: number
  /** 잠금 막을 누르면 시트 끌기로 넘긴다(BottomSheet `startDragFrom`) */
  onLockPointerDown: NonNullable<MapViewport['lock']>['onPointerDown']
}

/** 모바일 지도 틀의 쓰임. focusArea와 queryHeight는 늘 함께 넘긴다(C0 넘김 15) */
export function mobileViewport({ stop, settled, dragging, tops, coverTop, queryH, onLockPointerDown }: MobileViewportInput): MapViewport {
  return {
    anchor: 'top',
    queryHeight: queryH,
    focusArea: focusArea(stop, tops, coverTop),
    panOnlyIfOutside: true,
    lock: isLocked(settled, dragging) ? { onPointerDown: onLockPointerDown } : undefined,
  }
}
