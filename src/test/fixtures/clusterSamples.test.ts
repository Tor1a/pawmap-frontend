import { describe, expect, it } from 'vitest'
import { seedMockPlaces } from '../../shared/api/mocks/handlers'
import { CLUSTER_GRID_PX, pxScale } from '../../features/map/clusterOptions'
import { clusterPlaces, type ClusterItem } from '../../features/map/clusterPlaces'
import { FAR_PAIR, MIXED_TWENTY, NEAR_PAIR, SAMPLE, SAME_SPOT_FOUR } from './clusterSamples'

// 위경도를 WCONGNAMUL로 정확히 바꾸지 않고, 표본이 의도한 거리(레벨 4에서 1px = 2m)로 환산해 본다.
const M_PER_DEG_LAT = 111_000
const M_PER_DEG_LNG = 88_000
const LEVEL = 4
const M_PER_PX = 2

function items(list: typeof SAMPLE, firstId = 1): ClusterItem[] {
  return list.map((p, i) => ({
    id: firstId + i,
    lat: p.lat,
    lng: p.lng,
    x: ((p.lng * M_PER_DEG_LNG) / M_PER_PX) * pxScale(LEVEL),
    y: ((p.lat * M_PER_DEG_LAT) / M_PER_PX) * pxScale(LEVEL),
  }))
}
const WIDE = { minX: -1e12, maxX: 1e12, minY: -1e12, maxY: 1e12 }
const run = (list: typeof SAMPLE) => clusterPlaces({ items: items(list), level: LEVEL, view: WIDE, excludeId: null })

describe('B층 표본 데이터', () => {
  it('구성: 가까운 2 + 먼 2 + 같은 좌표 4 + 필터 섞인 20, 모두 이름에 "목업"', () => {
    expect([NEAR_PAIR.length, FAR_PAIR.length, SAME_SPOT_FOUR.length, MIXED_TWENTY.length]).toEqual([2, 2, 4, 20])
    expect(SAMPLE).toHaveLength(28)
    for (const p of SAMPLE) expect(p.name).toContain('목업')
  })

  it('가까운 2곳은 묶음 하나, 먼 2곳은 낱개 둘이다', () => {
    expect(run(NEAR_PAIR).clusters.map((c) => c.ids.length)).toEqual([2])
    const far = run(FAR_PAIR)
    expect(far.clusters).toEqual([])
    expect(far.singles).toHaveLength(2)
  })

  it('같은 좌표 4곳은 묶음 하나(4곳)다', () => {
    expect(run(SAME_SPOT_FOUR).clusters.map((c) => c.ids.length)).toEqual([4])
  })

  it('필터 섞인 20곳: 간격이 60px 안이라 모두 가까이 있고, 업종 4가지·고양이 가능 10곳이 섞여 있다', () => {
    const gapPx = (0.0002 * M_PER_DEG_LNG) / M_PER_PX
    expect(gapPx * 19).toBeLessThan(CLUSTER_GRID_PX * 4)
    expect(new Set(MIXED_TWENTY.map((p) => p.category)).size).toBe(4)
    expect(MIXED_TWENTY.filter((p) => p.category === 'CAFE')).toHaveLength(5)
    expect(MIXED_TWENTY.filter((p) => p.allowedPets?.includes('CAT'))).toHaveLength(10)
  })

  it('seedPlaces에 그대로 넣을 수 있고 id를 넣은 순서대로 돌려준다', () => {
    const ids = seedMockPlaces(SAMPLE)
    expect(ids).toHaveLength(28)
    expect(ids[0]).toBe(800_001)
    expect(ids.at(-1)).toBe(800_028)
  })
})
