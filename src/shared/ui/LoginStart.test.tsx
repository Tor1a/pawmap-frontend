import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { server } from '../../test/server'
import { LoginStartContext, type LoginStartOption } from '../lib/loginStart'
import { LoginStart } from './LoginStart'

function options(start = vi.fn()): LoginStartOption[] {
  return [
    { key: 'kakao', label: '카카오로 로그인', start },
    { key: 'naver', label: '네이버로 로그인', disabledReason: '로그인 설정(클라이언트 ID)이 없어요', start },
  ]
}

function renderStart(ui: React.ReactElement, value: readonly LoginStartOption[] = options()) {
  return render(<LoginStartContext.Provider value={value}>{ui}</LoginStartContext.Provider>)
}

describe('LoginStart', () => {
  afterEach(() => {
    server.events.removeAllListeners()
  })

  it('is named 로그인, described by the hint, and has aria-controls only while expanded', async () => {
    renderStart(
      <>
        <p id="hint">제보하려면 로그인해 주세요.</p>
        <LoginStart describedBy="hint" />
      </>,
    )
    const button = screen.getByRole('button', { name: '로그인' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).not.toHaveAttribute('aria-controls')
    expect(button).toHaveAccessibleDescription('제보하려면 로그인해 주세요.')

    await userEvent.click(button)
    const group = screen.getByRole('group', { name: '로그인 방법' })
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(button).toHaveAttribute('aria-controls', group.id)
    // 제공자 줄은 버튼 바로 뒤 형제다. 포커스는 [로그인]에 남는다
    expect(button.nextElementSibling).toBe(group)
    expect(button).toHaveFocus()

    await userEvent.click(button)
    expect(screen.queryByRole('group', { name: '로그인 방법' })).not.toBeInTheDocument()
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button).not.toHaveAttribute('aria-controls')
  })

  it('sends no request and touches no storage while expanding and collapsing', async () => {
    const requests: string[] = []
    server.events.on('request:start', ({ request }) => {
      requests.push(`${request.method} ${request.url}`)
    })
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const getItem = vi.spyOn(Storage.prototype, 'getItem')
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem')
    renderStart(<LoginStart />)

    await userEvent.click(screen.getByRole('button', { name: '로그인' }))
    await userEvent.click(screen.getByRole('button', { name: '로그인' }))
    await userEvent.click(screen.getByRole('button', { name: '로그인' }))

    expect(requests).toEqual([])
    expect(setItem).not.toHaveBeenCalled()
    expect(getItem).not.toHaveBeenCalled()
    expect(removeItem).not.toHaveBeenCalled()
    setItem.mockRestore()
    getItem.mockRestore()
    removeItem.mockRestore()
  })

  it('disables a provider with a reason as title and calls only the chosen start once', async () => {
    const kakao = vi.fn()
    const naver = vi.fn()
    renderStart(<LoginStart />, [
      { key: 'kakao', label: '카카오로 로그인', start: kakao },
      { key: 'naver', label: '네이버로 로그인', disabledReason: '로그인 설정(클라이언트 ID)이 없어요', start: naver },
    ])
    await userEvent.click(screen.getByRole('button', { name: '로그인' }))

    const disabled = screen.getByRole('button', { name: '네이버로 로그인' })
    expect(disabled).toBeDisabled()
    expect(disabled).toHaveAttribute('title', '로그인 설정(클라이언트 ID)이 없어요')
    expect(screen.getByRole('button', { name: '카카오로 로그인' })).not.toHaveAttribute('title')

    await userEvent.click(screen.getByRole('button', { name: '카카오로 로그인' }))
    expect(kakao).toHaveBeenCalledTimes(1)
    expect(naver).not.toHaveBeenCalled()
  })

  it('moves focus to the first provider with one Tab after expanding (QC-10 a)', async () => {
    renderStart(<LoginStart />)
    const button = screen.getByRole('button', { name: '로그인' })

    await userEvent.click(button)
    expect(button).toHaveFocus()
    await userEvent.tab()

    expect(screen.getByRole('button', { name: '카카오로 로그인' })).toHaveFocus()
  })

  it('calls onExpand only when expanding', async () => {
    const onExpand = vi.fn()
    renderStart(<LoginStart onExpand={onExpand} />)
    const button = screen.getByRole('button', { name: '로그인' })

    await userEvent.click(button)
    await userEvent.click(button)

    expect(onExpand).toHaveBeenCalledTimes(1)
  })

  it('scrolls the provider row into view only as needed, except in the header look', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      const { unmount } = renderStart(<LoginStart />)
      await userEvent.click(screen.getByRole('button', { name: '로그인' }))
      expect(scrollIntoView).toHaveBeenCalledTimes(1)
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
      expect(scrollIntoView.mock.contexts[0]).toBe(screen.getByRole('group', { name: '로그인 방법' }))
      unmount()

      scrollIntoView.mockClear()
      renderStart(<LoginStart look="header" />)
      await userEvent.click(screen.getByRole('button', { name: '로그인' }))
      expect(scrollIntoView).not.toHaveBeenCalled()
    } finally {
      // jsdom에는 원래 없다
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    }
  })

  describe('L-5a: 화면 아래끝을 넘친 만큼 스크롤 조상을 올린다', () => {
    const realRect = Element.prototype.getBoundingClientRect

    /** 제공자 줄(role=group)에만 아래끝을 준다. 다른 요소는 원래 값이다. */
    function groupBottomAt(bottom: number) {
      Element.prototype.getBoundingClientRect = function (this: Element) {
        if (this.getAttribute('role') === 'group') return { ...realRect.call(this), bottom } as DOMRect
        return realRect.call(this)
      }
    }

    afterEach(() => {
      Element.prototype.getBoundingClientRect = realRect
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView
    })

    function renderInHiddenWrapper(look: 'touch' | 'header') {
      const { container, unmount } = renderStart(
        <div data-testid="wrapper" style={{ overflowY: 'hidden' }}>
          <LoginStart look={look} />
        </div>,
      )
      const wrapper = container.querySelector('[data-testid="wrapper"]') as HTMLElement
      wrapper.scrollTop = 30
      return { wrapper, unmount }
    }

    it('T-1: raises the nearest scroll ancestor by the overflow after one nearest scrollIntoView', async () => {
      const scrollIntoView = vi.fn()
      Element.prototype.scrollIntoView = scrollIntoView
      groupBottomAt(window.innerHeight + 20)
      const { wrapper } = renderInHiddenWrapper('touch')
      expect(wrapper.scrollTop).toBe(30)

      await userEvent.click(screen.getByRole('button', { name: '로그인' }))

      expect(scrollIntoView).toHaveBeenCalledTimes(1)
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
      expect(wrapper.scrollTop).toBe(50)
    })

    it('T-2: leaves scrollTop alone when it fits, and does nothing in the header look', async () => {
      const scrollIntoView = vi.fn()
      Element.prototype.scrollIntoView = scrollIntoView
      groupBottomAt(window.innerHeight)
      const { wrapper: fits, unmount } = renderInHiddenWrapper('touch')
      await userEvent.click(screen.getByRole('button', { name: '로그인' }))
      expect(scrollIntoView).toHaveBeenCalledTimes(1)
      expect(fits.scrollTop).toBe(30)
      unmount()

      scrollIntoView.mockClear()
      groupBottomAt(window.innerHeight + 20)
      const { wrapper: header } = renderInHiddenWrapper('header')
      await userEvent.click(screen.getByRole('button', { name: '로그인' }))
      expect(scrollIntoView).not.toHaveBeenCalled()
      expect(header.scrollTop).toBe(30)
    })
  })

  it.each([
    ['touch', 'review-button review-button--touch', 'login-start__providers', 'review-button review-button--touch'],
    ['primary', 'review-button review-button--primary review-button--touch', 'login-start__providers', 'review-button review-button--touch'],
    ['header', 'account__button', 'account__providers', 'account__provider account__provider--kakao'],
  ] as const)('look %s uses its classes', async (look, buttonClass, providersClass, providerClass) => {
    renderStart(<LoginStart look={look} />)
    const button = screen.getByRole('button', { name: '로그인' })
    expect(button).toHaveAttribute('class', buttonClass)

    await userEvent.click(button)
    expect(screen.getByRole('group', { name: '로그인 방법' })).toHaveAttribute('class', providersClass)
    expect(screen.getByRole('button', { name: '카카오로 로그인' })).toHaveAttribute('class', providerClass)
  })

  it('throws without a provider so a missing entry is caught', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<LoginStart />)).toThrow('LoginStartContext')
    error.mockRestore()
  })
})
