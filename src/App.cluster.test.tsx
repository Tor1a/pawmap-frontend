import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useMapStore } from './features/map/useMapStore'
import { seedMockPlaces } from './shared/api/mocks/handlers'
import { SAMPLE } from './test/fixtures/clusterSamples'
import { renderWithQuery } from './test/render'

// 지도에 넘어가는 places를 이름 목록으로 그대로 보여 주는 대역. 묶기(SDK) 쪽은 KakaoMap.test가 본다.
vi.mock('./features/map/KakaoMap', () => ({
  KakaoMap: ({ places }: { places: { name: string }[] }) => (
    <ul data-testid="map-places">
      {places.map((p) => (
        <li key={p.name}>{p.name}</li>
      ))}
    </ul>
  ),
}))

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
  seedMockPlaces(SAMPLE)
})

const listNames = () =>
  within(screen.getByRole('list', { name: '장소 목록' }))
    .getAllByRole('button')
    .map((card) => card.querySelector('.place-card__name')?.textContent)
const mapNames = () =>
  within(screen.getByTestId('map-places'))
    .queryAllByRole('listitem')
    .map((li) => li.textContent)

describe('App 지도에 넘기는 장소(AC-4-x, AG-2)', () => {
  it('필터를 켜지 않으면 지도에 넘기는 장소와 목록이 같고 표본 28곳이 모두 있다', async () => {
    renderWithQuery(<App />)
    await screen.findByRole('list', { name: '장소 목록' })
    const names = listNames()
    expect(names.filter((n) => n?.includes('목업'))).toHaveLength(28)
    expect(mapNames()).toEqual(names)
  })

  it('업종 필터를 켜면 지도에 넘기는 장소도 같은 필터를 통과한 것만이다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await screen.findByRole('list', { name: '장소 목록' })

    await user.click(within(screen.getByRole('group', { name: '업종, 하나만 고를 수 있어요' })).getByRole('button', { name: '카페' }))

    await waitFor(() => expect(listNames().length).toBeGreaterThan(0))
    expect(mapNames()).toEqual(listNames())
    // 표본 중 카페: 가까운 2 + 먼 2 + 같은 자리 4(기본값이 모두 카페) + 섞인 20 중 5
    expect(mapNames().filter((n) => n?.includes('목업'))).toHaveLength(13)
    expect(mapNames().some((n) => n === '목업 섞임 02')).toBe(false)
  })

  it('고양이 필터를 켜면 고양이 가능 장소만 지도에 넘기고, "전체"로 돌리면 모두 돌아온다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await screen.findByRole('list', { name: '장소 목록' })
    const all = mapNames()

    // 고양이는 서버 조회가 다시 일어나므로 새 결과가 올 때까지 기다린다.
    await user.click(screen.getByRole('button', { name: '고양이' }))
    await waitFor(() => expect(mapNames().filter((n) => n?.startsWith('목업 섞임'))).toHaveLength(10))
    expect(mapNames()).toEqual(listNames())
    expect(mapNames().length).toBeLessThan(all.length)
    expect(mapNames().some((n) => n === '목업 가까운 A')).toBe(false)

    expect(screen.getByRole('button', { name: '고양이' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: '전체' }))
    await waitFor(() => expect(mapNames()).toHaveLength(all.length))
    expect(mapNames()).toEqual(listNames())
  })

  it('조건 필터(전용만 보기)로 표본이 모두 걸러지면 지도에도 표본이 하나도 가지 않는다', async () => {
    const user = userEvent.setup()
    renderWithQuery(<App />)
    await screen.findByRole('list', { name: '장소 목록' })
    expect(mapNames().filter((n) => n?.includes('목업'))).toHaveLength(28)

    await user.click(within(screen.getByRole('group', { name: '동반 조건' })).getByRole('button', { name: '전용만 보기' }))

    // 표본은 모두 전용이 아니다. 테스트 장소에는 전용이 한 곳 있어 목록은 비지 않는다.
    expect(mapNames().filter((n) => n?.includes('목업'))).toEqual([])
    expect(mapNames()).toEqual(listNames())
  })
})
