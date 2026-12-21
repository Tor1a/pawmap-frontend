import { describe, expect, it } from 'vitest'
import {
  MAP_LOGO_LINK_BOX,
  SELECTED_PIN_HEAD_PX,
  centerPointToFocus,
  focusCenterPoint,
  isInFocus,
  lockRects,
  queryPoints,
  topAnchoredCenterPoint,
  type LockRect,
} from './mapFocus'

// 360×780 모바일 기준 값(명세 6절): 중간 단계 초점 영역 72~273, 올림 틀 100px.
const W = 360
const MID = { top: 72, bottom: 273 }

describe('queryPoints', () => {
  it('가상 틀 가운데는 (폭/2, 높이/2), 북동은 (폭, 0)이다', () => {
    expect(queryPoints(W, 780)).toEqual({ center: { x: 180, y: 390 }, northEast: { x: 360, y: 0 } })
  })

  it('가상 틀 높이가 같으면 실제 틀 높이와 상관없이 같은 점이다(틀 높이를 받지 않는다)', () => {
    expect(queryPoints(W, 780)).toEqual(queryPoints(W, 780))
    expect(queryPoints(W, 700).center.y).toBe(350)
  })
})

describe('focusCenterPoint', () => {
  it('초점 영역 가운데다', () => {
    expect(focusCenterPoint(W, MID)).toEqual({ x: 180, y: 172.5 })
    expect(focusCenterPoint(W, { top: 72, bottom: 600 })).toEqual({ x: 180, y: 336 })
  })
})

describe('isInFocus', () => {
  it.each([
    ['영역 안', { x: 180, y: 200 }, true],
    ['머리까지 들어오는 가장 위(top + 52)', { x: 180, y: 72 + SELECTED_PIN_HEAD_PX }, true],
    ['핀 끝은 안이지만 머리가 위로 넘침(top + 51)', { x: 180, y: 72 + SELECTED_PIN_HEAD_PX - 1 }, false],
    ['영역 위(검색 줄 뒤)', { x: 180, y: 40 }, false],
    ['아래끝 그대로', { x: 180, y: 273 }, true],
    ['영역 아래', { x: 180, y: 274 }, false],
    ['왼쪽 끝', { x: 0, y: 200 }, true],
    ['왼쪽 밖', { x: -1, y: 200 }, false],
    ['오른쪽 끝', { x: 360, y: 200 }, true],
    ['오른쪽 밖', { x: 361, y: 200 }, false],
  ])('%s', (_, p, inside) => {
    expect(isInFocus(p, W, MID, SELECTED_PIN_HEAD_PX)).toBe(inside)
  })

  it('영역이 틀 밖(아래)까지 가도 영역 기준으로 판단한다(올림: 틀 100, 영역 72~273)', () => {
    expect(isInFocus({ x: 180, y: 250 }, W, MID, SELECTED_PIN_HEAD_PX)).toBe(true)
  })
})

describe('centerPointToFocus', () => {
  it('점을 영역 가운데로 보낼 새 중심 화면점을 낸다', () => {
    // 틀 636, 영역 72~273: y 90인 점을 172.5로 보내려면 중심(318)을 82.5 위로 옮긴다.
    expect(centerPointToFocus({ x: 100, y: 90 }, W, 636, MID)).toEqual({ x: 100, y: 318 - 82.5 })
  })

  it('틀이 영역보다 작아도(올림: 틀 100, 영역 72~273) 같은 규칙이다', () => {
    expect(centerPointToFocus({ x: 180, y: 90 }, W, 100, MID)).toEqual({ x: 180, y: 50 - 82.5 })
  })

  it('이미 영역 가운데인 점이면 지금 중심 그대로다(이동량 0)', () => {
    expect(centerPointToFocus({ x: 180, y: 172.5 }, W, 636, MID)).toEqual({ x: 180, y: 318 })
  })

  it('영역이 틀 전체면 점 자체가 새 중심이다(지금 panTo와 같음)', () => {
    expect(centerPointToFocus({ x: 30, y: 400 }, W, 780, { top: 0, bottom: 780 })).toEqual({ x: 30, y: 400 })
  })
})

describe('topAnchoredCenterPoint', () => {
  it('새 높이의 절반, 이전 폭의 가운데다', () => {
    expect(topAnchoredCenterPoint(W, 273)).toEqual({ x: 180, y: 136.5 })
  })

  it('높이가 같으면 지금 중심과 같다', () => {
    expect(topAnchoredCenterPoint(W, 780)).toEqual({ x: 180, y: 390 })
  })

  it('폭이 바뀌면(화면 회전) 가로 기준은 이전 틀의 가운데다', () => {
    expect(topAnchoredCenterPoint(W, 300)).toEqual({ x: 180, y: 150 })
    expect(topAnchoredCenterPoint(780, 300).x).toBe(390)
  })
})

