import { onTestFinished, vi } from 'vitest'

/**
 * jsdom에는 scrollIntoView가 없다. 테스트 동안만 스파이로 채우고 끝나면 지운다.
 * 어느 요소에서 불렸는지는 mock.contexts로 본다.
 */
export function spyScrollIntoView() {
  const scrollIntoView = vi.fn()
  Element.prototype.scrollIntoView = scrollIntoView
  onTestFinished(() => {
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })
  return scrollIntoView
}
