import { describe, expect, it, vi } from 'vitest'
import { focusArea, frameHeight, isLocked, mobileViewport, orderStops, rawStopTops, STOP_GAP_PX } from './sheetViewport'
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
