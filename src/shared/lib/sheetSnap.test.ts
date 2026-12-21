import { describe, expect, it } from 'vitest'
import {
  clampStop,
  nextStopOnTap,
  pickStop,
  releaseVelocity,
  rubberBand,
  SHEET_FLING_VELOCITY,
  stepStop,
  type SheetStop,
  type StopTops,
} from './sheetSnap'

const ALL: readonly SheetStop[] = ['peek', 'mid', 'full']
const DETAIL: readonly SheetStop[] = ['mid', 'full']

describe('sheetSnap — 스파이크에서 옮긴 4건', () => {
  // 스파이크 computeStopTops(780, 0, 0)과 같은 값
  const spike: StopTops = { full: 72, mid: 273, peek: 700 }

  it('느리게 놓으면 가장 가까운 단계', () => {
    expect(pickStop(200, 0, spike, ALL)).toBe('mid')
    expect(pickStop(150, 0.1, spike, ALL)).toBe('full')
    expect(pickStop(600, -0.1, spike, ALL)).toBe('peek')
  })

  it('빠르게 놓으면 끌던 방향의 다음 단계', () => {
    expect(pickStop(260, -0.8, spike, ALL)).toBe('full')
    expect(pickStop(290, 0.8, spike, ALL)).toBe('peek')
    expect(pickStop(650, -0.8, spike, ALL)).toBe('mid')
    expect(pickStop(60, -0.8, spike, ALL)).toBe('full')
  })

  it('손잡이 누르기 순환: 내림 → 중간 → 올림 → 중간', () => {
    expect(nextStopOnTap('peek', ALL)).toBe('mid')
    expect(nextStopOnTap('mid', ALL)).toBe('full')
    expect(nextStopOnTap('full', ALL)).toBe('mid')
  })

  it('끝을 넘어 끌면 0.3 비율로 저항한다', () => {
    expect(rubberBand(62, spike, ALL)).toBeCloseTo(69)
    expect(rubberBand(710, spike, ALL)).toBeCloseTo(703)
    expect(rubberBand(400, spike, ALL)).toBe(400)
  })
})

describe('pickStop 경계값(360×780: peek 620 / mid 273 / full 100)', () => {
  const tops: StopTops = { peek: 620, mid: 273, full: 100 }

  it.each([
    // [놓은 y, 속도, 기대]
    [100, 0, 'full'],
    [186, 0, 'full'], // 가운데(186.5)보다 위
    [187, 0, 'mid'],
    [273, 0, 'mid'],
    [446, 0, 'mid'], // 가운데(446.5)보다 위
    [447, 0, 'peek'],
    [700, 0, 'peek'], // 끝 너머
    [40, 0, 'full'], // 끝 너머
  ] as const)('느리게 y=%d → %s', (y, v, expected) => {
    expect(pickStop(y, v, tops, ALL)).toBe(expected)
  })

  it('가운데에 정확히 놓으면 낮은 단계(스파이크와 같은 규칙)', () => {
    const even: StopTops = { peek: 600, mid: 300, full: 100 }
    expect(pickStop(200, 0, even, ALL)).toBe('mid')
    expect(pickStop(450, 0, even, ALL)).toBe('peek')
  })

  it('임계 속도 0.5px/ms는 던지기로 본다(이상), 0.49는 아니다', () => {
    expect(SHEET_FLING_VELOCITY).toBe(0.5)
    expect(pickStop(250, -0.5, tops, ALL)).toBe('full')
    expect(pickStop(250, -0.49, tops, ALL)).toBe('mid')
    expect(pickStop(290, 0.5, tops, ALL)).toBe('peek')
    expect(pickStop(290, 0.49, tops, ALL)).toBe('mid')
  })

  it('임계 속도는 인자로 바꿀 수 있다(폰 확인 P2)', () => {
    expect(pickStop(250, -0.5, tops, ALL, 0.8)).toBe('mid')
    expect(pickStop(250, -0.9, tops, ALL, 0.8)).toBe('full')
  })

  it('단계 위에 그대로 서 있다가 던지면 그 방향 다음 단계(1px 안은 같은 자리로 봄)', () => {
    expect(pickStop(273, -0.8, tops, ALL)).toBe('full')
    expect(pickStop(273.5, 0.8, tops, ALL)).toBe('peek')
  })

  it('끝 단계를 넘어 더 던지면 끝 단계에 머문다', () => {
    expect(pickStop(90, -1, tops, ALL)).toBe('full')
    expect(pickStop(640, 1, tops, ALL)).toBe('peek')
  })

  it('허용 단계 밖은 고르지 않는다: 상세(중간·올림)에서 아래로 놓아도 중간', () => {
    expect(pickStop(600, 0, tops, DETAIL)).toBe('mid')
    expect(pickStop(400, 1, tops, DETAIL)).toBe('mid')
    expect(pickStop(200, 0.8, tops, DETAIL)).toBe('mid')
    expect(pickStop(200, -0.8, tops, DETAIL)).toBe('full')
  })

  it('한 단계만 허용하면 늘 그 단계', () => {
    expect(pickStop(100, -1, tops, ['peek'])).toBe('peek')
    expect(pickStop(600, 1, tops, ['full'])).toBe('full')
    expect(pickStop(400, 0, tops, ['mid'])).toBe('mid')
  })
})

