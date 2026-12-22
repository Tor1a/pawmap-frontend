import { act, render } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSheetLayout, type SheetMode } from './useSheetLayout'

// jsdom은 레이아웃을 계산하지 않으므로 부모 높이·탐침·머리 높이를 대역 값으로 준다.
const size = { parent: 780, probe: 780, head: 160, cover: 72, sheetTop: 0, pickBottom: 0 }
let observed: Element[] = []
let notify: () => void = () => {}
let frames: FrameRequestCallback[] = []
// 정리 확인용: 해제한 관찰자 수와 취소한 프레임 번호
let disconnects = 0
let cancelled: number[] = []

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
  size.sheetTop = 0
  size.pickBottom = 0
  observed = []
  frames = []
  disconnects = 0
  cancelled = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        notify = cb
      }
      observe(el: Element) {
        observed.push(el)
      }
      disconnect() {
        disconnects += 1
      }
    },
  )
  // 프레임 번호는 1부터(push가 돌려주는 길이)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    cancelled.push(id)
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.dataset.testid === 'layout' ? size.parent : 0
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const id = (this as HTMLElement).dataset?.testid
    // S-03 측정용: 시트 위끝(sheet)과 아래 막대(pickbar)는 위·아래끝을 따로 정한다
    if (id === 'sheet') return new DOMRect(0, size.sheetTop, 360, 0)
    if (id === 'pickbar') return new DOMRect(0, size.pickBottom - 100, 360, 100)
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

// ── C1-6 (E-10) 전환 3건 ──
describe('useSheetLayout 켜짐·꺼짐 전환(C1-0 v3 4.1, E-10)', () => {
  const frameH = () => (latestOf().layoutStyle as Record<string, string>)['--map-frame-h']

  it('켜짐 → 꺼짐 → 켜짐(끄는 중 포함): 끄는 중이 풀리고 멈춘 단계 = 목표 단계, 틀 높이 = 그 윗선, 알림·--sheet-live-top 없음', () => {
    const { rerender, getByTestId } = render(<Harness enabled mode="list" />)
    act(() => latestOf().requestStop('full'))
    act(() => latestOf().onDragStart())
    act(() => latestOf().onDragMove(300))
    expect(latestOf().dragging).toBe(true)
    expect(latestOf().settled).toBe('mid')
    expect(getByTestId('layout').style.getPropertyValue('--sheet-live-top')).toBe('300px')

    rerender(<Harness enabled={false} mode="list" />)
    expect(latestOf().dragging).toBe(false)
    expect(latestOf().layoutStyle).toBeUndefined()
    expect(latestOf().viewport).toBeUndefined()
    expect(getByTestId('layout').style.getPropertyValue('--sheet-live-top')).toBe('')

    rerender(<Harness enabled mode="list" />)
    expect(latestOf().dragging).toBe(false)
    expect(latestOf().stop).toBe('full')
    expect(latestOf().settled).toBe('full')
    expect(frameH()).toBe(`${latestOf().stopTops.full}px`)
    expect(latestOf().announcement).toBe('')
    expect(getByTestId('layout').style.getPropertyValue('--sheet-live-top')).toBe('')
  })

  it('첫 마운트에도 멈춘 단계 = 목표 단계다(켜짐·꺼짐 모두). 켜진 첫 틀 높이는 중간 윗선이다', () => {
    const { unmount } = render(<Harness enabled mode="list" />)
    expect(latestOf().settled).toBe(latestOf().stop)
    expect((latestOf().layoutStyle as Record<string, string>)['--map-frame-h']).toBe('273px')
    expect(latestOf().announcement).toBe('')
    unmount()
    render(<Harness enabled={false} mode="list" />)
    expect(latestOf().settled).toBe(latestOf().stop)
    expect(latestOf().announcement).toBe('')
  })

  it('꺼져 있는 동안(데스크톱) 화면 종류가 바뀌어도 멈춘 단계가 목표 단계를 따라가고, 다시 켜도 알리지 않는다', () => {
    const { rerender } = render(<Harness enabled={false} mode="list" />)
    rerender(<Harness enabled={false} mode="detail" />)
    expect(latestOf().stop).toBe('full')
    expect(latestOf().settled).toBe('full')
    rerender(<Harness enabled={false} mode="list" />)
    expect(latestOf().stop).toBe('mid')
    expect(latestOf().settled).toBe('mid')
    rerender(<Harness enabled mode="detail" />)
    expect(latestOf().settled).toBe(latestOf().stop)
    expect(frameH()).toBe(`${latestOf().stopTops[latestOf().stop]}px`)
    expect(latestOf().announcement).toBe('')
    expect(latestOf().dragging).toBe(false)
  })
})

