import { describe, expect, it } from 'vitest'
import { categoryLabel } from './labels'

describe('categoryLabel', () => {
  it.each([
    ['CAFE', '카페'],
    ['TOURIST_SPOT', '관광지'],
    ['CULTURE', '문화시설'],
  ])('등록된 카테고리는 한글로 보여준다: %s', (category, label) => {
    expect(categoryLabel(category)).toBe(label)
  })

  it.each(['HOSPITAL', 'constructor', '__proto__', 'toString'])('등록되지 않은 카테고리는 그대로 보여준다: %s', (category) => {
    expect(categoryLabel(category)).toBe(category)
  })
})
