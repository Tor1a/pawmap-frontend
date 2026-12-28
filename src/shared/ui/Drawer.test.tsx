import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Drawer, type DrawerCloseReason } from './Drawer'

function Harness({ onClose = () => {}, initialOpen = true }: { onClose?: (reason: DrawerCloseReason) => void; initialOpen?: boolean }) {
  const [open, setOpen] = useState(initialOpen)
  const firstRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        바깥 버튼
      </button>
      <Drawer
        open={open}
        onClose={(reason) => {
          onClose(reason)
          setOpen(false)
        }}
        label="메뉴"
        closeLabel="메뉴 닫기"
        head={<span>머리 글자</span>}
        footer={<p>바닥 줄</p>}
      >
        <button ref={firstRef} type="button">
          가운데 첫 버튼
        </button>
        <button type="button">가운데 끝 버튼</button>
      </Drawer>
    </>
  )
}

describe('Drawer(모달 서랍 틀)', () => {
  afterEach(() => vi.restoreAllMocks())

  it('닫혀 있으면 아무것도 그리지 않는다', () => {
    render(<Harness initialOpen={false} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.querySelector('.drawer__scrim')).not.toBeInTheDocument()
  })

  it('열면 document.body 바로 아래에 모달 대화상자와 가림막을 그리고 [✕]에 포커스한다', () => {
    const { container } = render(<Harness />)
    const dialog = screen.getByRole('dialog', { name: '메뉴' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    // 포털: 렌더 컨테이너 안이 아니라 body에 붙는다(.layout의 inert가 서랍을 막지 않게)
    expect(container.contains(dialog)).toBe(false)
    expect(dialog.closest('.drawer-root')?.parentElement).toBe(document.body)
    const scrim = document.querySelector('.drawer__scrim')
    expect(scrim).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByRole('button', { name: '메뉴 닫기' })).toHaveFocus()
  })

  it('Tab·Shift+Tab은 서랍 안 처음·끝에서 감긴다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const close = screen.getByRole('button', { name: '메뉴 닫기' })
    const last = screen.getByRole('button', { name: '가운데 끝 버튼' })
    expect(close).toHaveFocus()

    await user.tab()
    expect(screen.getByRole('button', { name: '가운데 첫 버튼' })).toHaveFocus()
    await user.tab()
    expect(last).toHaveFocus()
    await user.tab()
    expect(close).toHaveFocus()
    await user.tab({ shift: true })
    expect(last).toHaveFocus()
  })

  it('포커스가 서랍 밖(body)에 떨어져 있어도 Tab은 서랍 안으로 들어온다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    ;(document.activeElement as HTMLElement).blur()
    expect(document.body).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: '메뉴 닫기' })).toHaveFocus()
  })

  it.each([
    ['[✕]', 'close'],
    ['Esc', 'escape'],
    ['가림막', 'scrim'],
  ] as const)('%s로 닫으면 onClose(%s)', async (how, reason) => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    if (how === '[✕]') await user.click(screen.getByRole('button', { name: '메뉴 닫기' }))
    if (how === 'Esc') await user.keyboard('{Escape}')
    if (how === '가림막') await user.click(document.querySelector('.drawer__scrim') as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledWith(reason)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('Esc는 document 캡처 단계에서 먼저 받아 막는다. 뒤의 Esc 처리기(상세 닫기 등)에 닿지 않는다', () => {
    const behind = vi.fn()
    document.addEventListener('keydown', behind)
    try {
      render(<Harness />)
      ;(document.activeElement as HTMLElement).blur()
      // 포커스가 body에 있어도(서랍 안 버튼이 사라진 경우) 서랍이 먼저 받는다
      const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      act(() => {
        document.body.dispatchEvent(event)
      })
      expect(event.defaultPrevented).toBe(true)
      expect(behind).not.toHaveBeenCalled()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    } finally {
      document.removeEventListener('keydown', behind)
    }
  })

  it('닫힌 뒤에는 Esc를 가로채지 않는다', () => {
    const behind = vi.fn()
    document.addEventListener('keydown', behind)
    try {
      render(<Harness initialOpen={false} />)
      fireEvent.keyDown(document.body, { key: 'Escape' })
      expect(behind).toHaveBeenCalledTimes(1)
    } finally {
      document.removeEventListener('keydown', behind)
    }
  })

  it('세로 3칸: 머리(✕ 포함)·스크롤되는 가운데·바닥. 바닥 줄은 스크롤 영역 밖이다', () => {
    render(<Harness />)
    const dialog = screen.getByRole('dialog', { name: '메뉴' })
    const parts = Array.from(dialog.children)
    expect(parts.map((el) => el.className)).toEqual(['drawer__head', 'drawer__body', 'drawer__foot'])
    const [head, body, foot] = parts
    expect(head).toContainElement(screen.getByRole('button', { name: '메뉴 닫기' }))
    expect(head).toHaveTextContent('머리 글자')
    expect(body).toContainElement(screen.getByRole('button', { name: '가운데 첫 버튼' }))
    expect(foot).toHaveTextContent('바닥 줄')
    expect(body).not.toContainElement(screen.getByText('바닥 줄'))
  })

  it('initialFocusRef를 주면 열 때 그 요소로 포커스한다', () => {
    function WithInitial() {
      const ref = useRef<HTMLButtonElement>(null)
      return (
        <Drawer open onClose={() => {}} label="메뉴" closeLabel="메뉴 닫기" initialFocusRef={ref}>
          <button ref={ref} type="button">
            처음 버튼
          </button>
        </Drawer>
      )
    }
    render(<WithInitial />)
    expect(screen.getByRole('button', { name: '처음 버튼' })).toHaveFocus()
  })

  it('id를 주면 대화상자에 단다(메뉴 버튼 aria-controls 대상)', () => {
    render(
      <Drawer open id="menu-drawer" onClose={() => {}} label="메뉴" closeLabel="메뉴 닫기">
        <p>내용</p>
      </Drawer>,
    )
    expect(screen.getByRole('dialog', { name: '메뉴' })).toHaveAttribute('id', 'menu-drawer')
  })
})
