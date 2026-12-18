import { CLUSTER_GRID_PX, MIN_CLUSTER_LEVEL, pxScale } from './clusterOptions'

/** 묶을 장소. x, y는 WCONGNAMUL 좌표(장소마다 한 번 계산해 둔 값) */
export type ClusterItem = { id: number; x: number; y: number; lat: number; lng: number }

/** 지금 화면 범위(WCONGNAMUL) */
export type ClusterView = { minX: number; maxX: number; minY: number; maxY: number }

export type Cluster = { ids: number[]; lat: number; lng: number }

export type ClusterResult = { clusters: Cluster[]; singles: number[] }

type Input = {
  items: readonly ClusterItem[]
  level: number
  view: ClusterView
  /** 선택한 장소. 어떤 묶음·낱개에도 넣지 않는다(따로 그린다) */
  excludeId: number | null
  /** 묶는 거리(px). 기본 CLUSTER_GRID_PX */
  gridPx?: number
}

type Building = { ids: number[]; sumX: number; sumY: number; cx: number; cy: number; sumLat: number; sumLng: number }

/**
 * 화면 안(경계 포함) 장소만 묶는다(설계안 v3). 화면 밖 장소는 바로 밖이어도 다루지 않는다.
 * 그래서 묶음 중심(구성원 평균)은 늘 화면 안에 있고, 화면 안 장소는 모두 묶음이나 낱개로 보인다.
 * - 레벨 3 이하는 묶지 않고 화면 안 장소를 모두 낱개로 돌려준다.
 * - 입력 순서와 상관없이 같은 결과가 나오도록 id 오름차순으로 본다(C2).
 * - 이미 있는 묶음 중 처음 찾은 것의 중심(px 평균)에서 가로·세로 모두 ±gridPx 안이면 넣고, 없으면 새 묶음을 만든다.
 * - 1곳짜리 묶음은 낱개로 돌린다. 묶음 자리는 묶인 장소 위경도의 평균이다.
 */
export function clusterPlaces({ items, level, view, excludeId, gridPx = CLUSTER_GRID_PX }: Input): ClusterResult {
  const scale = pxScale(level)
  const { minX, maxX, minY, maxY } = view

  const inRange = items
    .filter((p) => p.id !== excludeId && p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY)
    .sort((a, b) => a.id - b.id)

  if (level < MIN_CLUSTER_LEVEL) return { clusters: [], singles: inRange.map((p) => p.id) }

  const building: Building[] = []
  for (const p of inRange) {
    const x = p.x / scale
    const y = p.y / scale
    let hit: Building | undefined
    for (const c of building) {
      if (Math.abs(c.cx - x) <= gridPx && Math.abs(c.cy - y) <= gridPx) {
        hit = c
        break
      }
    }
    if (!hit) {
      hit = { ids: [], sumX: 0, sumY: 0, cx: x, cy: y, sumLat: 0, sumLng: 0 }
      building.push(hit)
    }
    hit.ids.push(p.id)
    hit.sumX += x
    hit.sumY += y
    hit.sumLat += p.lat
    hit.sumLng += p.lng
    hit.cx = hit.sumX / hit.ids.length
    hit.cy = hit.sumY / hit.ids.length
  }

  const clusters: Cluster[] = []
  const singles: number[] = []
  for (const c of building) {
    if (c.ids.length < 2) singles.push(c.ids[0])
    else clusters.push({ ids: c.ids, lat: c.sumLat / c.ids.length, lng: c.sumLng / c.ids.length })
  }
  singles.sort((a, b) => a - b)
  return { clusters, singles }
}