// ── C1-6 (E-10) S-03 측정 2건 ──
function PickHarness({ mode, bar = true }: { mode: SheetMode; bar?: boolean }) {
  const { layoutRef, headBoxRef, probeRef, topBarRef, ...rest } = useSheetLayout({ enabled: true, mode })
  useLayoutEffect(() => {
    seen.latest = { layoutRef, headBoxRef, probeRef, topBarRef, ...rest }
    seen.commits += 1
  })
  return (
    <div ref={layoutRef} data-testid="layout">
      <div ref={topBarRef} data-testid="topbar" />
      <div data-testid="sheet">
        <div ref={headBoxRef} data-testid="head" />
        {bar && <section className="submission-step--pick" data-testid="pickbar" />}
      </div>
      <div ref={probeRef} data-testid="probe" />
    </div>
  )
}

describe('useSheetLayout S-03 머리 높이(제보 위치 고르기, C1-0 v3 F-2, E-10)', () => {
  it('머리 높이 = 아래 막대 아래끝 − 시트 위끝. 시트가 같이 움직여도(translateY) 값은 그대로이고 막대를 지켜본다', () => {
    size.sheetTop = 400
    size.pickBottom = 640
    render(<PickHarness mode="pick" />)
    expect(latestOf().geometry.headH).toBe(240)
    expect(latestOf().stopTops.peek).toBe(780 - 240)
    expect(observed.some((el) => el.classList.contains('submission-step--pick'))).toBe(true)

    // 시트가 전환 중 위로 100 올라가고 막대도 같이 올라가도 식 값은 같다
    size.sheetTop = 300
    size.pickBottom = 540
    act(() => notify())
    flushFrame()
    expect(latestOf().geometry.headH).toBe(240)
    expect(latestOf().stopTops.peek).toBe(540)
  })

  it('확인 상자가 생겨 막대가 커지면 그만큼 내림이 올라가고, 복원 띠가 닫혀 막대가 줄면 되돌아간다. 목록 화면은 막대가 아닌 머리를 잰다', () => {
    size.sheetTop = 540
    size.pickBottom = 780
    const { rerender } = render(<PickHarness mode="pick" />)
    expect(latestOf().stopTops.peek).toBe(540)

    size.pickBottom = 780 + 64 // C-01 확인 상자
    act(() => notify())
    flushFrame()
    expect(latestOf().geometry.headH).toBe(304)
    expect(latestOf().stopTops.peek).toBe(476)

    size.pickBottom = 780 - 40 // S-16 복원 띠가 닫힘
    act(() => notify())
    flushFrame()
    expect(latestOf().geometry.headH).toBe(200)
    expect(latestOf().stopTops.peek).toBe(580)

    rerender(<PickHarness mode="list" />)
    expect(latestOf().geometry.headH).toBe(size.head)
    expect(latestOf().stopTops.peek).toBe(780 - size.head)
  })
})

