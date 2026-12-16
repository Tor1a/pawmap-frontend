/** 화면 읽기 도구에 숨긴 글자(aria-hidden, 예: 값 앞 기호 ✓·※)를 뺀 글자. */
export function visibleText(el: Element | null | undefined): string | undefined {
  if (!el) return undefined
  const clone = el.cloneNode(true) as Element
  clone.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove())
  return clone.textContent ?? undefined
}
