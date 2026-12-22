import { describe, expect, it, vi } from 'vitest'
import { bodyHiddenHeight, focusArea, frameHeight, isLocked, mobileViewport, orderStops, rawStopTops, STOP_GAP_PX } from './sheetViewport'
import type { SheetStop } from './shared/lib/sheetSnap'

const STOPS: SheetStop[] = ['peek', 'mid', 'full']

describe('sheetViewport 단계 윗선(명세 1.1)', () => {
  it('360×780, 가린 위쪽 72, 머리 160: 내림 620 / 중간 273 / 올림 100', () => {
    expect(rawStopTops(780, 160, 72)).toEqual({ peek: 620, mid: 273, full: 100 })
  })

  it('아이폰(가린 위쪽 119): 올림 147', () => {
    expect(rawStopTops(852, 160, 119).full).toBe(147)
  })

  it('lockRects 전제: 가린 위쪽이 72 이상이면 올림 틀 높이는 100 이상이다(넘김 18)', () => {
    for (const coverTop of [72, 90, 119])
      expect(frameHeight('full', false, rawStopTops(780, 160, coverTop), 780)).toBeGreaterThanOrEqual(100)
  })
})

describe('sheetViewport 단계 순서 규칙(설계 v3 4.3 표, 명세 1.1 r4b)', () => {
  // [이름, parentH, 머리, 기대 윗선, 기대 허용 단계]. 가린 위쪽은 모두 72.
  const cases: [string, number, number, { peek: number; mid: number; full: number }, SheetStop[]][] = [
    ['360×780 머리 160', 780, 160, { peek: 620, mid: 273, full: 100 }, STOPS],
    ['360×640 머리 160', 640, 160, { peek: 480, mid: 224, full: 100 }, STOPS],
    ['360×640 머리 204', 640, 204, { peek: 436, mid: 224, full: 100 }, STOPS],
    ['360×640 주소창 보임(560) 머리 204', 560, 204, { peek: 356, mid: 196, full: 100 }, STOPS],
    ['640×360 주소창 보임(300) 머리 204', 300, 204, { peek: 96, mid: 152, full: 100 }, ['mid', 'full']],
    ['640×360 머리 160', 360, 160, { peek: 200, mid: 152, full: 100 }, ['mid', 'full']],
    ['경계 ① 간격 정확히 52', 400, 196, { peek: 204, mid: 152, full: 100 }, STOPS],
    ['경계 ② 간격 51', 400, 197, { peek: 203, mid: 152, full: 100 }, ['mid', 'full']],
    ['경계 ③ 중간 끌어내림 없음', 440, 160, { peek: 280, mid: 154, full: 100 }, STOPS],
  ]

  it.each(cases)('%s', (_name, parentH, headH, tops, available) => {
    const result = orderStops(rawStopTops(parentH, headH, 72))
    expect(result.tops).toEqual(tops)
    expect(result.available).toEqual(available)
  })

  it.each(cases)('%s: 허용 단계는 위에서부터 올림 < 중간 < 내림이고 이웃 간격이 52 이상이다', (_name, parentH, headH) => {
    const { tops, available } = orderStops(rawStopTops(parentH, headH, 72))
    const ys = [...available].reverse().map((s) => tops[s])
    for (let i = 1; i < ys.length; i += 1) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(STOP_GAP_PX)
  })
})

describe('sheetViewport 초점 영역·틀 높이·잠금(명세 1.2·5·6절)', () => {
  const tops = { peek: 620, mid: 273, full: 100 }

  it('초점 영역은 가린 위쪽부터 목표 단계와 중간 중 아래쪽 윗선까지. 올림은 중간 값', () => {
    expect(focusArea('peek', tops, 72)).toEqual({ top: 72, bottom: 620 })
    expect(focusArea('mid', tops, 72)).toEqual({ top: 72, bottom: 273 })
    expect(focusArea('full', tops, 72)).toEqual({ top: 72, bottom: 273 })
  })

  it('틀 높이는 멈춘 단계 윗선, 끄는 중이면 부모 높이', () => {
    expect(STOPS.map((s) => frameHeight(s, false, tops, 780))).toEqual([620, 273, 100])
    for (const s of STOPS) expect(frameHeight(s, true, tops, 780)).toBe(780)
  })

  it('잠금은 올림에 멈춘 동안만', () => {
    expect(isLocked('full', false)).toBe(true)
    expect(isLocked('full', true)).toBe(false)
    expect(isLocked('mid', false)).toBe(false)
    expect(isLocked('peek', false)).toBe(false)
  })

  it('모바일 viewport는 위쪽 기준이고 초점 영역과 조회 높이를 늘 함께 넘긴다. 초점은 목표 단계, 잠금은 멈춘 단계를 따른다', () => {
    const onLockPointerDown = vi.fn()
    const base = { tops, coverTop: 72, queryH: 780, onLockPointerDown }
    for (const stop of STOPS) {
      for (const settled of STOPS) {
        for (const dragging of [false, true]) {
          const vp = mobileViewport({ ...base, stop, settled, dragging })
          expect(vp.anchor).toBe('top')
          expect(vp.panOnlyIfOutside).toBe(true)
          expect(vp.queryHeight).toBe(780)
          expect(vp.focusArea).toEqual(focusArea(stop, tops, 72))
          expect(vp.lock).toEqual(isLocked(settled, dragging) ? { onPointerDown: onLockPointerDown } : undefined)
        }
      }
    }
  })
})