// ── C1-6 기존 경계값 보강: 아이폰 가린 위쪽·회전·머리 높이 연속 변화 ──
describe('useSheetLayout 경계값(아이폰 가린 위쪽, 회전, 머리 높이 연속 변화)', () => {
  const frameH = () => (latestOf().layoutStyle as Record<string, string>)['--map-frame-h']

  it('아이폰(393×852, 가린 위쪽 119): 윗선 692 / 298 / 147, 초점 영역은 119부터, 올림에 멈추면 틀 147·잠금', () => {
    size.parent = 852
    size.probe = 852
    size.cover = 119
    render(<Harness enabled mode="list" />)
    expect(latestOf().stopTops).toEqual({ peek: 692, mid: 298, full: 147 })
    expect(latestOf().viewport?.focusArea).toEqual({ top: 119, bottom: 298 })
    act(() => {
      latestOf().requestStop('full')
      latestOf().onSettle('full')
    })
    expect(frameH()).toBe('147px')
    expect(latestOf().viewport?.lock).toBeDefined()
    expect(latestOf().viewport?.focusArea).toEqual({ top: 119, bottom: 298 })
  })

  it('가린 위쪽이 늦게 재져 72 → 119로 바뀌면 올림 윗선과 초점 영역 위끝이 따라 내려가고 다른 단계는 그대로다', () => {
    render(<Harness enabled mode="list" />)
    expect(latestOf().stopTops).toEqual({ peek: 620, mid: 273, full: 100 })
    size.cover = 119
    act(() => notify())
    flushFrame()
    expect(latestOf().stopTops).toEqual({ peek: 620, mid: 273, full: 147 })
    expect(latestOf().viewport?.focusArea?.top).toBe(119)
  })

  it('가린 위쪽이 커서 올림이 중간을 밀면(400px 화면, 119) 중간이 올림 + 52로 내려가고 내림이 빠진다', () => {
    size.parent = 400
    size.probe = 400
    size.cover = 119
    render(<Harness enabled mode="list" />)
    expect(latestOf().stopTops.full).toBe(147)
    expect(latestOf().stopTops.mid).toBe(199)
    expect(latestOf().allowed).toEqual(['mid', 'full'])
  })

  it('화면 회전 360×640 → 640×360: 조회 높이는 탐침을 따르고, 내림이 빠지며 내림이던 단계는 중간으로 옮긴다', () => {
    size.parent = 640
    size.probe = 640
    size.head = 204
    render(<Harness enabled mode="list" />)
    expect(latestOf().stopTops).toEqual({ peek: 436, mid: 224, full: 100 })
    act(() => latestOf().requestStop('peek'))
    act(() => latestOf().onSettle('peek'))

    size.parent = 360
    size.probe = 360
    act(() => notify())
    flushFrame()
    expect(latestOf().viewport?.queryHeight).toBe(360)
    expect(latestOf().allowed).toEqual(['mid', 'full'])
    expect(latestOf().stop).toBe('mid')
    expect(latestOf().stopTops.mid).toBe(152)
  })

  it('가로에서 세로로 되돌아오면 내림이 다시 허용되지만 단계는 저절로 내려가지 않는다. 올림이던 단계는 회전 뒤에도 올림이다', () => {
    size.parent = 360
    size.probe = 360
    size.head = 160
    render(<Harness enabled mode="list" />)
    expect(latestOf().allowed).toEqual(['mid', 'full'])
    act(() => latestOf().requestStop('full'))
    act(() => latestOf().onSettle('full'))

    size.parent = 640
    size.probe = 640
    act(() => notify())
    flushFrame()
    expect(latestOf().allowed).toEqual(['peek', 'mid', 'full'])
    expect(latestOf().stop).toBe('full')
    expect(latestOf().settled).toBe('full')
    expect(frameH()).toBe('100px')
  })

  it('머리 높이가 연속으로 바뀌면(400px 화면, 190~200) 내림은 머리 196까지 허용되고 197부터 빠진다. 내림이던 단계는 중간으로 옮기고 머리가 줄어도 저절로 돌아가지 않는다', () => {
    size.parent = 400
    size.probe = 400
    size.head = 190
    render(<Harness enabled mode="list" />)
    act(() => latestOf().requestStop('peek'))
    act(() => latestOf().onSettle('peek'))

    for (let head = 190; head <= 196; head += 1) {
      size.head = head
      act(() => notify())
      flushFrame()
      expect(latestOf().allowed, `머리 ${head}`).toEqual(['peek', 'mid', 'full'])
      expect(latestOf().stopTops.peek, `머리 ${head}`).toBe(400 - head)
      expect(latestOf().stop, `머리 ${head}`).toBe('peek')
    }
    for (let head = 197; head <= 200; head += 1) {
      size.head = head
      act(() => notify())
      flushFrame()
      expect(latestOf().allowed, `머리 ${head}`).toEqual(['mid', 'full'])
      expect(latestOf().stop, `머리 ${head}`).toBe('mid')
    }
    for (let head = 200; head >= 190; head -= 1) {
      size.head = head
      act(() => notify())
      flushFrame()
      expect(latestOf().allowed, `머리 ${head}`).toEqual(head <= 196 ? ['peek', 'mid', 'full'] : ['mid', 'full'])
      expect(latestOf().stop, `머리 ${head}`).toBe('mid')
    }
  })

  it('머리 높이가 한 프레임에 여러 번 연속으로 바뀌어도 마지막 값 하나로 한 번만 반영한다(윗선은 부모 − 머리)', () => {
    render(<Harness enabled mode="list" />)
    const before = seen.commits
    for (const head of [165, 172, 181, 190, 203]) {
      size.head = head
      act(() => notify())
    }
    expect(frames).toHaveLength(1)
    flushFrame()
    expect(seen.commits - before).toBe(1)
    expect(latestOf().stopTops.peek).toBe(780 - 203)
  })
})

describe('측정 정리(C1-X 11)', () => {
  it('프레임을 예약한 채 끄면 관찰자를 해제하고 그 프레임을 취소한다. 언마운트도 같다', async () => {
    const { rerender, unmount } = render(<Harness enabled mode="list" />)
    expect(disconnects).toBe(0)

    act(() => notify())
    expect(frames).toHaveLength(1)
    rerender(<Harness enabled={false} mode="list" />)
    expect(disconnects).toBe(1)
    expect(cancelled).toEqual([1])

    rerender(<Harness enabled mode="list" />)
    act(() => notify())
    expect(frames).toHaveLength(2)
    unmount()
    expect(disconnects).toBe(2)
    expect(cancelled).toEqual([1, 2])
  })
})

describe('화면 밖 본문 높이 변수(C1-X 3)', () => {
  const hidden = () => (latestOf().layoutStyle as Record<string, string>)['--sheet-body-hidden']

  it('켜져 있으면 --sheet-body-hidden = max(목표, 멈춤) 윗선 − 올림 윗선을 넘기고, 꺼지면 layoutStyle이 없다', () => {
    const { rerender } = render(<Harness enabled mode="list" />)
    // 360×780, 머리 160: 올림 100, 중간 273, 내림 620
    expect(hidden()).toBe('173px')
    act(() => latestOf().requestStop('full'))
    expect(hidden()).toBe('173px')
    act(() => latestOf().onSettle('full'))
    expect(hidden()).toBe('0px')
    act(() => latestOf().requestStop('peek'))
    expect(hidden()).toBe('520px')

    rerender(<Harness enabled={false} mode="list" />)
    expect(latestOf().layoutStyle).toBeUndefined()
  })
})
