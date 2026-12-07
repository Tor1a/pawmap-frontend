import { screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { server } from '../../test/server'
import { renderWithQuery } from '../../test/render'
import { PlaceDetail } from './PlaceDetail'

const BASE: Place = {
  id: 500,
  name: '테스트 장소',
  category: 'CULTURE',
  lat: 37.5,
  lng: 127.0,
  allowedPets: ['DOG', 'CAT'],
  petDedicated: false,
  petPolicies: [],
}

function respondWith(place: Place) {
  server.use(http.get('*/api/places/:id', () => HttpResponse.json(place)))
}

describe('PlaceDetail', () => {
  it('없는 장소(404)는 안내 문구를 보여준다', async () => {
    renderWithQuery(<PlaceDetail placeId={999} onClose={vi.fn()} />)
    expect(await screen.findByText('장소를 찾을 수 없습니다.')).toBeInTheDocument()
  })

  it('동반 근거를 출처·기준일과 함께 받은 순서대로 보여준다', async () => {
    respondWith({
      ...BASE,
      petPolicies: [
        {
          source: 'KTO',
          sourceName: '출처 가',
          scope: 'PARTIAL',
          allowedPets: ['DOG'],
          sizeLimit: '10kg 이하',
          conditions: '목줄 착용',
          extraFee: '1마리 1만원',
          verifiedOn: '2026-10-01',
        },
        { source: 'KCISA', sourceName: '출처 나', scope: 'UNKNOWN', allowedPets: ['CAT'], verifiedOn: '2025-03-02' },
      ],
    })
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    const evidence = await screen.findByRole('region', { name: '동반 근거' })
    const items = within(evidence).getAllByRole('listitem')
    expect(items).toHaveLength(2)

    expect(within(items[0]).getByText('출처: 출처 가')).toBeInTheDocument()
    expect(within(items[0]).getByText('2026-10-01 기준')).toBeInTheDocument()
    expect(within(items[0]).getByText('일부 구역')).toBeInTheDocument()
    expect(within(items[0]).getByText('강아지')).toBeInTheDocument()
    expect(within(items[0]).getByText('10kg 이하')).toBeInTheDocument()
    expect(within(items[0]).getByText('목줄 착용')).toBeInTheDocument()
    expect(within(items[0]).getByText('1마리 1만원')).toBeInTheDocument()

    expect(within(items[1]).getByText('출처: 출처 나')).toBeInTheDocument()
    expect(within(items[1]).getByText('알 수 없음')).toBeInTheDocument()
    // 생략된 선택 필드는 항목 자체를 보여주지 않는다.
    expect(within(items[1]).queryByText('크기 제한')).not.toBeInTheDocument()
    expect(within(items[1]).queryByText('조건')).not.toBeInTheDocument()
    expect(within(items[1]).queryByText('추가 요금')).not.toBeInTheDocument()
  })

  it('동반 근거가 없으면 없다고 안내한다', async () => {
    respondWith(BASE)
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    const evidence = await screen.findByRole('region', { name: '동반 근거' })
    expect(within(evidence).getByText('출처가 확인된 동반 근거가 없습니다.')).toBeInTheDocument()
  })

  it('반려동물 전용 장소는 전용 표시를 한다', async () => {
    respondWith({ ...BASE, petDedicated: true })
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)
    expect(await screen.findByText('반려동물 전용')).toBeInTheDocument()
  })
})
