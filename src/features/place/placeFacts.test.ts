import { describe, expect, it } from 'vitest'
import type { Place } from '../../shared/api'
import { kcisa, kto, mfds, PLACE_DEFAULTS, TEST_PLACES } from '../../test/fixtures/places'
import { feeBasis, feeShownBasis, isMfdsRegistered, sizeBasis, sizeShownBasis } from './placeFacts'

const byId = (id: number) => TEST_PLACES.find((p) => p.id === id)!

const BASE: Place = {
  id: 900, name: '테스트 장소', category: 'CAFE', lat: 37.5, lng: 127.0,
  allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, petPolicies: [],
}

describe('sizeBasis / feeBasis', () => {
  it('크기·요금을 정한 근거가 두 번째여도 그 근거를 고른다', () => {
    const place = byId(14)
    expect(sizeBasis(place)).toBe(place.petPolicies[1])
    expect(feeBasis(place)).toBe(place.petPolicies[0])
  })

  it('같은 근거가 크기와 요금을 모두 정하면 같은 근거를 돌려준다', () => {
    const place = byId(24)
    expect(sizeBasis(place)).toBe(place.petPolicies[0])
    expect(feeBasis(place)).toBe(sizeBasis(place))
  })

  it('값이 확인 안 됨이면 정한 근거가 없다', () => {
    const place = byId(2)
    expect(place.sizeAllowance).toBe('UNKNOWN')
    expect(sizeBasis(place)).toBeUndefined()
    expect(feeBasis(place)).toBeUndefined()
  })
})

describe('isMfdsRegistered', () => {
  it('식약처 근거가 하나라도 있으면 참이다(첫 근거가 아니어도)', () => {
    expect(isMfdsRegistered(byId(3))).toBe(true)
    expect(isMfdsRegistered({ ...BASE, petPolicies: [mfds({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-01-01' })] })).toBe(true)
  })

  it('식약처 근거가 없으면 거짓이다', () => {
    expect(isMfdsRegistered(BASE)).toBe(false)
    expect(
      isMfdsRegistered({
        ...BASE,
        petPolicies: [
          kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-01-01' }),
          kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2025-01-01' }),
        ],
      }),
    ).toBe(false)
  })
})

describe('sizeShownBasis / feeShownBasis (요약에 보일 근거)', () => {
  const a = kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-05-01' })
  const withSize = kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], sizeLimit: '테스트 원문', verifiedOn: '2026-04-01' })
  const olderSize = kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], sizeLimit: '테스트 옛 원문', verifiedOn: '2025-01-01' })
  const withFee = kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], extraFee: '테스트 요금', verifiedOn: '2026-03-01' })

  it('1단계: 값을 정한 근거', () => {
    const place = byId(14)
    expect(sizeShownBasis(place)).toBe(sizeBasis(place))
    expect(feeShownBasis(place)).toBe(feeBasis(place))
  })

  it('2단계: 값이 확인 안 됨이면 항목 원문이 있는 가장 최근 근거', () => {
    const place: Place = { ...BASE, petPolicies: [a, withSize, olderSize, withFee] }
    expect(sizeShownBasis(place)).toBe(withSize)
    expect(feeShownBasis(place)).toBe(withFee)
  })

  it('3단계: 항목 원문이 어디에도 없으면 상대 항목 값을 정한 근거', () => {
    const decider = kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], extraFee: '테스트 없음', verifiedOn: '2026-04-01', decidesExtraFee: true })
    const place: Place = { ...BASE, extraFeeStatus: 'NONE', petPolicies: [a, decider] }
    expect(sizeShownBasis(place)).toBe(decider)

    const sizeDecider = kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], sizeLimit: '테스트 소형', verifiedOn: '2026-04-01', decidesSize: true })
    const place2: Place = { ...BASE, sizeAllowance: 'UP_TO_SMALL', petPolicies: [a, sizeDecider] }
    expect(feeShownBasis(place2)).toBe(sizeDecider)
  })

  it('4단계: 그것도 없으면 첫 근거', () => {
    const place: Place = { ...BASE, petPolicies: [a, kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2025-01-01' })] }
    expect(sizeShownBasis(place)).toBe(a)
    expect(feeShownBasis(place)).toBe(a)
  })

  it('근거가 없으면 없다', () => {
    expect(sizeShownBasis(BASE)).toBeUndefined()
    expect(feeShownBasis(BASE)).toBeUndefined()
  })
})
