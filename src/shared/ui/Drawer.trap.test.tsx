import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Drawer } from './Drawer'

// C1b B-2: Tab 가둠의 경계. 기본 감기는 Drawer.test가 본다.

const close = () => screen.getByRole('button', { name: '메뉴 닫기' })
const button = (name: string) => screen.getByRole('button', { name })

describe('Drawer Tab 가둠 경계', () => {
  it('끝 버튼이 비활성이면 그 앞 버튼이 끝이다. 비활성·tabindex=-1 요소는 감기 대상이 아니다', async () => {
    const user = userEvent.setup()
    render(
      <Drawer open onClose={() => {}} label="메뉴" closeLabel="메뉴 닫기">
        <button type="button">가운데</button>
        <button type="button" disabled>
          비활성 끝
        </button>
        <p tabIndex={-1}>코드 포커스 전용</p>
      </Drawer>,
    )
    button('가운데').focus()
    await user.tab()
    expect(close()).toHaveFocus()
    await user.tab({ shift: true })
    expect(button('가운데')).toHaveFocus()
  })

  it('바닥 줄의 버튼도 끝이 된다', async () => {
    const user = userEvent.setup()
    render(
      <Drawer open onClose={() => {}} label="메뉴" closeLabel="메뉴 닫기" footer={<button type="button">바닥 버튼</button>}>
        <button type="button">가운데</button>
      </Drawer>,
    )
    await user.tab({ shift: true })
    expect(button('바닥 버튼')).toHaveFocus()
    await user.tab()
    expect(close()).toHaveFocus()
  })

  it('[✕] 하나뿐이면 Tab·Shift+Tab을 눌러도 그대로다', async () => {
    const user = userEvent.setup()
    render(
      <>
        <Drawer open onClose={() => {}} label="메뉴" closeLabel="메뉴 닫기">
          <p>글만</p>
        </Drawer>
        <button type="button">바깥</button>
      </>,
    )
    await user.tab()
    expect(close()).toHaveFocus()
    await user.tab({ shift: true })
    expect(close()).toHaveFocus()
  })

  it('포커스가 서랍 밖에 있을 때 Shift+Tab은 끝 요소로 들어온다', async () => {
    const user = userEvent.setup()
    render(
      <>
        <button type="button">바깥</button>
        <Drawer open onClose={() => {}} label="메뉴" closeLabel="메뉴 닫기">
          <button type="button">끝</button>
        </Drawer>
      </>,
    )
    button('바깥').focus()
    await user.tab({ shift: true })
    expect(button('끝')).toHaveFocus()
  })

  it('가운데에서의 Tab은 가로채지 않는다(브라우저 순서 그대로)', () => {
    render(
      <Drawer open onClose={() => {}} label="메뉴" closeLabel="메뉴 닫기">
        <button type="button">가운데</button>
        <button type="button">끝</button>
      </Drawer>,
    )
    button('가운데').focus()
    // fireEvent는 preventDefault되면 false를 돌려준다
    expect(fireEvent.keyDown(button('가운데'), { key: 'Tab' })).toBe(true)
    expect(fireEvent.keyDown(button('가운데'), { key: 'Tab', shiftKey: true })).toBe(true)
  })
})
