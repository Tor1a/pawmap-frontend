import type { PetPolicy, Place } from '../../shared/api'

// 화면 표시용으로 근거를 찾기만 한다. 원문을 해석하거나 값을 다시 정하지 않는다(값은 백엔드가 정한다).
// 필터 판단에는 쓰지 않는다(필터 조건식은 usePlaces.ts의 matchesPlaceFilters 한 곳).

/** 장소의 sizeAllowance를 정한 근거. 값이 확인 안 됨이면 없다. */
export const sizeBasis = (place: Place): PetPolicy | undefined => place.petPolicies.find((p) => p.decidesSize)

/** 장소의 extraFeeStatus를 정한 근거. 값이 확인 안 됨이면 없다. */
export const feeBasis = (place: Place): PetPolicy | undefined => place.petPolicies.find((p) => p.decidesExtraFee)

/** 식약처 동반출입 음식점 출처의 근거가 하나라도 있는지. */
export const isMfdsRegistered = (place: Place): boolean => place.petPolicies.some((p) => p.source === 'MFDS')

// 요약에 보일 근거(확정 명세 1.3 "근거 고르기", 2차 결정 5). 값을 다시 정하지 않는다(값은 sizeAllowance·extraFeeStatus 그대로).
// petPolicies는 명세상 verifiedOn 최신순이라 find의 첫 결과가 가장 최근 근거다.

/** 크기 줄 근거: 크기 값을 정한 근거 → sizeLimit이 있는 가장 최근 근거 → 요금 값을 정한 근거 → 첫 근거. */
export const sizeShownBasis = (place: Place): PetPolicy | undefined =>
  sizeBasis(place) ?? place.petPolicies.find((p) => p.sizeLimit) ?? feeBasis(place) ?? place.petPolicies[0]

/** 요금 줄 근거: 요금 값을 정한 근거 → extraFee가 있는 가장 최근 근거 → 크기 값을 정한 근거 → 첫 근거. */
export const feeShownBasis = (place: Place): PetPolicy | undefined =>
  feeBasis(place) ?? place.petPolicies.find((p) => p.extraFee) ?? sizeBasis(place) ?? place.petPolicies[0]
