import { act, render } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSheetLayout, type SheetMode } from './useSheetLayout'

// jsdom은 레이아웃을 계산하지 않으므로 부모 높이·탐침·머리 높이를 대역 값으로 준다.
const size = { parent: 780, probe: 780, head: 160, cover: 72 }
let notify: () => void = () => {}
let frames: FrameRequestCallback[] = []

type Layout = ReturnType<typeof useSheetLayout>
// 그린 뒤(레이아웃 effect)에 마지막 결과와 커밋 수를 적어 둔다
const seen = { commits: 0 } as { latest: Layout; commits: number }
const latestOf = () => seen.latest

function Harness({ enabled, mode }: { enabled: boolean; mode: SheetMode }) {
  const { layoutRef, headBoxRef, probeRef, topBarRef, ...rest } = useSheetLayout({ enabled, mode })
  useLayoutEffect(() => {
    seen.latest = { layoutRef, headBoxRef, probeRef, topBarRef, ...rest }
    seen.commits += 1
  })
  return (
    <div ref={layoutRef} data-testid="layout">
      <div ref={topBarRef} data-testid="topbar" />
      <div>
        <div ref={headBoxRef} data-testid="head" />
      </div>
      <div ref={probeRef} data-testid="probe" />
    </div>
  )
}

beforeEach(() => {
  size.parent = 780
  size.probe = 780
  size.head = 160
  size.cover = 72
  frames = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        notify = cb
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === 'layout' ? size.parent : 0
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const id = (this as HTMLElement).dataset?.testid
    const height = id === 'probe' ? size.probe : id === 'head' ? size.head : id === 'topbar' ? size.cover : 0
    return new DOMRect(0, 0, 360, height)
  })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const flushFrame = () =>
  act(() => {
    const pending = frames
    frames = []
    for (const cb of pending) cb(0)
  })

describe('useSheetLayout 기하 측정', () => {
  it('첫 진입은 중간이고, 잰 값으로 단계 윗선을 정한다(360×780, 머리 160: 620 / 273 / 100)', () => {
    render(<Harness enabled mode="list" />)
    expect(latestOf().stop).toBe('mid')
    expect(latestOf().stopTops).toEqual({ peek: 620, mid: 273, full: 100 })
    expect(latestOf().viewport?.queryHeight).toBe(780)
  })

  it('머리 크기 알림 세 번이 한 프레임 안이면 머리 높이는 한 번만 바뀐다(rAF 묶기)', () => {
    render(<Harness enabled mode="list" />)
    const before = seen.commits
    size.head = 170
    act(() => notify())
    size.head = 180
    act(() => notify())
    size.head = 190
    act(() => notify())
    expect(frames).toHaveLength(1)
    flushFrame()
    expect(seen.commits - before).toBe(1)
    expect(latestOf().stopTops.peek).toBe(590)
  })

  it('부모 높이(주소창)가 바뀌어도 조회 높이는 탐침 값 그대로다', () => {
    render(<Harness enabled mode="list" />)
    size.parent = 700
    act(() => notify())
    flushFrame()
    expect(latestOf().geometry.parentH).toBe(700)
    expect(latestOf().viewport?.queryHeight).toBe(780)
  })

  it('가린 위쪽 띠는 떠 있는 줄 상자 아래끝이다. 안전 영역이 있으면(아이폰 119) 올림 윗선과 초점 영역 위끝이 따라 내려간다', () => {
    size.cover = 119
    render(<Harness enabled mode="list" />)
    expect(latestOf().geometry.coverTop).toBe(119)
    expect(latestOf().stopTops.full).toBe(147)
    expect(latestOf().viewport?.focusArea?.top).toBe(119)
  })

  it('꺼져 있으면(데스크톱) viewport·틀 높이 변수를 넘기지 않는다', () => {
    render(<Harness enabled={false} mode="list" />)
    expect(latestOf().viewport).toBeUndefined()
    expect(latestOf().layoutStyle).toBeUndefined()
  })
})

describe('useSheetLayout 단계와 지도 틀', () => {
  const frameH = () => (latestOf().layoutStyle as Record<string, string>)['--map-frame-h']

  it('목표 단계와 멈춘 단계가 다르면 초점 영역은 목표, 틀 높이는 멈춘 단계를 따른다', () => {
    render(<Harness enabled mode="list" />)
    act(() => latestOf().requestStop('peek'))
    expect(latestOf().viewport?.focusArea).toEqual({ top: 72, bottom: 620 })
    expect(frameH()).toBe('273px')
    act(() => latestOf().onSettle('peek'))
    expect(frameH()).toBe('620px')
  })

  it('끌기를 시작하면 틀을 부모 높이로 펼치고, 멈추면 멈춘 단계로 맞춘다', () => {
    render(<Harness enabled mode="list" />)
    act(() => latestOf().onDragStart())
    expect(latestOf().dragging).toBe(true)
    expect(frameH()).toBe('780px')
    act(() => {
      latestOf().requestStop('full')
      latestOf().onSettle('full')
    })
    expect(latestOf().dragging).toBe(false)
    expect(frameH()).toBe('100px')
  })

  it('올림에 멈춘 동안만 잠금 막을 넘기고, 끄는 동안은 걷는다', () => {
    render(<Harness enabled mode="list" />)
    expect(latestOf().viewport?.lock).toBeUndefined()
    act(() => {
      latestOf().requestStop('full')
      latestOf().onSettle('full')
    })
    expect(latestOf().viewport?.lock).toBeDefined()
    act(() => latestOf().onDragStart())
    expect(latestOf().viewport?.lock).toBeUndefined()
  })

  it('끄는 동안 윗선은 .layout의 --sheet-live-top에만 쓰고 null이면 지운다', () => {
    const { getByTestId } = render(<Harness enabled mode="list" />)
    act(() => latestOf().onDragMove(300))
    expect(getByTestId('layout').style.getPropertyValue('--sheet-live-top')).toBe('300px')
    act(() => latestOf().onDragMove(null))
    expect(getByTestId('layout').style.getPropertyValue('--sheet-live-top')).toBe('')
  })
})

