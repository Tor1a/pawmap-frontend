import { describe, expect, it } from 'vitest'
import { ExtraFeeStatus, PlaceCategory, SizeAllowance } from '../../shared/api'
import {
  categoryLabel,
  CATEGORY_CHIP_LABEL,
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  FILTER_ANNOUNCEMENT,
  FILTER_DESCRIPTION,
  FILTER_LABEL,
  EMPTY_RESULT_LABEL,
  WIDEN_ANNOUNCEMENT,
  LIST_MESSAGE,
  PET_POLICY_LIST_TITLE,
  SIZE_PREFIX,
  SUMMARY_LABEL,
  DEDICATED_BADGE,
  EXTRA_FEE_STATUS_LABEL,
  MFDS_BADGE,
  MFDS_NOTICE,
  MFDS_NOTICE_TITLE,
  SIZE_ALLOWANCE_LABEL,
} from './labels'

describe('categoryLabel', () => {
  it.each([
    ['CAFE', '카페'],
    ['TOURIST_SPOT', '관광지'],
    ['CULTURE', '문화시설'],
  ] as const)('등록된 카테고리는 한글로 보여준다: %s', (category, label) => {
    expect(categoryLabel(category)).toBe(label)
  })

  it('모든 업종 값에 문구가 있다', () => {
    for (const category of Object.values(PlaceCategory)) expect(CATEGORY_LABEL[category]).toBeTruthy()
  })

  // 백엔드가 명세보다 먼저 값을 늘려 보내는 경우를 대비한 런타임 방어.
  it.each(['HOSPITAL', 'constructor', '__proto__', 'toString'])('등록되지 않은 카테고리는 그대로 보여준다: %s', (category) => {
    expect(categoryLabel(category as PlaceCategory)).toBe(category)
  })
})

describe('크기·요금 문구', () => {
  it('모든 크기 값과 요금 값에 문구가 있다', () => {
    for (const value of Object.values(SizeAllowance)) expect(SIZE_ALLOWANCE_LABEL[value]).toBeTruthy()
    for (const value of Object.values(ExtraFeeStatus)) expect(EXTRA_FEE_STATUS_LABEL[value]).toBeTruthy()
  })

  // 반목표: 확인 안 됨을 가능·없음으로 읽히게 하지 않는다.
  it('확인 안 됨 문구에는 "가능"·"없음"이 없다', () => {
    expect(SIZE_ALLOWANCE_LABEL.UNKNOWN).not.toMatch(/가능|없음/)
    expect(EXTRA_FEE_STATUS_LABEL.UNKNOWN).not.toMatch(/가능|없음/)
  })

  it('조건 있음은 대형 가능과 다른 문구이고 "가능"을 품지 않는다', () => {
    expect(SIZE_ALLOWANCE_LABEL.CONDITIONAL).not.toBe(SIZE_ALLOWANCE_LABEL.LARGE_OK)
    expect(SIZE_ALLOWANCE_LABEL.CONDITIONAL).not.toMatch(/가능/)
  })

  it('요금 확인 안 됨과 추가 요금 없음은 다른 문구다', () => {
    expect(EXTRA_FEE_STATUS_LABEL.UNKNOWN).not.toBe(EXTRA_FEE_STATUS_LABEL.NONE)
  })

  // 카드는 요금 값 앞에 "요금"을 붙이지 않으므로 값 자체가 요금에 대한 것임을 밝혀야 한다.
  it('요금 값 문구는 모두 "요금"을 품는다', () => {
    for (const value of Object.values(ExtraFeeStatus)) expect(EXTRA_FEE_STATUS_LABEL[value]).toContain('요금')
  })
})

describe('배지·안내 문구', () => {
  // AC-4-2: 등록 표시가 실내 동반·크기 무제한으로 읽히지 않는다.
  it.each([MFDS_BADGE, MFDS_NOTICE_TITLE, MFDS_NOTICE])('식약처 문구에 실내·무제한·어디든이 없다: %s', (text) => {
    expect(text).not.toMatch(/실내|무제한|어디든/)
  })

  it('식약처 배지와 전용 배지는 다른 문구다', () => {
    expect(MFDS_BADGE).not.toBe(DEDICATED_BADGE)
  })
})

