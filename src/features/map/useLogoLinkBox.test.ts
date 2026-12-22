import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAP_LOGO_LINK_BOX } from './mapFocus'
import { useLogoLinkBox } from './useLogoLinkBox'

// 틀(360×100, 화면 0,0)과 그 안의 SDK 로고 링크(a > img)를 흉내 낸다. 로고 사각형은 logoRect로 바꾼다.
let logoRect = new DOMRect(108, 81, 32, 10)
let frameRect = new DOMRect(0, 0, 360, 100)
let frames: { id: number; cb: FrameRequestCallback }[] = []
let nextId = 1
let cancelled: number[] = []
let observers: { cb: () => void; observed: Element[]; disconnected: boolean }[] = []

function makeFrame(withLogo = true) {
  const frame = document.createElement('div')
  if (withLogo) {
    const link = document.createElement('a')
    const img = document.createElement('img')
    img.alt = 'Kakao 맵으로 이동(새창열림)'
    link.appendChild(img)
    frame.appendChild(link)
  }
  document.body.appendChild(frame)
  return { current: frame }
}

const flushFrames = () =>
  act(() => {
    const pending = frames
    frames = []
    for (const f of pending) f.cb(0)
  })

beforeEach(() => {
  logoRect = new DOMRect(108, 81, 32, 10)
  frameRect = new DOMRect(0, 0, 360, 100)
  frames = []
  nextId = 1
  cancelled = []
  observers = []
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextId++
    frames.push({ id, cb })
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    cancelled.push(id)
    frames = frames.filter((f) => f.id !== id)
  })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      entry: (typeof observers)[number]
      constructor(cb: () => void) {
        this.entry = { cb, observed: [], disconnected: false }
        observers.push(this.entry)
      }
      observe(el: Element) {
        this.entry.observed.push(el)
      }
      disconnect() {
        this.entry.disconnected = true
      }
    },
  )
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.tagName === 'A' || this.tagName === 'IMG') return logoRect
    return frameRect
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('useLogoLinkBox(QA BUG-1, D-1b)', () => {
  it('① 잠금이 꺼져 있으면 재지 않고(rAF·관찰자 없음) 대체값이다', () => {
    const { result } = renderHook(() => useLogoLinkBox(makeFrame(), false))
    expect(result.current).toBe(MAP_LOGO_LINK_BOX)
    expect(frames).toHaveLength(0)
    expect(observers).toHaveLength(0)
  })

  it('② 잠금이 켜지면 rAF 한 번 뒤 실측값이다(320 폭에서 왼쪽 끝 로고)', () => {
    frameRect = new DOMRect(0, 0, 320, 100)
    logoRect = new DOMRect(10, 81, 32, 10)
    const { result } = renderHook(() => useLogoLinkBox(makeFrame(), true))
    expect(result.current).toEqual(MAP_LOGO_LINK_BOX)
    expect(frames).toHaveLength(1)
    flushFrames()
    expect(result.current).toEqual({ left: 0, right: 54, bottom: 4, top: 24 })
  })

  it('③ 로고 요소가 없으면 대체값이다', () => {
    const { result } = renderHook(() => useLogoLinkBox(makeFrame(false), true))
    flushFrames()
    expect(result.current).toEqual(MAP_LOGO_LINK_BOX)
  })

  it('④ 잠금 중 틀 크기가 바뀌면(회전) 관찰자 알림 뒤 rAF 한 번 뒤 다시 잰다. 같은 값이면 상태를 바꾸지 않는다', () => {
    const ref = makeFrame()
    const { result } = renderHook(() => useLogoLinkBox(ref, true))
    flushFrames()
    expect(result.current).toEqual(MAP_LOGO_LINK_BOX)
    expect(observers[0].observed).toEqual([ref.current])

    frameRect = new DOMRect(0, 0, 320, 100)
    logoRect = new DOMRect(10, 81, 32, 10)
    act(() => observers[0].cb())
    act(() => observers[0].cb())
    expect(frames).toHaveLength(1)
    flushFrames()
    expect(result.current).toEqual({ left: 0, right: 54, bottom: 4, top: 24 })

    // 같은 값이면 이전 객체를 그대로 둔다(렌더 반복 방지, D-1b ⑦)
    const measured = result.current
    act(() => observers[0].cb())
    flushFrames()
    expect(result.current).toBe(measured)
  })

  it('T1 로고 사각형 크기가 0이면 대체값이다', () => {
    logoRect = new DOMRect(108, 81, 0, 0)
    const { result } = renderHook(() => useLogoLinkBox(makeFrame(), true))
    flushFrames()
    expect(result.current).toEqual(MAP_LOGO_LINK_BOX)
  })

  it.each([
    ['상자 폭 100 초과', new DOMRect(100, 81, 90, 10)],
    ['top 28 초과', new DOMRect(108, 70, 32, 21)],
    ['틀 밖', new DOMRect(-50, 81, 32, 10)],
  ])('T2 값이 이상하면(%s) 대체값이다', (_label, rect) => {
    logoRect = rect
    const { result } = renderHook(() => useLogoLinkBox(makeFrame(), true))
    flushFrames()
    expect(result.current).toEqual(MAP_LOGO_LINK_BOX)
  })

  it.each([
    ['잠금 해제', true],
    ['언마운트', false],
  ])('T3 재기 전에 %s하면 그 rAF를 취소하고 관찰자를 끊으며, 상태 변경·오류가 없다', (_label, unlock) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    frameRect = new DOMRect(0, 0, 320, 100)
    logoRect = new DOMRect(10, 81, 32, 10)
    const ref = makeFrame()
    const { result, rerender, unmount } = renderHook(({ locked }) => useLogoLinkBox(ref, locked), { initialProps: { locked: true } })
    expect(frames.map((f) => f.id)).toEqual([1])
    if (unlock) rerender({ locked: false })
    else unmount()
    expect(cancelled).toEqual([1])
    expect(observers[0].disconnected).toBe(true)
    flushFrames()
    if (unlock) expect(result.current).toBe(MAP_LOGO_LINK_BOX)
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('T4 잠금 켬 → 끔 → 다시 켬: 꺼진 동안 대체값, 다시 켜면 새로 잰다', () => {
    frameRect = new DOMRect(0, 0, 320, 100)
    logoRect = new DOMRect(10, 81, 32, 10)
    const ref = makeFrame()
    const { result, rerender } = renderHook(({ locked }) => useLogoLinkBox(ref, locked), { initialProps: { locked: true } })
    flushFrames()
    expect(result.current).toEqual({ left: 0, right: 54, bottom: 4, top: 24 })

    rerender({ locked: false })
    expect(result.current).toBe(MAP_LOGO_LINK_BOX)

    // 꺼진 동안 로고가 옮겨졌다. 다시 켜면 이전 값(0~54)을 쓰지 않고 대체값에서 시작해 새로 잰다
    logoRect = new DOMRect(20, 81, 32, 10)
    rerender({ locked: true })
    expect(result.current).toEqual(MAP_LOGO_LINK_BOX)
    expect(frames).toHaveLength(1)
    flushFrames()
    expect(result.current).toEqual({ left: 8, right: 64, bottom: 4, top: 24 })
  })
})
