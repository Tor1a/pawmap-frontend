import { describe, expect, it } from 'vitest'
import { ExtraFeeStatus, SizeAllowance } from '../../shared/api'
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

  // 명세: 장소 값과 같은 분류를 낸 근거 중 첫 근거 하나만 true, 장소 값이 UNKNOWN이면 모두 false.
  it.each(TEST_PLACES.map((p) => [p.name, p] as const))('%s: 크기·요금을 정한 근거는 값이 있을 때만 정확히 하나다', (_, place) => {
    const sizeDeciders = place.petPolicies.filter((policy) => policy.decidesSize).length
    const feeDeciders = place.petPolicies.filter((policy) => policy.decidesExtraFee).length
    expect(sizeDeciders).toBe(place.sizeAllowance === 'UNKNOWN' ? 0 : 1)
    expect(feeDeciders).toBe(place.extraFeeStatus === 'UNKNOWN' ? 0 : 1)
  })

  it('크기 다섯 값과 요금 세 값이 모두 들어 있다', () => {
    expect(new Set(TEST_PLACES.map((p) => p.sizeAllowance))).toEqual(new Set(Object.values(SizeAllowance)))
    expect(new Set(TEST_PLACES.map((p) => p.extraFeeStatus))).toEqual(new Set(Object.values(ExtraFeeStatus)))
  })
})
