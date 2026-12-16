import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { decideFold, type FoldInput } from './summaryFold'

/** components.md 12절 2.5: 줄 높이 20px. CSS 계산값이 있으면 그것을 쓴다. */
const DEFAULT_LINE_HEIGHT = 20

function lineCount(el: HTMLElement | null): number {
  if (!el) return 0
  const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight) || DEFAULT_LINE_HEIGHT
  // 접힌 상태(overflow: hidden)에서도 scrollHeight는 전체 내용 높이다.
  return Math.round(el.scrollHeight / lineHeight)
}

const sameInput = (a: FoldInput, b: FoldInput) =>
  a.sizeLines === b.sizeLines &&
  a.conditionLines.length === b.conditionLines.length &&
  a.conditionLines.every((n, i) => n === b.conditionLines[i])

/**
 * 상세 요약의 크기 줄·조건 줄을 그려진 높이로 재고 접기 판정(summaryFold)을 돌려준다.
 * 요약 상자 폭이 바뀌거나 웹 글꼴이 늦게 적용되면 다시 잰다. 펼침 상태는 이 훅을 쓰는 컴포넌트가 살아 있는 동안만 유지한다.
 */
export function useSummaryFold() {
  const boxRef = useRef<HTMLElement>(null)
  const sizeRef = useRef<HTMLElement>(null)
  const conditionRef0 = useRef<HTMLElement>(null)
  const conditionRef1 = useRef<HTMLElement>(null)
  const [input, setInput] = useState<FoldInput>({ sizeLines: 0, conditionLines: [] })
  const [expanded, setExpanded] = useState(false)

  const measure = useCallback(() => {
    const conditions = [conditionRef0.current, conditionRef1.current].filter((el): el is HTMLElement => el !== null)
    const next = { sizeLines: lineCount(sizeRef.current), conditionLines: conditions.map(lineCount) }
    setInput((prev) => (sameInput(prev, next) ? prev : next))
  }, [])

  // 내용이 바뀐 렌더마다 잰다(같은 값이면 상태를 바꾸지 않는다).
  useLayoutEffect(measure)

  useEffect(() => {
    if (!boxRef.current) return
    const observer = new ResizeObserver(measure)
    observer.observe(boxRef.current)
    let active = true
    void document.fonts?.ready.then(() => {
      if (active) measure()
    })
    return () => {
      active = false
      observer.disconnect()
    }
  }, [measure])

  return {
    boxRef,
    sizeRef,
    conditionRefs: [conditionRef0, conditionRef1] as const,
    decision: decideFold(input),
    expanded,
    toggle: () => setExpanded((v) => !v),
  }
}
