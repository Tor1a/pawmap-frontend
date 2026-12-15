import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { server } from '../../test/server'
import { customFetch } from './fetcher'

describe('customFetch', () => {
  it('accepts a success response without a body (e.g. 201 from POST /api/reports)', async () => {
    server.use(http.post('*/api/reports', () => new HttpResponse(null, { status: 201 })))

    const res = await customFetch<{ data: unknown; status: number }>('/api/reports', { method: 'POST' })

    expect(res).toMatchObject({ data: undefined, status: 201 })
  })

  it('still parses a JSON body', async () => {
    server.use(http.post('*/api/place-submissions', () => HttpResponse.json({ placeId: 7 }, { status: 201 })))

    const res = await customFetch<{ data: unknown; status: number }>('/api/place-submissions', { method: 'POST' })

    expect(res).toMatchObject({ data: { placeId: 7 }, status: 201 })
  })
})
