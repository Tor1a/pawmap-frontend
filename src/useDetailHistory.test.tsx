import { act, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hasDetailMark, useDetailHistory } from './useDetailHistory'

// 훅 단위(뒤로 PR 설계안 5.1). H1~H12와 F5 가드.
// popstate는 진짜 history.back()/forward() 뒤에 온다. jsdom은 이동을 작업 안의 작업으로 미루므로 두 번 기다린다.
// 가짜 타이머는 쓰지 않는다.

const nextTurn = () => new Promise<void>((resolve) => setImmediate(() => resolve()))
const settle = () =>
  act(async () => {
    await nextTurn()
    await nextTurn()
  })

const setup = (open = false) => {
  const onBack = vi.fn()
  const view = renderHook(({ open }) => useDetailHistory(open, onBack), { initialProps: { open } })
  return { onBack, ...view }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('useDetailHistory', () => {
  it('H1: 닫힘 → 열림이면 표식 칸 하나를 넣고 onBack은 부르지 않는다', () => {
    const { onBack, rerender } = setup()
    const push = vi.spyOn(window.history, 'pushState')

    rerender({ open: true })

    expect(push).toHaveBeenCalledTimes(1)
    expect(hasDetailMark(window.history.state)).toBe(true)
    expect(onBack).not.toHaveBeenCalled()
  })

  it('H2: 열린 채 다시 그려도(다른 장소로 바뀜) 칸을 더 넣지 않는다', () => {
    const { rerender } = setup()
    rerender({ open: true })
    const opened = window.history.length
    const push = vi.spyOn(window.history, 'pushState')

    rerender({ open: true })
    rerender({ open: true })

    expect(push).not.toHaveBeenCalled()
    expect(window.history.length).toBe(opened)
  })

  it('H3: 뒤로가 아닌 길로 닫히면 back()을 한 번 부르고, 돌아온 popstate에 onBack은 부르지 않는다', async () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    const back = vi.spyOn(window.history, 'back')
    const pops = vi.fn()
    window.addEventListener('popstate', pops)

    rerender({ open: false })
    expect(back).toHaveBeenCalledTimes(1)
    await settle()

    window.removeEventListener('popstate', pops)
    expect(pops).toHaveBeenCalledTimes(1)
    expect(onBack).not.toHaveBeenCalled()
    expect(hasDetailMark(window.history.state)).toBe(false)
  })

  it('H4: 열린 동안 뒤로면 onBack을 한 번 부르고, 이어서 닫혀도 back()을 더 부르지 않는다', async () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    const back = vi.spyOn(window.history, 'back')

    window.history.back()
    await settle()
    expect(onBack).toHaveBeenCalledTimes(1)

    rerender({ open: false })
    await settle()
    expect(back).toHaveBeenCalledTimes(1) // 위에서 사용자 대신 부른 한 번뿐
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(hasDetailMark(window.history.state)).toBe(false)
  })

  it('H5: 다른 길로 닫은 뒤 앞으로 가기로 표식 칸에 와도 상세를 열지 않고 표식만 뗀다', async () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    rerender({ open: false })
    await settle()

    window.history.forward()
    await settle()

    expect(onBack).not.toHaveBeenCalled()
    expect(hasDetailMark(window.history.state)).toBe(false)
  })

  it('H5: 뒤로로 닫은 뒤 앞으로 가기로 표식 칸에 와도 상세를 열지 않고 표식만 뗀다', async () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    window.history.back()
    await settle()
    rerender({ open: false })

    window.history.forward()
    await settle()

    expect(onBack).toHaveBeenCalledTimes(1) // 뒤로 때의 한 번뿐
    expect(hasDetailMark(window.history.state)).toBe(false)
  })

  it.each([
    ['남의 토큰', () => window.history.replaceState({ pawmapDetail: 'other-document' }, '')],
    [
      '내 토큰',
      () => {
        // 같은 문서의 앞선 인스턴스가 열어 둔 채 사라진 칸(테스트 사이에 남은 칸과 같음)
        const first = setup()
        first.rerender({ open: true })
        first.unmount()
      },
    ],
  ])('H6: 마운트 때 지금 칸에 표식(%s)이 있으면 replaceState로 떼고 back()은 부르지 않는다', async (_name, arrange) => {
    arrange()
    expect(hasDetailMark(window.history.state)).toBe(true)
    const back = vi.spyOn(window.history, 'back')
    const length = window.history.length

    const { onBack } = setup()
    await settle()

    expect(hasDetailMark(window.history.state)).toBe(false)
    expect(back).not.toHaveBeenCalled()
    expect(window.history.length).toBe(length)
    expect(onBack).not.toHaveBeenCalled()
  })

  it('H7: 닫힌 직후 popstate가 오기 전에 다시 열리면 기다리는 동안 넣지 않고, popstate 뒤에 칸 하나를 넣는다', async () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    const opened = window.history.length
    const push = vi.spyOn(window.history, 'pushState')
    const pops = vi.fn()
    window.addEventListener('popstate', pops)

    rerender({ open: false }) // back() 부름, popstate는 아직
    rerender({ open: true }) // 기다리는 중이라 넣지 않는다
    expect(push).not.toHaveBeenCalled()
    expect(pops).not.toHaveBeenCalled()

    await settle()
    window.removeEventListener('popstate', pops)

    // 우리 back()의 popstate가 실제로 왔고, 그 뒤 칸을 하나만 넣었다. 앞으로 칸은 새 칸에 잘려 칸 수는 처음 열었을 때와 같다.
    expect(pops).toHaveBeenCalledTimes(1)
    expect(push).toHaveBeenCalledTimes(1)
    expect(hasDetailMark(window.history.state)).toBe(true)
    expect(window.history.length).toBe(opened)
    expect(onBack).not.toHaveBeenCalled()

    // 표식 칸이 하나뿐이다: 뒤로 한 번이면 표식 없는 칸으로 가며 닫힌다.
    window.history.back()
    await settle()
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(hasDetailMark(window.history.state)).toBe(false)
  })

  it('H7: 기다리는 동안 닫힘 → 열림 → 닫힘이 이어져도 back()은 한 번뿐이고 사이트 쪽 칸을 빼지 않는다', async () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    const opened = window.history.length
    const back = vi.spyOn(window.history, 'back')
    const pops = vi.fn()
    window.addEventListener('popstate', pops)

    rerender({ open: false })
    rerender({ open: true })
    rerender({ open: false }) // 두 번째 back()을 부르면 표식 칸 아래 칸까지 빠진다
    expect(back).toHaveBeenCalledTimes(1)

    await settle()
    window.removeEventListener('popstate', pops)

    expect(pops).toHaveBeenCalledTimes(1)
    expect(back).toHaveBeenCalledTimes(1)
    expect(hasDetailMark(window.history.state)).toBe(false)
    expect(window.history.length).toBe(opened) // 지운 칸은 앞으로 칸으로 남는다
    expect(onBack).not.toHaveBeenCalled()
  })

  it('H11: 지금 칸이 내 표식이 아니면 닫혀도 back()을 부르지 않는다(사이트를 떠나지 않음)', async () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    // 표식 칸이 아닌 곳에 있는 상황(예: 다른 코드가 state를 바꿈)
    window.history.replaceState({ other: 1 }, '')
    const back = vi.spyOn(window.history, 'back')

    rerender({ open: false })
    await settle()

    expect(back).not.toHaveBeenCalled()
    expect(window.history.state).toEqual({ other: 1 })
    expect(onBack).not.toHaveBeenCalled()
  })

  it('H11: 남의 토큰 표식 칸에서 닫혀도 back()을 부르지 않는다', async () => {
    const { rerender } = setup()
    rerender({ open: true })
    window.history.replaceState({ pawmapDetail: 'other-document' }, '')
    const back = vi.spyOn(window.history, 'back')

    rerender({ open: false })
    await settle()

    expect(back).not.toHaveBeenCalled()
  })

  it('H8: StrictMode에서 열린 채 마운트해 effect가 두 번 돌아도 칸은 하나다', async () => {
    const push = vi.spyOn(window.history, 'pushState')
    const onBack = vi.fn()
    renderHook(() => useDetailHistory(true, onBack), { wrapper: StrictMode })

    expect(push).toHaveBeenCalledTimes(1)
    expect(hasDetailMark(window.history.state)).toBe(true)

    window.history.back()
    await settle()
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(hasDetailMark(window.history.state)).toBe(false)
  })

  it('H8: StrictMode에서 닫힘 → 열림도 칸 하나다', () => {
    const push = vi.spyOn(window.history, 'pushState')
    const { rerender } = renderHook(({ open }) => useDetailHistory(open, () => {}), {
      initialProps: { open: false },
      wrapper: StrictMode,
    })

    rerender({ open: true })

    expect(push).toHaveBeenCalledTimes(1)
  })

  const pageshow = (persisted: boolean) =>
    act(() => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }))
    })

  it('H9: 열림·표식이 맞는 상태의 pageshow(persisted)는 아무것도 바꾸지 않는다', () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    const state: unknown = window.history.state
    const push = vi.spyOn(window.history, 'pushState')
    const back = vi.spyOn(window.history, 'back')

    pageshow(true)

    expect(push).not.toHaveBeenCalled()
    expect(back).not.toHaveBeenCalled()
    expect(window.history.state).toEqual(state)
    expect(onBack).not.toHaveBeenCalled()
  })

  it('H9: popstate를 못 받은 기다림은 pageshow(persisted)에서 풀리고 열려 있으면 칸을 넣는다', () => {
    const { rerender } = setup()
    rerender({ open: true })
    // 문서가 얼며 popstate가 사라진 상황: back()은 아무것도 보내지 않고, 칸은 이미 빠져 있다
    vi.spyOn(window.history, 'back').mockImplementation(() => {})
    rerender({ open: false })
    window.history.replaceState(null, '')
    const push = vi.spyOn(window.history, 'pushState')
    rerender({ open: true })
    expect(push).not.toHaveBeenCalled() // 아직 기다리는 중

    pageshow(false)
    expect(push).not.toHaveBeenCalled() // persisted가 아니면 풀지 않는다

    pageshow(true)
    expect(push).toHaveBeenCalledTimes(1)
    expect(hasDetailMark(window.history.state)).toBe(true)
  })

  it('H9: 닫힌 채 이동이 일어나지 않았으면 pageshow(persisted)에서 다시 지운다', async () => {
    const { onBack, rerender } = setup()
    rerender({ open: true })
    const back = vi.spyOn(window.history, 'back').mockImplementationOnce(() => {})
    rerender({ open: false })
    expect(hasDetailMark(window.history.state)).toBe(true)

    pageshow(true)
    expect(back).toHaveBeenCalledTimes(2)
    await settle()

    expect(hasDetailMark(window.history.state)).toBe(false)
    expect(onBack).not.toHaveBeenCalled()
  })

  it('H10: 언마운트하면 popstate·pageshow를 듣지 않는다', async () => {
    const { onBack, rerender, unmount } = setup()
    rerender({ open: true })
    unmount()

    window.history.back()
    await settle()
    expect(onBack).not.toHaveBeenCalled()

    const push = vi.spyOn(window.history, 'pushState')
    pageshow(true)
    expect(push).not.toHaveBeenCalled()
  })

  it('H12: state의 다른 키는 넣고 뗄 때 보존한다(넣기, 지우기, 앞으로)', async () => {
    window.history.replaceState({ other: 1 }, '')
    const { rerender } = setup()

    rerender({ open: true })
    expect(window.history.state).toMatchObject({ other: 1 })
    expect(hasDetailMark(window.history.state)).toBe(true)

    rerender({ open: false })
    await settle()
    expect(window.history.state).toEqual({ other: 1 })

    window.history.forward()
    await settle()
    expect(window.history.state).toEqual({ other: 1 })
  })

  it('H12: 마운트 때 표식을 떼도 다른 키는 남는다', () => {
    window.history.replaceState({ other: 1, pawmapDetail: 'other-document' }, '')

    setup()

    expect(window.history.state).toEqual({ other: 1 })
  })
})

