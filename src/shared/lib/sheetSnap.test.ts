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

describe('pickStop 경계값 보강 — 단계 사이·1px 허용·속도 임계 전후', () => {
  const tops: StopTops = { peek: 620, mid: 273, full: 100 }

  it('단계 사이에서 위로 던지면 바로 위 단계(가까운 쪽이 아니라 방향 기준)', () => {
    expect(pickStop(400, -0.8, tops, ALL)).toBe('mid')
    expect(pickStop(200, -0.8, tops, ALL)).toBe('full')
    // 가운데보다 아래(peek에 가까움)에서 놓아도 위로 던졌으면 mid
    expect(pickStop(600, -0.8, tops, ALL)).toBe('mid')
  })

  it('단계 사이에서 아래로 던지면 바로 아래 단계', () => {
    expect(pickStop(500, 0.8, tops, ALL)).toBe('peek')
    expect(pickStop(150, 0.8, tops, ALL)).toBe('mid')
    // 가운데보다 위(full에 가까움)에서 놓아도 아래로 던졌으면 mid
    expect(pickStop(120, 0.8, tops, ALL)).toBe('mid')
  })

  it('1px 허용 경계: 단계 윗선에서 1px 안은 같은 자리, 1px 넘으면 그 단계는 지나간 것', () => {
    // 위로 던짐: 단계 윗선 < 놓은 y − 1 이어야 "위에 있는 단계"
    expect(pickStop(274, -0.8, tops, ALL)).toBe('full')
    expect(pickStop(274.01, -0.8, tops, ALL)).toBe('mid')
    // 아래로 던짐: 단계 윗선 > 놓은 y + 1
    expect(pickStop(272, 0.8, tops, ALL)).toBe('peek')
    expect(pickStop(271.99, 0.8, tops, ALL)).toBe('mid')
  })

  it('임계 속도 바로 전후(아래·위 방향 모두)', () => {
    expect(pickStop(250, -0.4999, tops, ALL)).toBe('mid')
    expect(pickStop(250, -0.5, tops, ALL)).toBe('full')
    expect(pickStop(300, 0.4999, tops, ALL)).toBe('mid')
    expect(pickStop(300, 0.5, tops, ALL)).toBe('peek')
    // 부호만 바뀐 같은 크기는 같은 규칙(방향만 반대)
    expect(pickStop(450, 0.5, tops, ALL)).toBe('peek')
    expect(pickStop(450, -0.5, tops, ALL)).toBe('mid')
  })

  it('느린 놓기에서 가운데 정확히는 낮은 단계, 가운데 전후 0.5px는 가까운 쪽', () => {
    expect(pickStop(186.5, 0, tops, ALL)).toBe('mid')
    expect(pickStop(186.4, 0, tops, ALL)).toBe('full')
    expect(pickStop(446.5, 0, tops, ALL)).toBe('peek')
    expect(pickStop(446.4, 0, tops, ALL)).toBe('mid')
  })

  it('상세(중간·올림)의 던지기: 중간 아래로는 못 가고 가장 낮은 허용 단계에 머문다', () => {
    expect(pickStop(150, 0.8, tops, DETAIL)).toBe('mid')
    expect(pickStop(273, 0.8, tops, DETAIL)).toBe('mid')
    expect(pickStop(273, -0.8, tops, DETAIL)).toBe('full')
    expect(pickStop(500, -0.8, tops, DETAIL)).toBe('mid')
  })

  it('낮은 두 단계만(내림·중간) 허용하면 위로 던져도 중간까지', () => {
    const lower: readonly SheetStop[] = ['peek', 'mid']
    expect(pickStop(620, -0.8, tops, lower)).toBe('mid')
    expect(pickStop(273, -0.8, tops, lower)).toBe('mid')
    expect(pickStop(100, 0, tops, lower)).toBe('mid')
  })

  it('허용 목록 순서가 섞여도(올림 먼저) 결과가 같다', () => {
    expect(pickStop(400, -0.8, tops, ['full', 'peek', 'mid'])).toBe('mid')
    expect(pickStop(400, 0.8, tops, ['full', 'peek', 'mid'])).toBe('peek')
  })
})

