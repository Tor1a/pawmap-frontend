/**
 * 하단 시트 단계 계산(순수 함수). 위치는 모두 "시트 윗선 y(px, 시트 부모 맨 위 기준)"이고,
 * y가 작을수록 시트가 높이 올라와 있다. 단계 위치(stopTops)는 부모가 계산해 넘긴다(설계 v3 3.1·4.3).
 *
 * 놓기 판정 값(임계 속도·판정 거리·표본 시간)은 대표 폰 확인(설계 v3 12절 P2)에 따라 바뀔 수 있어
 * 상수로 내보내고 함수 인자의 기본값으로만 쓴다.
 */

export type SheetStop = 'peek' | 'mid' | 'full'
export type StopTops = Record<SheetStop, number>
export type SheetDirection = 'up' | 'down'

/** 낮은 단계 → 높은 단계 */
export const STOP_ORDER: readonly SheetStop[] = ['peek', 'mid', 'full']

/** 이 속도(px/ms) 이상으로 놓으면 끌던 방향의 다음 단계(토큰 `--sheet-fling-v`, 명세 1.2) */
export const SHEET_FLING_VELOCITY = 0.5
/** 손가락이 이만큼(px) 넘게 움직인 순간 이번 동작의 종류를 한 번 정한다(스파이크 5절 4) */
export const SHEET_DRAG_SLOP = 6
/** 놓을 때 속도는 최근 이 시간(ms) 안의 표본으로 낸다(스파이크 5절 6) */
export const SHEET_VELOCITY_WINDOW_MS = 100
/** 끝 단계를 넘어 끌 때 따라가는 비율 */
export const SHEET_RUBBER_BAND = 0.3

const rank = (stop: SheetStop) => STOP_ORDER.indexOf(stop)

/** 허용 단계를 낮은 → 높은 순으로. 비어 있으면 세 단계 모두로 본다. */
function orderedAllowed(allowed: readonly SheetStop[]): SheetStop[] {
  const list = STOP_ORDER.filter((s) => allowed.includes(s))
  return list.length ? list : [...STOP_ORDER]
}

/**
 * 허용되지 않은 단계를 허용 단계로 옮긴다. 위쪽(높은 단계)에서 가장 가까운 것을 먼저, 없으면 아래쪽에서.
 * 예: 허용 ['mid','full']에서 내림 → 중간(설계 v3 4.3 "내림이 빠지면 중간으로").
 */
export function clampStop(stop: SheetStop, allowed: readonly SheetStop[]): SheetStop {
  const list = orderedAllowed(allowed)
  if (list.includes(stop)) return stop
  return list.find((s) => rank(s) > rank(stop)) ?? list[list.length - 1]
}

/**
 * 손 뗀 위치와 속도로 멈출 단계를 고른다.
 * @param velocity px/ms. 양수 = 아래로(시트가 내려가는 방향)
 */
export function pickStop(
  releaseY: number,
  velocity: number,
  stopTops: StopTops,
  allowed: readonly SheetStop[],
  flingVelocity: number = SHEET_FLING_VELOCITY,
): SheetStop {
  const list = orderedAllowed(allowed)
  if (Math.abs(velocity) >= flingVelocity) {
    if (velocity < 0) {
      // 위로 던짐: 지금 위치보다 위에 있는 단계 중 가장 가까운 것, 없으면 가장 높은 단계
      const above = list.filter((s) => stopTops[s] < releaseY - 1)
      if (above.length) return above.reduce((a, b) => (stopTops[a] >= stopTops[b] ? a : b))
      return list.reduce((a, b) => (stopTops[a] <= stopTops[b] ? a : b))
    }
    const below = list.filter((s) => stopTops[s] > releaseY + 1)
    if (below.length) return below.reduce((a, b) => (stopTops[a] <= stopTops[b] ? a : b))
    return list.reduce((a, b) => (stopTops[a] >= stopTops[b] ? a : b))
  }
  // 느리게 놓음: 가장 가까운 단계. 거리가 같으면 낮은 단계(스파이크와 같음)
  return list.reduce((a, b) => (Math.abs(stopTops[a] - releaseY) <= Math.abs(stopTops[b] - releaseY) ? a : b))
}

/**
 * 손잡이 누르기(Enter·Space 포함). 가장 높은 허용 단계에서는 한 단계 내려가고, 그 밖에는 한 단계 올라간다.
 * 세 단계: 내림 → 중간 → 올림 → 중간. 상세(['mid','full']): 올림 ↔ 중간. 한 단계뿐이면 그대로.
 */
export function nextStopOnTap(stop: SheetStop, allowed: readonly SheetStop[]): SheetStop {
  const list = orderedAllowed(allowed)
  const current = clampStop(stop, list)
  if (current !== stop) return current
  const i = list.indexOf(current)
  if (i === list.length - 1) return list[Math.max(0, i - 1)]
  return list[i + 1]
}

/** ↑(up)·↓(down) 키: 허용 단계 안에서 한 단계. 끝이면 그대로. */
export function stepStop(stop: SheetStop, dir: SheetDirection, allowed: readonly SheetStop[]): SheetStop {
  const list = orderedAllowed(allowed)
  const current = clampStop(stop, list)
  if (current !== stop) return current
  const i = list.indexOf(current) + (dir === 'up' ? 1 : -1)
  return list[Math.min(list.length - 1, Math.max(0, i))]
}

/** 허용 단계 중 가장 높은 단계 위·가장 낮은 단계 아래로 끌면 저항을 준다. */
export function rubberBand(
  y: number,
  stopTops: StopTops,
  allowed: readonly SheetStop[],
  factor: number = SHEET_RUBBER_BAND,
): number {
  const tops = orderedAllowed(allowed).map((s) => stopTops[s])
  const min = Math.min(...tops)
  const max = Math.max(...tops)
  if (y < min) return min - (min - y) * factor
  if (y > max) return max + (y - max) * factor
  return y
}

export interface DragSample {
  /** ms */
  t: number
  /** 손가락 y(px) */
  y: number
}

/**
 * 놓을 때 속도(px/ms, 양수 = 아래로). 마지막 표본에서 windowMs 안의 표본만 쓰고(최소 2개),
 * (마지막 y − 처음 y) / 시간. 표본이 모자라거나 시간이 0이면 0.
 */
export function releaseVelocity(samples: readonly DragSample[], windowMs: number = SHEET_VELOCITY_WINDOW_MS): number {
  if (samples.length < 2) return 0
  const last = samples[samples.length - 1]
  let start = 0
  while (start < samples.length - 2 && last.t - samples[start].t > windowMs) start += 1
  const first = samples[start]
  const dt = last.t - first.t
  return dt > 0 ? (last.y - first.y) / dt : 0
}
