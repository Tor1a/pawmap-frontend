import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { useGetApiPlaces } from './generated/pawmap'
import { server } from '../../test/server'
import { createQueryClient } from './queryClient'

function Places() {
  const { isError, isSuccess } = useGetApiPlaces({ lat: 37.5665, lng: 126.978 })
  return <p>{isError ? '실패' : isSuccess ? '성공' : '불러오는 중'}</p>
}

/** 장소 목록 요청에 정해진 상태 코드를 응답하고, 요청 횟수를 센다. */
function respondWith(status: number, times = Infinity) {
  let count = 0
  server.use(
    http.get('*/api/places', () => {
      count += 1
      if (count > times) return HttpResponse.json([])
      return HttpResponse.json({ title: 'error', status }, { status, headers: { 'Content-Type': 'application/problem+json' } })
    }),
  )
  return () => count
}

function renderPlaces() {
  const client = createQueryClient()
  // 재시도 간격을 기다리지 않도록 지연만 없앤다. 재시도 여부는 앱 설정을 그대로 쓴다.
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retryDelay: 0 } })
  render(
    <QueryClientProvider client={client}>
      <Places />
    </QueryClientProvider>,
  )
}

describe('createQueryClient 재시도', () => {
  it.each([400, 404])('%i 응답은 다시 시도하지 않는다', async (status) => {
    const requests = respondWith(status)
    renderPlaces()
    expect(await screen.findByText('실패')).toBeInTheDocument()
    expect(requests()).toBe(1)
  })

  it('500 응답은 다시 시도한다', async () => {
    const requests = respondWith(500, 1)
    renderPlaces()
    expect(await screen.findByText('성공')).toBeInTheDocument()
    expect(requests()).toBe(2)
  })

  it('500 응답이 계속되면 처음 요청을 포함해 4번까지만 보낸다', async () => {
    const requests = respondWith(500)
    renderPlaces()
    expect(await screen.findByText('실패')).toBeInTheDocument()
    expect(requests()).toBe(4)
  })

  it('네트워크 오류는 다시 시도한다', async () => {
    let count = 0
    server.use(
      http.get('*/api/places', () => {
        count += 1
        return count === 1 ? HttpResponse.error() : HttpResponse.json([])
      }),
    )
    renderPlaces()
    expect(await screen.findByText('성공')).toBeInTheDocument()
    expect(count).toBe(2)
  })
})