describe('손잡이·키 보강 — 허용 단계 조합', () => {
  it('nextStopOnTap: 내림·중간만 → 둘 사이를 오간다', () => {
    const lower: readonly SheetStop[] = ['peek', 'mid']
    expect(nextStopOnTap('peek', lower)).toBe('mid')
    expect(nextStopOnTap('mid', lower)).toBe('peek')
  })

  it('nextStopOnTap: 내림·올림만 → 둘 사이를 오간다', () => {
    const ends: readonly SheetStop[] = ['peek', 'full']
    expect(nextStopOnTap('peek', ends)).toBe('full')
    expect(nextStopOnTap('full', ends)).toBe('peek')
    // 허용 밖(중간)에서 누르면 위쪽 가까운 허용 단계
    expect(nextStopOnTap('mid', ends)).toBe('full')
  })

  it('nextStopOnTap: 허용 밖 단계에서는 먼저 가까운 허용 단계로 들어온다(상세에서 내림)', () => {
    expect(nextStopOnTap('peek', DETAIL)).toBe('mid')
  })

  it('stepStop: 허용 밖 단계에서는 방향과 상관없이 허용 단계로 먼저 들어온다', () => {
    expect(stepStop('peek', 'up', DETAIL)).toBe('mid')
    expect(stepStop('peek', 'down', DETAIL)).toBe('mid')
  })

  it('stepStop: 내림·올림만 허용하면 한 번에 끝에서 끝', () => {
    const ends: readonly SheetStop[] = ['peek', 'full']
    expect(stepStop('peek', 'up', ends)).toBe('full')
    expect(stepStop('full', 'down', ends)).toBe('peek')
    expect(stepStop('full', 'up', ends)).toBe('full')
  })

  it('stepStop·nextStopOnTap: 같은 단계가 겹쳐 있어도 한 단계로 본다', () => {
    expect(stepStop('mid', 'up', ['mid', 'mid'])).toBe('mid')
    expect(nextStopOnTap('mid', ['mid', 'mid'])).toBe('mid')
  })
})

describe('rubberBand 보강 — 끝 경계와 허용 조합', () => {
  const tops: StopTops = { peek: 620, mid: 273, full: 100 }

  it('허용 단계 끝 바로 위·아래는 저항이 없고 1px 넘으면 0.3배', () => {
    expect(rubberBand(100, tops, ALL)).toBe(100)
    expect(rubberBand(620, tops, ALL)).toBe(620)
    expect(rubberBand(99, tops, ALL)).toBeCloseTo(100 - 0.3)
    expect(rubberBand(621, tops, ALL)).toBeCloseTo(620 + 0.3)
  })

  it('상세(중간·올림): 중간 아래로 끌면 저항, 내림 위치까지 내려가도 중간 근처', () => {
    expect(rubberBand(273, tops, DETAIL)).toBe(273)
    expect(rubberBand(620, tops, DETAIL)).toBeCloseTo(273 + 347 * 0.3)
  })

  it('한 단계만 허용하면 위·아래 모두 그 단계 기준으로 저항', () => {
    expect(rubberBand(200, tops, ['mid'])).toBeCloseTo(273 - 73 * 0.3)
    expect(rubberBand(400, tops, ['mid'])).toBeCloseTo(273 + 127 * 0.3)
    expect(rubberBand(273, tops, ['mid'])).toBe(273)
  })
})

describe('releaseVelocity 보강 — 100ms 창 경계와 방향', () => {
  it('마지막 표본에서 정확히 100ms 전 표본은 창 안, 101ms 전은 밖', () => {
    expect(releaseVelocity([{ t: 0, y: 0 }, { t: 100, y: 50 }])).toBeCloseTo(0.5)
    expect(
      releaseVelocity([
        { t: 0, y: 0 },
        { t: 1, y: 10 },
        { t: 101, y: 60 },
      ]),
    ).toBeCloseTo(0.5) // 0ms 표본은 밖, 1ms 표본(y=10)부터 (60−10)/100
  })

  it('위로 움직이면 음수', () => {
    expect(releaseVelocity([{ t: 0, y: 100 }, { t: 50, y: 50 }])).toBeCloseTo(-1)
  })

  it('끝에서 멈췄으면 0(오래전 빠른 움직임은 속도에 들지 않는다)', () => {
    expect(
      releaseVelocity([
        { t: 0, y: 0 },
        { t: 20, y: 100 },
        { t: 400, y: 100 },
        { t: 500, y: 100 },
      ]),
    ).toBe(0)
  })
})