describe('lockRects', () => {
  // 틀 W×H에서 막 한 장이 덮는 사각형(x0, y0, x1, y1)
  const toBox = (r: LockRect, w: number, h: number) => {
    const x0 = r.left
    const x1 = r.right !== undefined ? w - r.right : x0 + r.width!
    const y1 = h - r.bottom
    const y0 = r.top !== undefined ? r.top : y1 - r.height!
    return { x0, y0, x1, y1 }
  }
  const covered = (x: number, y: number, w: number, h: number) =>
    lockRects(MAP_LOGO_LINK_BOX)
      .map((r) => toBox(r, w, h))
      .some((b) => x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1)

  it.each([
    [360, 100],
    [720, 28],
  ])('틀 %i×%i: 로고 링크 상자만 비우고 나머지는 모두 덮는다', (w, h) => {
    const box = MAP_LOGO_LINK_BOX
    // 상자 안(로고 링크 x 108~140, 아래끝에서 9~19px)은 비어 있다.
    expect(covered(108, h - 19, w, h)).toBe(false)
    expect(covered(140, h - 9, w, h)).toBe(false)
    expect(covered(box.left, h - box.top, w, h)).toBe(false)
    expect(covered(box.right - 1, h - 1, w, h)).toBe(false)
    // 상자 바로 바깥은 덮인다.
    expect(covered(box.left - 1, h - 10, w, h)).toBe(true)
    expect(covered(box.right, h - 10, w, h)).toBe(true)
    expect(covered(120, h - box.top - 1, w, h)).toBe(true)
    // 모서리와 가운데도 덮인다.
    for (const [x, y] of [
      [0, 0],
      [w - 1, 0],
      [0, h - 1],
      [w - 1, h - 1],
      [w / 2, 0],
    ]) {
      expect(covered(x, y, w, h)).toBe(true)
    }
  })

  it('세 장이 겹치지 않는다', () => {
    const [a, b, c] = lockRects(MAP_LOGO_LINK_BOX).map((r) => toBox(r, 360, 100))
    expect(a.y1).toBe(b.y0)
    expect(b.x1).toBe(c.x0 - (MAP_LOGO_LINK_BOX.right - MAP_LOGO_LINK_BOX.left))
    expect(b.y0).toBe(c.y0)
  })
})

// ---------------------------------------------------------------------------
// C0-2 보강: 경계값
// ---------------------------------------------------------------------------

describe('isInFocus 경계(보강)', () => {
  it('핀 머리 높이 0이면 위쪽 끝(top)이 안이고 1px 위는 밖이다', () => {
    expect(isInFocus({ x: 180, y: 72 }, W, MID, 0)).toBe(true)
    expect(isInFocus({ x: 180, y: 71.9 }, W, MID, 0)).toBe(false)
  })

  it('소수 경계: top + 52 바로 위(51.99)는 밖이고 정확히 52는 안이다', () => {
    expect(isInFocus({ x: 180, y: 72 + SELECTED_PIN_HEAD_PX - 0.01 }, W, MID, SELECTED_PIN_HEAD_PX)).toBe(false)
    expect(isInFocus({ x: 180, y: 72 + SELECTED_PIN_HEAD_PX }, W, MID, SELECTED_PIN_HEAD_PX)).toBe(true)
  })

  it('아래 끝은 bottom 그대로 안이고 0.01 아래는 밖이다', () => {
    expect(isInFocus({ x: 180, y: 273 }, W, MID, SELECTED_PIN_HEAD_PX)).toBe(true)
    expect(isInFocus({ x: 180, y: 273.01 }, W, MID, SELECTED_PIN_HEAD_PX)).toBe(false)
  })

  it('영역 높이가 머리 높이(52)보다 작으면 어떤 점도 안이 아니다', () => {
    const thin = { top: 100, bottom: 140 }
    for (let y = 90; y <= 150; y += 1) expect(isInFocus({ x: 180, y }, W, thin, SELECTED_PIN_HEAD_PX)).toBe(false)
  })

  it('영역 높이가 정확히 머리 높이(52)이면 아래 끝 한 점만 안이다', () => {
    const exact = { top: 100, bottom: 152 }
    expect(isInFocus({ x: 180, y: 152 }, W, exact, SELECTED_PIN_HEAD_PX)).toBe(true)
    expect(isInFocus({ x: 180, y: 151.9 }, W, exact, SELECTED_PIN_HEAD_PX)).toBe(false)
  })

  it('가로 판단은 틀 폭이 바뀌면 그 폭을 따른다', () => {
    expect(isInFocus({ x: 700, y: 200 }, 720, MID, SELECTED_PIN_HEAD_PX)).toBe(true)
    expect(isInFocus({ x: 700, y: 200 }, W, MID, SELECTED_PIN_HEAD_PX)).toBe(false)
  })
})