// 확정 명세 docs/design/explore-filters.md 3절 문구 표와 원문이 같은지 ID마다 대조한다(R-01·R-02는 App.tsx).
describe('문구 ID 대조', () => {
  it.each([
    ['F-01', CATEGORY_ORDER.map((c) => CATEGORY_CHIP_LABEL[c]).join(' / '), '카페 / 식당 / 숙소 / 공원 / 관광 / 문화'],
    ['F-02', FILTER_LABEL.categoryGroup, '업종, 하나만 고를 수 있어요'],
    ['F-03', [FILTER_LABEL.largeDogOk, FILTER_LABEL.noExtraFee, FILTER_LABEL.dedicatedOnly].join(' / '), '대형견 가능 / 추가 요금 없음 / 전용만 보기'],
    ['F-04', FILTER_LABEL.conditionGroup, '동반 조건'],
    ['F-05', FILTER_DESCRIPTION.largeDogOk, '25kg 이상 대형견이 들어갈 수 있는 곳만 보여요. 조건이 붙은 곳도 함께 보여요.'],
    ['F-06', FILTER_DESCRIPTION.noExtraFee, '반려동물 추가 요금이 없다고 확인된 곳만 보여요. 요금을 확인하지 못한 곳은 빠져요.'],
    ['F-07', FILTER_DESCRIPTION.dedicatedOnly, '반려동물 전용 장소만 보여요.'],
    ['F-08', FILTER_LABEL.reset, '필터 초기화'],
    ['F-10', FILTER_LABEL.resetWithCount(3), '켜진 필터 3개, 필터 초기화'],
    ['C-01', SIZE_PREFIX, '크기'],
    ['C-02', Object.values(SIZE_ALLOWANCE_LABEL).join(' / '), '소형까지 / 중형까지 / 대형 가능 / 조건 있음 / 확인 안 됨'],
    ['C-03', Object.values(EXTRA_FEE_STATUS_LABEL).join(' / '), '추가 요금 없음 / 추가 요금 있음 / 요금 확인 안 됨'],
    ['C-04', MFDS_BADGE, '식약처 등록 업소'],
    ['C-05', DEDICATED_BADGE, '반려동물 전용'],
    ['D-01', SUMMARY_LABEL.title, '동반 조건 요약'],
    ['D-02', [SUMMARY_LABEL.size, SUMMARY_LABEL.fee, SUMMARY_LABEL.conditions].join(' / '), '크기 / 요금 / 조건'],
    ['D-02a', [SUMMARY_LABEL.sizeConditions, SUMMARY_LABEL.feeConditions].join(' / '), '크기 조건 / 요금 조건'],
    ['D-03', SUMMARY_LABEL.original('X'), ' · 원문 “X”'],
    ['D-04', SUMMARY_LABEL.noSizeText, ' · 출처에 크기 정보가 없어요'],
    ['D-05', SUMMARY_LABEL.noFeeText, ' · 출처에 요금 정보가 없어요'],
    ['D-06', [SUMMARY_LABEL.source('S'), SUMMARY_LABEL.verifiedOn('2026-01-01')].join(' / '), '출처: S / 2026-01-01 기준'],
    ['D-07', [SUMMARY_LABEL.sizeSource('S'), SUMMARY_LABEL.feeSource('S')].join(' / '), '크기 출처: S / 요금 출처: S'],
    ['D-08', SUMMARY_LABEL.sizeScale, '크기 기준: 소형 10kg 이하 · 중형 11~24kg · 대형 25kg 이상'],
    ['D-09 종류', MFDS_NOTICE_TITLE, '식약처 등록 업소 안내'],
    ['D-09 본문', MFDS_NOTICE, '식약처에 반려동물 동반출입 업소로 등록된 음식점이에요. 예방접종을 하지 않은 반려동물은 출입이 제한돼요. 업소마다 동물 종류나 크기를 제한할 수 있으니 입구 안내를 확인해 주세요.'],
    ['D-10', PET_POLICY_LIST_TITLE, '출처별 동반 근거'],
    ['D-11', SUMMARY_LABEL.expand, '조건 전체 보기'],
    ['D-12', SUMMARY_LABEL.collapse, '조건 접기'],
    ['L-01', LIST_MESSAGE.loadingFiltered, '조건에 맞는 장소를 찾는 중…'],
    ['L-01a', LIST_MESSAGE.loading, '주변 장소를 찾는 중…'],
    ['L-02', LIST_MESSAGE.error, '장소를 불러오지 못했어요.'],
    ['L-02a', LIST_MESSAGE.errorFilteredHint, '켠 필터는 그대로 있어요. 잠시 뒤 다시 시도해 주세요.'],
    ['L-02b', LIST_MESSAGE.errorHint, '잠시 뒤 다시 시도해 주세요.'],
    ['L-03', LIST_MESSAGE.retry, '다시 시도'],
    ['L-04', LIST_MESSAGE.emptyFiltered, '조건에 맞는 장소가 없어요.'],
    ['L-04a', LIST_MESSAGE.emptyFilteredHint, '지금 보는 지역에는 켠 필터를 모두 만족하는 곳이 없어요. 필터를 줄이거나 지도를 옮겨 보세요.'],
    ['L-04b', LIST_MESSAGE.emptyFilteredClampedHint(50), '지도 중심 50km 안에는 켠 필터를 모두 만족하는 곳이 없어요. 필터를 줄이거나 지도를 옮겨 보세요.'],
    ['L-04c', FILTER_LABEL.reset, '필터 초기화'],
    ['L-05 제목', LIST_MESSAGE.emptyNearbyTitle, '이 근처에는 조건에 맞는 장소가 없어요.'],
    ['L-05 설명', LIST_MESSAGE.emptyNearbyHint, '지도를 옮겨 보세요.'],
    ['E-2', LIST_MESSAGE.emptyFilteredLead, '지금 보는 지역에는 켠 필터를 모두 만족하는 곳이 없어요.'],
    ['E-2 상한', LIST_MESSAGE.emptyFilteredClampedLead(50), '지도 중심 50km 안에는 켠 필터를 모두 만족하는 곳이 없어요.'],
    ['E-3', EMPTY_RESULT_LABEL.relaxHeading, '하나만 끄면 볼 수 있어요'],
    ['E-4', `${EMPTY_RESULT_LABEL.relax('대형견 가능')} · 5곳`, '‘대형견 가능’ 끄기 · 5곳'],
    ['E-4 읽는 이름', EMPTY_RESULT_LABEL.relaxName('대형견 가능', 5), '대형견 가능 끄기, 5곳'],
    ['E-4 읽는 이름(조회 중)', EMPTY_RESULT_LABEL.relaxNamePending('대형견 가능'), '대형견 가능 끄기'],
    ['E-5', EMPTY_RESULT_LABEL.widen, '지도 넓게 보기'],
    ['W 앞말', WIDEN_ANNOUNCEMENT.lead, '지도를 넓혔어요.'],
    ['W-3 끝', WIDEN_ANNOUNCEMENT.limit, '더 넓게는 찾을 수 없어요.'],
    ['L-06', FILTER_ANNOUNCEMENT.reset, '필터를 모두 껐어요.'],
    ['L-07', FILTER_ANNOUNCEMENT.filtered(7), '조건에 맞는 장소 7곳'],
    ['L-07a', FILTER_ANNOUNCEMENT.all(35), '장소 35곳'],
    ['L-04 재사용', FILTER_ANNOUNCEMENT.none, '조건에 맞는 장소가 없어요.'],
  ])('%s', (_, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it('업종 칩 이름은 카드 이름과 따로이고 관광·문화만 다르다', () => {
    const differs = CATEGORY_ORDER.filter((c) => CATEGORY_CHIP_LABEL[c] !== CATEGORY_LABEL[c])
    expect(differs).toEqual(['TOURIST_SPOT', 'CULTURE'])
  })
})
