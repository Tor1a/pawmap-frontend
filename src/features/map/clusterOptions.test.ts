import { describe, expect, it } from 'vitest'
import {
  CLUSTER_GRID_PX,
  MIN_CLUSTER_LEVEL,
  WCONG_PER_PX_AT_LEVEL3,
  clusterSize,
  clusterText,
  clusterTitle,
  pxScale,
} from './clusterOptions'

describe('묶기 상수', () => {
  it('Q1 확정값이다(레벨 4부터 묶음, 60px, 레벨 3에서 1px = 2.5)', () => {
    expect(MIN_CLUSTER_LEVEL).toBe(4)
    expect(CLUSTER_GRID_PX).toBe(60)
    expect(WCONG_PER_PX_AT_LEVEL3).toBe(2.5)
  })
})

describe('pxScale', () => {
  it.each([
    [1, 0.625],
    [2, 1.25],
    [3, 2.5],
    [4, 5],
    [5, 10],
    [6, 20],
    [7, 40],
    [8, 80],
    [9, 160],
    [10, 320],
    [11, 640],
    [12, 1280],
  ])('레벨 %i에서 1px은 %f', (level, expected) => {
    expect(pxScale(level)).toBe(expected)
  })

  it('레벨이 하나 오를 때마다 정확히 두 배다(1~12)', () => {
    for (let level = 1; level < 12; level++) expect(pxScale(level + 1)).toBe(pxScale(level) * 2)
  })
})

describe('clusterSize 경계(S 2~9 / M 10~99 / L 100~999 / XL 1,000~)', () => {
  it.each([
    [2, 's'],
    [9, 's'],
    [10, 'm'],
    [99, 'm'],
    [100, 'l'],
    [999, 'l'],
    [1000, 'xl'],
    [12345, 'xl'],
  ] as const)('%i곳은 %s', (n, size) => {
    expect(clusterSize(n)).toBe(size)
  })
})

describe('clusterText', () => {
  it.each([
    [2, '2'],
    [999, '999'],
    [1000, '1,000'],
    [9999, '9,999'],
    [10000, '1만+'],
    [19999, '1만+'],
    [25000, '2만+'],
  ])('%i곳은 "%s"', (n, text) => {
    expect(clusterText(n)).toBe(text)
  })
})

describe('clusterTitle', () => {
  it('평소에는 "눌러서 확대"를 붙이고 정확한 수를 쉼표로 쓴다', () => {
    expect(clusterTitle(2, false)).toBe('장소 2곳 · 눌러서 확대')
    expect(clusterTitle(12345, false)).toBe('장소 12,345곳 · 눌러서 확대')
  })

  it('제보 중에는 누를 수 없어 "눌러서 확대"를 뺀다', () => {
    expect(clusterTitle(2, true)).toBe('장소 2곳')
    expect(clusterTitle(12345, true)).toBe('장소 12,345곳')
  })
})
