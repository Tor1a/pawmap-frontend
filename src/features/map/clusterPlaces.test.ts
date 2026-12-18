import { describe, expect, it } from 'vitest'
import { CLUSTER_GRID_PX, pxScale } from './clusterOptions'
import { clusterPlaces, type ClusterItem, type ClusterView } from './clusterPlaces'

// 좌표는 화면 px로 적고 WCONGNAMUL로 바꿔 넣는다(레벨마다 pxScale배).
const LEVEL = 5
const WIDE: ClusterView = { minX: -1e9, maxX: 1e9, minY: -1e9, maxY: 1e9 }

function at(id: number, px: number, py: number, level = LEVEL): ClusterItem {
  const s = pxScale(level)
  return { id, x: px * s, y: py * s, lat: 37 + py / 1e5, lng: 127 + px / 1e5 }
}

function run(items: ClusterItem[], options: { level?: number; view?: ClusterView; excludeId?: number | null } = {}) {
  return clusterPlaces({ items, level: options.level ?? LEVEL, view: options.view ?? WIDE, excludeId: options.excludeId ?? null })
}

/** 같은 씨앗이면 같은 수열을 내는 난수(테스트를 되풀이해도 같은 표본) */
function random(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 2 ** 32
    return s / 2 ** 32
  }
}

/** 600×600px 안에 흩어진 n곳. 일부는 같은 자리에 겹친다 */
function sample(seed: number, n: number, level = LEVEL): ClusterItem[] {
  const rand = random(seed)
  const items: ClusterItem[] = []
  for (let i = 0; i < n; i++) {
    const twin = i > 0 && rand() < 0.1 ? items[Math.floor(rand() * i)] : null
    items.push(twin ? { ...twin, id: 1000 + i } : at(1000 + i, rand() * 600, rand() * 600, level))
  }
  return items
}

