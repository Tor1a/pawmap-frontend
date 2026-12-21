import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FieldError } from './FieldError'
import { NoticeBand } from './NoticeBand'

describe('NoticeBand', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    ['success', 'status', '완료'],
    ['info', 'status', '알림'],
    ['error', 'alert', '문제'],
  ] as const)('%s 띠는 role=%s이고 종류 글자 "%s"를 보인다', (tone, role, kind) => {
    render(<NoticeBand tone={tone}>안내 문구</NoticeBand>)

    const band = screen.getByRole(role)
    expect(band).toHaveClass('notice-band', `notice-band--${tone}`)
    expect(band).toHaveTextContent(kind)
    expect(band).toHaveTextContent('안내 문구')
    expect(band).toHaveAttribute('tabindex', '-1')
  })

  it('onClose를 주면 "안내 닫기" ✕ 버튼을 그리고 누르면 부른다', async () => {
    const onClose = vi.fn()
    render(
      <NoticeBand tone="success" onClose={onClose}>
        제보한 장소가 지도에 등록됐어요.
      </NoticeBand>,
    )

    const close = screen.getByRole('button', { name: '안내 닫기' })
    expect(close).toHaveClass('notice-band__close')
    expect(close).not.toHaveTextContent('✕')
    expect(close.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument()
    await userEvent.click(close)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('onClose가 없으면 ✕ 버튼이 없다', () => {
    render(<NoticeBand tone="info">안내 문구</NoticeBand>)
    expect(screen.queryByRole('button', { name: '안내 닫기' })).not.toBeInTheDocument()
  })

  it('동작 버튼 줄을 문구 아래에 그린다', () => {
    render(
      <NoticeBand tone="error" actions={<button type="button">다시 시도</button>}>
        근처 장소를 확인하지 못했어요.
      </NoticeBand>,
    )
    expect(screen.getByRole('button', { name: '다시 시도' }).parentElement).toHaveClass('notice-band__actions')
  })

  it('focusOnMount면 나타날 때 띠로 포커스를 옮기고, 아니면 옮기지 않는다', () => {
    const { unmount } = render(<NoticeBand tone="info">안내 문구</NoticeBand>)
    expect(screen.getByRole('status')).not.toHaveFocus()
    unmount()

    render(
      <NoticeBand tone="error" focusOnMount>
        안내 문구
      </NoticeBand>,
    )
    expect(screen.getByRole('alert')).toHaveFocus()
  })

  it('ref로 이미 떠 있는 띠에 다시 포커스를 줄 수 있다', () => {
    const ref = createRef<HTMLDivElement>()
    render(
      <NoticeBand tone="info" ref={ref}>
        안내 문구
      </NoticeBand>,
    )
    act(() => ref.current?.focus())
    expect(screen.getByRole('status')).toHaveFocus()
  })

  it('시간이 지나도 사라지지 않는다', () => {
    vi.useFakeTimers()
    render(<NoticeBand tone="success">신고가 접수됐어요.</NoticeBand>)
    act(() => vi.advanceTimersByTime(60_000))
    expect(screen.getByRole('status')).toHaveTextContent('신고가 접수됐어요.')
  })
})

describe('FieldError', () => {
  it('"확인 필요:" 앞 글자와 문구를 id가 붙은 한 줄로 보인다', () => {
    render(<FieldError id="name-error">장소 이름을 입력해 주세요.</FieldError>)

    const line = document.getElementById('name-error')
    expect(line).toHaveClass('field-error')
    expect(line).toHaveTextContent('확인 필요: 장소 이름을 입력해 주세요.')
    expect(line?.querySelector('.field-error__kind')).toHaveTextContent('확인 필요:')
    expect(line).not.toHaveAttribute('role')
  })

  it('alert를 켜면 role=alert로 읽힌다', () => {
    render(<FieldError alert>함께 간 반려동물을 골라 주세요.</FieldError>)
    expect(screen.getByRole('alert')).toHaveTextContent('확인 필요: 함께 간 반려동물을 골라 주세요.')
  })
})