describe('nextStopOnTap — 손잡이 누르기', () => {
  it('상세(중간·올림): 올림 ↔ 중간', () => {
    expect(nextStopOnTap('full', DETAIL)).toBe('mid')
    expect(nextStopOnTap('mid', DETAIL)).toBe('full')
  })

  it('허용되지 않은 단계에서 누르면 가까운 허용 단계로(내림이 빠진 화면의 내림 → 중간)', () => {
    expect(nextStopOnTap('peek', DETAIL)).toBe('mid')
  })

  it('한 단계만 허용하면 그대로', () => {
    expect(nextStopOnTap('peek', ['peek'])).toBe('peek')
    expect(nextStopOnTap('full', ['full'])).toBe('full')
  })

  it('허용 목록 순서가 섞여 있어도 단계 순서로 본다', () => {
    expect(nextStopOnTap('mid', ['full', 'peek', 'mid'])).toBe('full')
    expect(nextStopOnTap('full', ['full', 'mid'])).toBe('mid')
  })
})

describe('stepStop — ↑↓ 키', () => {
  it('세 단계에서 한 단계씩, 끝이면 그대로', () => {
    expect(stepStop('peek', 'up', ALL)).toBe('mid')
    expect(stepStop('mid', 'up', ALL)).toBe('full')
    expect(stepStop('full', 'up', ALL)).toBe('full')
    expect(stepStop('full', 'down', ALL)).toBe('mid')
    expect(stepStop('mid', 'down', ALL)).toBe('peek')
    expect(stepStop('peek', 'down', ALL)).toBe('peek')
  })

  it('상세(중간·올림)에서는 중간 아래로 내려가지 않는다', () => {
    expect(stepStop('mid', 'down', DETAIL)).toBe('mid')
    expect(stepStop('full', 'down', DETAIL)).toBe('mid')
    expect(stepStop('mid', 'up', DETAIL)).toBe('full')
  })

  it('한 단계만 허용하면 그대로', () => {
    expect(stepStop('peek', 'up', ['peek'])).toBe('peek')
    expect(stepStop('full', 'down', ['full'])).toBe('full')
  })
})

describe('clampStop', () => {
  it('허용되면 그대로, 아니면 위쪽 가까운 허용 단계, 없으면 가장 높은 허용 단계', () => {
    expect(clampStop('mid', ALL)).toBe('mid')
    expect(clampStop('peek', DETAIL)).toBe('mid')
    expect(clampStop('full', ['peek'])).toBe('peek')
    expect(clampStop('full', ['peek', 'mid'])).toBe('mid')
  })

  it('빈 허용 목록은 세 단계 모두로 본다', () => {
    expect(clampStop('peek', [])).toBe('peek')
  })
})

describe('rubberBand — 허용 단계 기준', () => {
  const tops: StopTops = { peek: 620, mid: 273, full: 100 }

  it('상세(중간·올림)는 중간 아래로 끌 때 저항', () => {
    expect(rubberBand(373, tops, DETAIL)).toBeCloseTo(303)
    expect(rubberBand(200, tops, DETAIL)).toBe(200)
    expect(rubberBand(90, tops, DETAIL)).toBeCloseTo(97)
  })

  it('비율은 인자로 바꿀 수 있다', () => {
    expect(rubberBand(0, tops, ALL, 0.5)).toBeCloseTo(50)
  })
})

describe('releaseVelocity — 최근 100ms 표본', () => {
  it('(마지막 y − 처음 y) / 시간', () => {
    expect(releaseVelocity([{ t: 0, y: 400 }, { t: 50, y: 375 }, { t: 100, y: 350 }])).toBeCloseTo(-0.5)
  })

  it('100ms보다 오래된 표본은 뺀다', () => {
    // 처음엔 천천히, 마지막 100ms에 빠르게 아래로
    const samples = [
      { t: 0, y: 300 },
      { t: 200, y: 302 },
      { t: 300, y: 304 },
      { t: 350, y: 334 },
      { t: 400, y: 364 },
    ]
    expect(releaseVelocity(samples)).toBeCloseTo(0.6)
    expect(releaseVelocity(samples, 1000)).toBeCloseTo(0.16)
  })

  it('표본이 100ms보다 성겨도 마지막 두 개는 쓴다', () => {
    expect(releaseVelocity([{ t: 0, y: 0 }, { t: 500, y: 100 }])).toBeCloseTo(0.2)
  })

  it('표본이 하나뿐이거나 시간이 0이면 0', () => {
    expect(releaseVelocity([])).toBe(0)
    expect(releaseVelocity([{ t: 10, y: 10 }])).toBe(0)
    expect(releaseVelocity([{ t: 10, y: 10 }, { t: 10, y: 50 }])).toBe(0)
  })
})