function shuffle<T>(list: T[], seed: number): T[] {
  const rand = random(seed)
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

const allIds = (result: ReturnType<typeof run>) => [...result.clusters.flatMap((c) => c.ids), ...result.singles]

describe('clusterPlaces', () => {
  it('1. AG-1: 범위 안 모든 장소가 묶음 또는 낱개에 정확히 한 번 들어간다(여러 표본·레벨)', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const level of [4, 6, 8, 10]) {
        const items = sample(seed, 300, level)
        const ids = allIds(run(items, { level }))
        expect(ids).toHaveLength(items.length)
        expect(new Set(ids)).toEqual(new Set(items.map((p) => p.id)))
      }
    }
  })

  it('2. 묶음은 모두 2곳 이상이고, 1곳짜리는 낱개로 돌린다', () => {
    for (const seed of [11, 12, 13]) {
      const result = run(sample(seed, 200))
      expect(result.clusters.length).toBeGreaterThan(0)
      expect(result.singles.length).toBeGreaterThan(0)
      for (const c of result.clusters) expect(c.ids.length).toBeGreaterThanOrEqual(2)
    }
    expect(run([at(1, 0, 0), at(2, 500, 500)])).toEqual({ clusters: [], singles: [1, 2] })
  })

  it('3. excludeId 장소는 묶음·낱개 어디에도 없고, null이면 모두 들어간다', () => {
    const items = sample(21, 100)
    const excluded = items[10].id
    const without = allIds(run(items, { excludeId: excluded }))
    expect(without).not.toContain(excluded)
    expect(without).toHaveLength(items.length - 1)
    expect(allIds(run(items, { excludeId: null }))).toHaveLength(items.length)
  })

  it('3-1. 선택 장소를 빼면 2곳 묶음이 1곳이 되어 낱개로 돌아간다(보완 5)', () => {
    const items = [at(1, 0, 0), at(2, 10, 10)]
    expect(run(items).clusters.map((c) => c.ids)).toEqual([[1, 2]])
    expect(run(items, { excludeId: 1 })).toEqual({ clusters: [], singles: [2] })
  })

  it('4. 레벨 3 이하는 묶지 않고 모두 낱개, 레벨 4부터 묶는다', () => {
    for (const level of [1, 2, 3]) {
      const items = [at(1, 0, 0, level), at(2, 1, 1, level), at(3, 0, 0, level)]
      expect(run(items, { level })).toEqual({ clusters: [], singles: [1, 2, 3] })
    }
    const items = [at(1, 0, 0, 4), at(2, 1, 1, 4), at(3, 0, 0, 4)]
    expect(run(items, { level: 4 }).clusters.map((c) => c.ids)).toEqual([[1, 2, 3]])
  })

  it('5. 0곳 / 1곳 / 가까운 2곳(묶음 1) / 먼 2곳(낱개 2)', () => {
    expect(run([])).toEqual({ clusters: [], singles: [] })
    expect(run([at(1, 0, 0)])).toEqual({ clusters: [], singles: [1] })
    const near = run([at(1, 0, 0), at(2, 30, 0)])
    expect(near.clusters.map((c) => c.ids)).toEqual([[1, 2]])
    expect(near.singles).toEqual([])
    expect(run([at(1, 0, 0), at(2, 300, 0)])).toEqual({ clusters: [], singles: [1, 2] })
  })

  it('6. 같은 좌표 4곳은 묶음 하나(4곳)가 된다', () => {
    const result = run([at(4, 50, 50), at(3, 50, 50), at(2, 50, 50), at(1, 50, 50)])
    expect(result.clusters).toHaveLength(1)
    expect(result.clusters[0].ids).toEqual([1, 2, 3, 4])
    expect(result.singles).toEqual([])
  })

  it.each([
    ['가로', 1, 0],
    ['세로', 0, 1],
    ['대각', 1, 1],
  ])('7. ±%s 경계: 묶음 중심에서 60px은 묶이고 60px을 조금 넘으면 묶이지 않는다', (_, dx, dy) => {
    const g = CLUSTER_GRID_PX
    const inside = run([at(1, 0, 0), at(2, dx * g, dy * g)])
    expect(inside.clusters.map((c) => c.ids)).toEqual([[1, 2]])
    const outside = run([at(1, 0, 0), at(2, dx * (g + 0.01), dy * (g + 0.01))])
    expect(outside).toEqual({ clusters: [], singles: [1, 2] })
    // 반대쪽도 같다
    const negative = run([at(1, 0, 0), at(2, -dx * g, -dy * g)])
    expect(negative.clusters.map((c) => c.ids)).toEqual([[1, 2]])
  })

  it('8. 화면 안(경계 포함)만 다루고, 화면 밖은 0.01px이라도 뺀다(모든 레벨, 설계안 v3)', () => {
    for (const level of [2, 3, 4, 8]) {
      const s = pxScale(level)
      const view: ClusterView = { minX: 0, maxX: 100 * s, minY: 0, maxY: 100 * s }
      const items = [
        at(1, 0, 50, level),
        at(2, -0.01, 50, level),
        at(3, 100, 50, level),
        at(4, 100.01, 50, level),
        at(5, 50, 0, level),
        at(6, 50, -0.01, level),
        at(7, 50, 100, level),
        at(8, 50, 100.01, level),
        // 예전 여백(60px) 안이었던 곳도 뺀다
        at(9, -30, 50, level),
        at(10, 50, 130, level),
      ]
      expect(allIds(run(items, { level, view })).sort((a, b) => a - b)).toEqual([1, 3, 5, 7])
    }
  })

  it('9. C2: 입력 순서를 섞어도 묶음 구성과 중심이 같다', () => {
    for (const seed of [31, 32, 33]) {
      const items = sample(seed, 250)
      const base = run(items)
      for (const shuffleSeed of [1, 2, 3]) {
        const shuffled = run(shuffle(items, shuffleSeed))
        expect(shuffled.clusters).toEqual(base.clusters)
        expect(shuffled.singles).toEqual(base.singles)
      }
    }
  })

  it('10. 묶음 자리(lat·lng)는 묶인 장소 위경도의 평균이다', () => {
    const items = [at(1, 0, 0), at(2, 20, 0), at(3, 10, 30)]
    const [cluster] = run(items).clusters
    expect(cluster.ids).toEqual([1, 2, 3])
    expect(cluster.lat).toBeCloseTo((items[0].lat + items[1].lat + items[2].lat) / 3, 12)
    expect(cluster.lng).toBeCloseTo((items[0].lng + items[1].lng + items[2].lng) / 3, 12)
  })

  it('11. Codex 지적 ① 회귀: 화면 안 1곳이 화면 밖 장소와 묶여 화면 밖 동그라미로 숨지 않는다', () => {
    const level = 4
    const s = pxScale(level)
    const view: ClusterView = { minX: 0, maxX: 1000 * s, minY: 0, maxY: 1000 * s }
    // 화면 안 x=10px 1곳 + 화면 밖 x=-49px 3곳(예전 규칙이면 중심 약 -34px인 묶음 하나, 낱개 0)
    const items = [at(1, 10, 500, level), at(2, -49, 500, level), at(3, -49, 500, level), at(4, -49, 500, level)]
    expect(run(items, { level, view })).toEqual({ clusters: [], singles: [1] })
  })

  it('12. 화면 밖 0~60px 띠에 장소가 있어도 모든 묶음 중심이 화면 안이고, 숫자 합 + 낱개 = 화면 안 장소 수다(레벨 4~11)', () => {
    for (const seed of [41, 42, 43, 44]) {
      for (let level = 4; level <= 11; level++) {
        const s = pxScale(level)
        // 표본은 0~600px, 화면은 60~540px라 화면 밖 60px 띠에도 장소가 있다
        const items = sample(seed, 300, level)
        const view: ClusterView = { minX: 60 * s, maxX: 540 * s, minY: 60 * s, maxY: 540 * s }
        const inView = items.filter((p) => p.x >= view.minX && p.x <= view.maxX && p.y >= view.minY && p.y <= view.maxY)
        const band = items.filter((p) => !inView.includes(p))
        expect(band.length).toBeGreaterThan(0)
        const byId = new Map(items.map((p) => [p.id, p]))
        const result = run(items, { level, view })
        for (const c of result.clusters) {
          const members = c.ids.map((id) => byId.get(id)!)
          const cx = members.reduce((sum, p) => sum + p.x, 0) / members.length
          const cy = members.reduce((sum, p) => sum + p.y, 0) / members.length
          expect(cx).toBeGreaterThanOrEqual(view.minX)
          expect(cx).toBeLessThanOrEqual(view.maxX)
          expect(cy).toBeGreaterThanOrEqual(view.minY)
          expect(cy).toBeLessThanOrEqual(view.maxY)
        }
        const counted = result.clusters.reduce((sum, c) => sum + c.ids.length, 0) + result.singles.length
        expect(counted).toBe(inView.length)
        expect(new Set(allIds(result))).toEqual(new Set(inView.map((p) => p.id)))
      }
    }
  })

  it('묶음 중심은 지금까지 들어온 장소의 px 평균이라, 첫 장소에서 60px 넘게 떨어진 장소도 묶일 수 있다', () => {
    // 1(0) + 2(60) → 중심 30, 3(90)은 중심에서 60이라 묶인다
    expect(run([at(1, 0, 0), at(2, 60, 0), at(3, 90, 0)]).clusters.map((c) => c.ids)).toEqual([[1, 2, 3]])
  })
})
