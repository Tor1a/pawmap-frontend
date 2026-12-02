import { describe, expect, it } from 'vitest'
import { categoryLabel } from './labels'

describe('categoryLabel', () => {
  it('등록된 카테고리는 한글로 보여준다', () => {
    expect(categoryLabel('CAFE')).toBe('카페')
  })

  it.each(['HOSPITAL', 'constructor', '__proto__', 'toString'])('등록되지 않은 카테고리는 그대로 보여준다: %s', (category) => {
    expect(categoryLabel(category)).toBe(category)
  })
})