describe('문서 토큰', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('randomUUID가 없는 곳(http 사설 IP 같은 비보안 맥락)에서도 모듈을 불러오고 표식 칸을 넣는다', async () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) })
    vi.resetModules()

    const fresh = await import('./useDetailHistory')
    const { rerender } = renderHook(({ open }) => fresh.useDetailHistory(open, vi.fn()), { initialProps: { open: false } })
    rerender({ open: true })

    expect(fresh.hasDetailMark(window.history.state)).toBe(true)
    expect((window.history.state as { pawmapDetail: unknown }).pawmapDetail).toMatch(/^[0-9a-f]{32}$/)
  })
})

// setup.ts afterEach가 대기 중인 기록 이동을 비우는지(dev-lead 결재 지적 1). 두 테스트는 이 순서로 돌아야 한다.
// 순서를 고정하고(shuffle: false), 둘째 테스트가 첫째가 이동을 남긴 채 끝났는지 먼저 확인한다(순서가 어긋나면 실패).
let leftPendingTraversal = false
describe('테스트 사이 기록 이동 가드(setup.ts)', { shuffle: false }, () => {
  it('닫고 popstate를 기다리지 않은 채 끝난다', () => {
    const { rerender } = setup()
    rerender({ open: true })
    const back = vi.spyOn(window.history, 'back')
    rerender({ open: false })
    expect(back).toHaveBeenCalledTimes(1) // 이동은 아직 대기 중
    leftPendingTraversal = true
  })

  it('다음 테스트에는 앞 테스트의 popstate가 오지 않고 state는 비어 있다', async () => {
    expect(leftPendingTraversal).toBe(true)
    const pops = vi.fn()
    window.addEventListener('popstate', pops)
    await nextTurn()
    await nextTurn()
    await nextTurn()
    window.removeEventListener('popstate', pops)

    expect(pops).not.toHaveBeenCalled()
    expect(window.history.state).toBeNull()
  })
})