describe('useSheetLayout 화면 종류별 허용 단계', () => {
  it('상세를 열면 올림(중간·올림만)으로, 닫으면 열기 전 단계로 돌아간다. 열 때·닫을 때 단계 알림은 없다', () => {
    const { rerender } = render(<Harness enabled mode="list" />)
    act(() => latestOf().requestStop('peek'))
    act(() => latestOf().onSettle('peek'))
    rerender(<Harness enabled mode="detail" />)
    expect(latestOf().allowed).toEqual(['mid', 'full'])
    expect(latestOf().stop).toBe('full')
    act(() => latestOf().onSettle('full'))
    expect(latestOf().announcement).toBe('목록을 접었어요.')
    act(() => latestOf().requestStop('mid'))
    act(() => latestOf().onSettle('mid'))
    expect(latestOf().announcement).toBe('상세를 반쯤 펼쳤어요.')
    rerender(<Harness enabled mode="list" />)
    expect(latestOf().stop).toBe('peek')
    act(() => latestOf().onSettle('peek'))
    expect(latestOf().announcement).toBe('상세를 반쯤 펼쳤어요.')
  })

  it('단계 알림은 멈춤 알림에서만, 직전에 멈춘 단계와 다를 때만 낸다', () => {
    render(<Harness enabled mode="list" />)
    expect(latestOf().announcement).toBe('')
    act(() => latestOf().requestStop('full'))
    expect(latestOf().announcement).toBe('')
    act(() => latestOf().onSettle('full'))
    expect(latestOf().announcement).toBe('목록을 모두 펼쳤어요.')
    // 끌었다가 같은 단계로 돌아와 멈추면 알리지 않는다
    act(() => latestOf().onDragStart())
    act(() => latestOf().onSettle('full'))
    expect(latestOf().announcement).toBe('목록을 모두 펼쳤어요.')
    act(() => latestOf().requestStop('mid'))
    act(() => latestOf().onSettle('mid'))
    expect(latestOf().announcement).toBe('목록을 반쯤 펼쳤어요.')
  })

  it.each([
    ['pick', 'peek'],
    ['pickSignedOut', 'mid'],
    ['form', 'full'],
  ] as const)('제보 %s는 %s 고정이고, 끝나면 시작 전 단계로 돌아간다', (mode, fixed) => {
    const { rerender } = render(<Harness enabled mode="list" />)
    act(() => latestOf().requestStop('full'))
    rerender(<Harness enabled mode={mode} />)
    expect(latestOf().allowed).toEqual([fixed])
    expect(latestOf().stop).toBe(fixed)
    act(() => latestOf().onSettle(fixed))
    rerender(<Harness enabled mode="list" />)
    expect(latestOf().stop).toBe('full')
    act(() => latestOf().onSettle('full'))
    // 제보로 들어가고 나갈 때는 단계 알림이 없다(명세 8.2-1)
    expect(latestOf().announcement).toBe('')
  })

  it('제보 결과로 상세가 열리면(S-11~S-13) 올림이고, 상세를 닫으면 제보 시작 전 단계로 돌아간다', () => {
    const { rerender } = render(<Harness enabled mode="list" />)
    act(() => latestOf().requestStop('peek'))
    rerender(<Harness enabled mode="form" />)
    rerender(<Harness enabled mode="detail" />)
    expect(latestOf().stop).toBe('full')
    expect(latestOf().allowed).toEqual(['mid', 'full'])
    rerender(<Harness enabled mode="list" />)
    expect(latestOf().stop).toBe('peek')
  })

  it('제보 위치 고르기 → 양식으로 넘어가도 끝나면 제보 시작 전 단계로 돌아간다', () => {
    const { rerender } = render(<Harness enabled mode="list" />)
    act(() => latestOf().requestStop('peek'))
    rerender(<Harness enabled mode="pick" />)
    rerender(<Harness enabled mode="form" />)
    expect(latestOf().stop).toBe('full')
    rerender(<Harness enabled mode="list" />)
    expect(latestOf().stop).toBe('peek')
  })

  it('짧은 화면에서 내림이 빠지면 목록 허용 단계는 중간·올림이고 내림이던 단계는 중간으로 옮긴다', () => {
    render(<Harness enabled mode="list" />)
    act(() => latestOf().requestStop('peek'))
    size.parent = 360
    act(() => notify())
    flushFrame()
    expect(latestOf().allowed).toEqual(['mid', 'full'])
    expect(latestOf().stop).toBe('mid')
  })

  it('손잡이 이름은 목록·상세에 따라 "{목록|상세} 높이 조절, 지금 …"이다', () => {
    const { rerender } = render(<Harness enabled mode="list" />)
    expect(latestOf().handleLabel).toBe('목록 높이 조절, 지금 반쯤 펼침')
    rerender(<Harness enabled mode="detail" />)
    act(() => latestOf().requestStop('full'))
    expect(latestOf().handleLabel).toBe('상세 높이 조절, 지금 모두 펼침')
  })
})
