import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CloseIcon } from './CloseIcon'

describe('CloseIcon', () => {
  it('16 단위 상자에 두 선을 교차해 그리는 1em 크기 X다(선 1.5, 둥근 끝, 버튼 글자색, 채움 없음)', () => {
    const { container } = render(<CloseIcon />)
    const svg = container.querySelector('svg')!

    expect(svg).toHaveClass('close-icon')
    expect(svg).toHaveAttribute('viewBox', '0 0 16 16')
    expect(svg).toHaveAttribute('width', '1em')
    expect(svg).toHaveAttribute('height', '1em')
    expect(svg).toHaveAttribute('fill', 'none')
    expect(svg).toHaveAttribute('stroke', 'currentColor')
    expect(svg).toHaveAttribute('stroke-width', '1.5')
    expect(svg).toHaveAttribute('stroke-linecap', 'round')
    expect(svg.querySelector('path')).toHaveAttribute('d', 'M4 4L12 12M12 4L4 12')
  })

  it('읽히지 않고 포커스도 받지 않으며 이름·제목·역할이 없다', () => {
    const { container } = render(<CloseIcon />)
    const svg = container.querySelector('svg')!

    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('focusable', 'false')
    expect(svg).not.toHaveAttribute('role')
    expect(svg).not.toHaveAttribute('aria-label')
    expect(svg.querySelector('title')).toBeNull()
    expect(container.textContent).toBe('')
  })
})