describe('sheetViewport 아이폰 가린 위쪽(119) 경계값(C1-6)', () => {
  // [이름, parentH, 머리, 기대 윗선, 기대 허용 단계]. 가린 위쪽은 모두 119.
  const cases: [string, number, number, { peek: number; mid: number; full: number }, SheetStop[]][] = [
    ['393×852 머리 160', 852, 160, { peek: 692, mid: 298, full: 147 }, STOPS],
    ['393×852 머리 204', 852, 204, { peek: 648, mid: 298, full: 147 }, STOPS],
    ['393×852 주소창 보임(760)', 760, 160, { peek: 600, mid: 266, full: 147 }, STOPS],
    ['중간이 올림 + 52 아래로 끌려 내려감(400)', 400, 160, { peek: 240, mid: 199, full: 147 }, ['mid', 'full']],
    ['가로 852×393', 393, 160, { peek: 233, mid: 199, full: 147 }, ['mid', 'full']],
  ]

  it.each(cases)('%s', (_name, parentH, headH, tops, available) => {
    const result = orderStops(rawStopTops(parentH, headH, 119))
    expect(result.tops).toEqual(tops)
    expect(result.available).toEqual(available)
  })

  it('가린 위쪽 119에서도 올림 틀 높이는 100 이상이고 잠금 막(28px)은 지도 위 띠 안이다', () => {
    const tops = rawStopTops(852, 160, 119)
    expect(frameHeight('full', false, tops, 852)).toBe(147)
    expect(frameHeight('full', false, tops, 852)).toBeGreaterThanOrEqual(100)
    expect(tops.full - 119).toBe(28)
  })

  it('초점 영역은 119부터이고, 올림·상세는 중간 윗선까지, 내림은 내림 윗선까지다', () => {
    const tops = rawStopTops(852, 160, 119)
    expect(focusArea('peek', tops, 119)).toEqual({ top: 119, bottom: 692 })
    expect(focusArea('mid', tops, 119)).toEqual({ top: 119, bottom: 298 })
    expect(focusArea('full', tops, 119)).toEqual({ top: 119, bottom: 298 })
  })

  it('가린 위쪽이 72에서 119로 커지면 올림 윗선만 47 내려가고 중간·내림은 그대로다(순서 규칙에 걸리지 않는 화면)', () => {
    const before = rawStopTops(852, 160, 72)
    const after = rawStopTops(852, 160, 119)
    expect(after.full - before.full).toBe(47)
    expect(after.mid).toBe(before.mid)
    expect(after.peek).toBe(before.peek)
  })

  it('고정 단계 화면(제보)은 순서 규칙을 쓰지 않으므로 날 값 그대로다(올림 147, 중간 윗선이 올림보다 낮아도 그대로)', () => {
    const raw = rawStopTops(400, 160, 119)
    expect(raw).toEqual({ peek: 240, mid: 140, full: 147 })
  })
})

describe('sheetViewport 회전·머리 높이 경계값(C1-6)', () => {
  it('회전 360×640 → 640×360(머리 204): 내림이 빠지고 중간은 올림 + 52에 맞춰진다', () => {
    expect(orderStops(rawStopTops(640, 204, 72))).toMatchObject({ tops: { peek: 436, mid: 224, full: 100 }, available: STOPS })
    expect(orderStops(rawStopTops(360, 204, 72))).toMatchObject({ tops: { peek: 156, mid: 152, full: 100 }, available: ['mid', 'full'] })
  })

  it('머리 높이를 1px씩 바꾸면(400px 화면, 가린 위쪽 72) 196까지 내림이 있고 197부터 없다. 내림 윗선은 늘 부모 − 머리다', () => {
    for (let head = 150; head <= 230; head += 1) {
      const { tops, available } = orderStops(rawStopTops(400, head, 72))
      expect(tops.peek).toBe(400 - head)
      expect(available.includes('peek'), `머리 ${head}`).toBe(head <= 196)
    }
  })

  it('허용된 단계끼리는 어떤 머리 높이·화면 높이·가린 위쪽에서도 올림 < 중간 < 내림이고 간격이 52 이상이다', () => {
    for (const coverTop of [72, 119])
      for (let parentH = 300; parentH <= 900; parentH += 37)
        for (let head = 100; head <= 260; head += 13) {
          const { tops, available } = orderStops(rawStopTops(parentH, head, coverTop))
          const ys = [...available].reverse().map((s) => tops[s])
          for (let i = 1; i < ys.length; i += 1) expect(ys[i] - ys[i - 1], `${parentH}/${head}/${coverTop}`).toBeGreaterThanOrEqual(STOP_GAP_PX)
        }
  })
})

describe('sheetViewport 화면 밖 본문 높이(C1-X 3, fe-part-lead c1x_item3)', () => {
  // 360×780, 가린 위쪽 72: 올림 100, 중간 273, 내림 620
  const tops = { peek: 620, mid: 273, full: 100 }
  it.each([
    ['올림에 멈춤', 'full', 'full', 0],
    ['중간에 멈춤', 'mid', 'mid', 173],
    ['중간 → 올림으로 가는 중(멈춘 중간을 유지)', 'full', 'mid', 173],
    ['올림 → 중간으로 가는 중(곧바로 중간)', 'mid', 'full', 173],
    ['내림에 멈춤', 'peek', 'peek', 520],
    ['내림 → 중간으로 가는 중', 'mid', 'peek', 520],
  ] as const)('%s: 목표 %s·멈춤 %s → %ipx', (_label, stop, settled, expected) => {
    expect(bodyHiddenHeight(stop, settled, tops)).toBe(expected)
  })

  it('음수가 나오지 않는다(재지 못해 윗선이 뒤바뀐 경우)', () => {
    expect(bodyHiddenHeight('mid', 'mid', { peek: 50, mid: 40, full: 100 })).toBe(0)
  })
})
