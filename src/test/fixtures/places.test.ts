import { describe, expect, it } from 'vitest'
import { TEST_PLACES } from './places'

describe('테스트 장소 데이터', () => {
  it.each(TEST_PLACES.map((p) => [p.name, p] as const))('%s: allowedPets는 petPolicies의 allowedPets 합집합이다', (_, place) => {
    const union = new Set(place.petPolicies.flatMap((policy) => policy.allowedPets))
    expect(new Set(place.allowedPets)).toEqual(union)
  })

  it.each(TEST_PLACES.map((p) => [p.name, p] as const))('%s: petPolicies는 verifiedOn 최신순이다', (_, place) => {
    const dates = place.petPolicies.map((policy) => policy.verifiedOn)
    expect(dates).toEqual([...dates].sort().reverse())
  })
})
