// 상세 요약 접기 규칙(확정 명세 1.3 "접기", components.md 12절 2.5, 2차 결정 2·3·6). 값은 이곳에만 둔다.
// 줄 수는 그려진 높이로 잰 값(useSummaryFold)을 받는다. 이 파일은 판정만 한다.

export const FOLD_RULE = {
  /** 조건 줄이 하나일 때: 이 줄 수를 넘으면 접는다(T). */
  conditionThreshold: 4,
  /** 조건 줄이 하나일 때 접은 뒤 보이는 줄 수(N). */
  conditionLines: 3,
  /** 조건 줄이 둘일 때: 합이 이 줄 수를 넘으면 접는다(합 4 이상). */
  pairThreshold: 3,
  /** 조건 줄이 둘일 때 접은 뒤 각 줄 수. */
  pairLines: 1,
  /** 크기 줄(값 + 원문): 이 줄 수를 넘으면 접는다. */
  sizeThreshold: 3,
  /** 크기 줄을 접은 뒤 보이는 줄 수. */
  sizeLines: 3,
} as const

export type FoldInput = {
  /** 크기 줄의 자연 줄 수 */
  sizeLines: number
  /** 조건 줄(하나 또는 둘)의 자연 줄 수 */
  conditionLines: number[]
}

export type FoldDecision = {
  /** 접으면 보일 줄 수, 접지 않으면 undefined */
  size: number | undefined
  conditions: (number | undefined)[]
}

export function decideFold({ sizeLines, conditionLines }: FoldInput): FoldDecision {
  const size = sizeLines > FOLD_RULE.sizeThreshold ? FOLD_RULE.sizeLines : undefined
  if (conditionLines.length >= 2) {
    const total = conditionLines.reduce((sum, n) => sum + n, 0)
    const folded = total > FOLD_RULE.pairThreshold
    return { size, conditions: conditionLines.map(() => (folded ? FOLD_RULE.pairLines : undefined)) }
  }
  return {
    size,
    conditions: conditionLines.map((n) => (n > FOLD_RULE.conditionThreshold ? FOLD_RULE.conditionLines : undefined)),
  }
}

export const isFolded = (d: FoldDecision) => d.size !== undefined || d.conditions.some((n) => n !== undefined)