describe('focusCenterPoint·centerPointToFocus·topAnchoredCenterPoint 경계(보강)', () => {
  it('영역이 아래로 틀 밖까지 가도 가운데는 영역 기준이다(72~273 / 틀 100)', () => {
    expect(focusCenterPoint(W, { top: 0, bottom: 0 })).toEqual({ x: 180, y: 0 })
    expect(focusCenterPoint(W, { top: 72, bottom: 273 }).y).toBeGreaterThan(100)
  })

  it('centerPointToFocus는 가로도 틀 가운데로 보낸다(p.x와 상관없이 p가 영역 가운데로 간다)', () => {
    const c = centerPointToFocus({ x: 30, y: 172.5 }, W, 636, MID)
    expect(c).toEqual({ x: 30, y: 318 })
  })

  it('틀 높이와 영역 가운데가 같으면 y 이동량이 0이다(틀 345, 영역 72~273 → 가운데 172.5)', () => {
    expect(centerPointToFocus({ x: 180, y: 172.5 }, W, 345, MID)).toEqual({ x: 180, y: 172.5 })
  })

  it('topAnchoredCenterPoint는 새 높이가 0이어도 위쪽 끝(y 0)이다', () => {
    expect(topAnchoredCenterPoint(W, 0)).toEqual({ x: 180, y: 0 })
  })

  it('틀 높이를 780→273→636→100→780으로 돌려도 위쪽 끝 기준점은 늘 (폭/2, 높이/2)다', () => {
    for (const h of [780, 273, 636, 100, 780]) expect(topAnchoredCenterPoint(W, h)).toEqual({ x: 180, y: h / 2 })
  })
})

describe('lockRects 경계(보강)', () => {
  const rects = lockRects(MAP_LOGO_LINK_BOX)

  it('세 장의 위치·크기가 로고 상자 값에서 정해진 그대로다', () => {
    expect(rects).toEqual([
      { left: 0, right: 0, top: 0, bottom: 24 },
      { left: 0, bottom: 0, width: 96, height: 24 },
      { left: 152, right: 0, bottom: 0, height: 24 },
    ])
  })

  it('다른 상자를 주면 그 값을 따른다(상수에 묶이지 않음)', () => {
    const r = lockRects({ left: 10, right: 20, bottom: 2, top: 8 })
    expect(r[0].bottom).toBe(8)
    expect(r[1]).toMatchObject({ left: 0, width: 10, height: 8 })
    expect(r[2]).toMatchObject({ left: 20, height: 8 })
  })

  // 틀 w×h에서 점(x, y)이 어느 막에 덮이는지
  const hit = (x: number, y: number, w: number, h: number) =>
    rects.filter((r) => {
      const x1 = r.right !== undefined ? w - r.right : r.left + r.width!
      const y1 = h - r.bottom
      const y0 = r.top !== undefined ? r.top : y1 - r.height!
      return x >= r.left && x < x1 && y >= y0 && y < y1
    }).length

  it.each([
    [360, 780],
    [360, 273],
    [360, 100],
    [720, 28],
    [1280, 800],
  ])('틀 %i×%i: 한 칸씩 훑어 로고 상자(아래끝에서 0~24px, x 96~152)만 비고 나머지는 정확히 한 장이 덮는다', (w, h) => {
    const { left, right, top } = MAP_LOGO_LINK_BOX
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const fromBottom = h - 1 - y
        const open = x >= left && x < right && fromBottom < top
        if (hit(x, y, w, h) !== (open ? 0 : 1)) throw new Error(`틀 ${w}x${h}의 (${x}, ${y}): 덮은 막 ${hit(x, y, w, h)}장, 기대 ${open ? 0 : 1}장`)
      }
    }
  })

  it('틀 높이가 28px(올림 띠)이면 위쪽 막 높이는 4px이다(28 - 24)', () => {
    const [top] = rects
    expect(28 - top.bottom - top.top!).toBe(4)
  })
})
