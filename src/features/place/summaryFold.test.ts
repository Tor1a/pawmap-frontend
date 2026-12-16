import { describe, expect, it } from 'vitest'
import { decideFold } from './summaryFold'

describe('decideFold (확정 명세 1.3 접기, 2차 결정 2·3·6)', () => {
  it.each([
    [4, undefined],
    [5, 3],
    [12, 3],
  ])('조건 줄 하나: %i줄 → %s', (lines, expected) => {
    expect(decideFold({ sizeLines: 1, conditionLines: [lines] }).conditions).toEqual([expected])
  })

  it.each([
    [[1, 2], [undefined, undefined]],
    [[2, 1], [undefined, undefined]],
    [[1, 3], [1, 1]],
    [[2, 2], [1, 1]],
    [[8, 1], [1, 1]],
  ])('조건 줄 둘: %j → %j (합 4 이상이면 각 1줄)', (lines, expected) => {
    expect(decideFold({ sizeLines: 1, conditionLines: lines }).conditions).toEqual(expected)
  })

  it.each([
    [3, undefined],
    [4, 3],
    [9, 3],
  ])('크기 줄: %i줄 → %s', (lines, expected) => {
    expect(decideFold({ sizeLines: lines, conditionLines: [] }).size).toBe(expected)
  })

  it('조건 줄이 없으면 조건은 접지 않는다', () => {
    expect(decideFold({ sizeLines: 1, conditionLines: [] })).toEqual({ size: undefined, conditions: [] })
  })

  it('측정 전(0줄)에는 아무것도 접지 않는다', () => {
    expect(decideFold({ sizeLines: 0, conditionLines: [0, 0] })).toEqual({ size: undefined, conditions: [undefined, undefined] })
  })
})
