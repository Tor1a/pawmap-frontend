import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { server } from '../../test/server'
import { LOCATION_CANDIDATES } from '../../test/fixtures/locations'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { createQueryClient } from '../../shared/api/queryClient'
import { renderWithQuery } from '../../test/render'
import { LocationSearch } from './LocationSearch'

// MSW의 응답 지연(setTimeout)도 돌아가도록 가짜 타이머가 실제 시간과 함께 흐르게 한다.
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => {
  vi.useRealTimers()
})

function setup(onSelect = vi.fn()) {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
  renderWithQuery(<LocationSearch onSelect={onSelect} />)
  return { user, onSelect, input: screen.getByRole('combobox') }
}

/** 지명 검색 요청에 쓰인 q를 기록한다. 응답은 기본 핸들러가 한다. */
function recordQueries() {
  const queries: string[] = []
  server.use(
    http.get('*/api/locations/search', ({ request }) => {
      queries.push(new URL(request.url).searchParams.get('q') ?? '')
    }),
  )
  return queries
}

describe('LocationSearch', () => {
  it('디바운스가 끝난 뒤 한 번만 요청한다', async () => {
    const queries = recordQueries()
    const { user, input } = setup()

    await user.type(input, '명')
    await user.type(input, '동')
    act(() => {
      vi.advanceTimersByTime(299)
    })
    expect(queries).toHaveLength(0)

    act(() => {
      vi.advanceTimersByTime(1)
    })
    await waitFor(() => expect(queries).toEqual(['명동']))
  })

  it('공백만 입력하면 요청하지 않는다', async () => {
    const queries = recordQueries()
    const { user, input } = setup()

    await user.type(input, '   ')
    act(() => {
      vi.advanceTimersByTime(1000)
    })

    expect(queries).toHaveLength(0)
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('후보를 종류와 이름 주소로 보여준다', async () => {
    const { user, input } = setup()

    await user.type(input, '명동')
    const options = await screen.findAllByRole('option')

    expect(options).toHaveLength(3)
    expect(options[0]).toHaveTextContent('지역')
    expect(options[0]).toHaveTextContent('서울 중구 명동')
    expect(options[0]).not.toHaveTextContent('퇴계로')
    expect(options[1]).toHaveTextContent('장소')
    expect(options[1]).toHaveTextContent('명동역 4호선')
    expect(options[1]).toHaveTextContent('서울 중구 퇴계로 지하 126')
    expect(input).toHaveAttribute('aria-expanded', 'true')
    expect(input).toHaveAttribute('aria-controls', screen.getByRole('listbox').id)
  })

  it('방향키와 Enter로 고른다', async () => {
    const { user, input, onSelect } = setup()

    await user.type(input, '명동')
    await screen.findAllByRole('option')
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}')

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith(LOCATION_CANDIDATES[1])
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(input).toHaveValue('명동역 4호선')
    expect(input).toHaveAttribute('aria-expanded', 'false')
  })

  it('한글 조합 중에는 방향키와 Enter를 무시한다', async () => {
    const { user, input, onSelect } = setup()

    await user.type(input, '명동')
    await screen.findAllByRole('option')
    fireEvent.keyDown(input, { key: 'ArrowDown', isComposing: true })
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(input, { key: 'Escape', keyCode: 229 })

    expect(onSelect).not.toHaveBeenCalled()
    expect(input).not.toHaveAttribute('aria-activedescendant')
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('클릭으로도 고를 수 있다', async () => {
    const { user, input, onSelect } = setup()

    await user.type(input, '명동')
    await user.click(await screen.findByRole('option', { name: /명동성당/ }))

    expect(onSelect).toHaveBeenCalledWith(LOCATION_CANDIDATES[2])
    expect(input).toHaveValue('명동성당')
  })

  it('Esc로 닫는다', async () => {
    const { user, input } = setup()

    await user.type(input, '명동')
    await screen.findAllByRole('option')
    await user.keyboard('{Escape}')

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(input).toHaveAttribute('aria-expanded', 'false')
  })

  it('결과가 없으면 안내한다', async () => {
    const { user, input } = setup()

    await user.type(input, '없는지명')

    expect(await screen.findByText('검색 결과가 없어요')).toBeInTheDocument()
  })

  it.each([502, 503])('%i이면 안내한다', async (status) => {
    server.use(http.get('*/api/locations/search', () => new HttpResponse(null, { status })))
    const { user, input } = setup()

    await user.type(input, '명동')

    expect(await screen.findByText('지금은 지명 검색을 쓸 수 없어요')).toBeInTheDocument()
  })

  it('503이어도 재시도 없이 바로 안내한다', async () => {
    let calls = 0
    server.use(
      http.get('*/api/locations/search', () => {
        calls += 1
        return new HttpResponse(null, { status: 503 })
      }),
    )
    // renderWithQuery는 전역 재시도를 꺼 두므로, 앱의 실제 기본 정책(5xx 재시도)으로 렌더링한다.
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(
      <QueryClientProvider client={createQueryClient()}>
        <LocationSearch onSelect={vi.fn()} />
      </QueryClientProvider>,
    )

    await user.type(screen.getByRole('combobox'), '명동')

    // 재시도하면 첫 재시도 대기(1초)가 지나야 안내가 뜨므로 이 대기 안에 보이지 않는다.
    expect(await screen.findByText('지금은 지명 검색을 쓸 수 없어요', undefined, { timeout: 900 })).toBeInTheDocument()
    expect(calls).toBe(1)
  })

  it('후보를 고른 뒤에는 고른 이름으로 다시 검색하지 않는다', async () => {
    const queries = recordQueries()
    const { user, input } = setup()

    await user.type(input, '명동')
    await user.click((await screen.findAllByRole('option'))[0])
    expect(queries).toEqual(['명동'])

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(input).toHaveValue('서울 중구 명동')
    expect(queries).toEqual(['명동'])
  })

  it('후보가 줄어든 재조회 뒤에 Enter를 눌러도 없는 항목을 고르지 않는다', async () => {
    const onSelect = vi.fn()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    render(
      <QueryClientProvider client={queryClient}>
        <LocationSearch onSelect={onSelect} />
      </QueryClientProvider>,
    )
    const input = screen.getByRole('combobox')
    await user.type(input, '명동')
    await screen.findAllByRole('option')
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}')
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringMatching(/-option-2$/))

    // 같은 검색어를 다시 조회하면 후보가 하나로 줄어든다.
    server.use(http.get('*/api/locations/search', () => HttpResponse.json([LOCATION_CANDIDATES[0]])))
    await act(async () => {
      await queryClient.invalidateQueries()
    })
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1))

    expect(input).not.toHaveAttribute('aria-activedescendant')
    await user.keyboard('{Enter}')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('방향키로 활성 항목이 바뀌면 그 옵션이 보이도록 스크롤한다', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView
    try {
      const { user, input } = setup()
      await user.type(input, '명동')
      await screen.findAllByRole('option')

      await user.keyboard('{ArrowDown}')

      expect(scrollIntoView).toHaveBeenLastCalledWith({ block: 'nearest' })
      expect(scrollIntoView.mock.contexts.at(-1)).toBe(screen.getAllByRole('option')[0])
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
    }
  })
})
