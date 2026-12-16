import { describe, expect, it } from 'vitest'
import { REPORT_REASONS, validateReport } from './reportValues'

const PLACE = { type: 'PLACE' as const, id: 7 }
const REVIEW = { type: 'REVIEW' as const, id: 3 }

describe('REPORT_REASONS', () => {
  it('대상별 사유 4종 (AC-F-R-4-1·2)', () => {
    expect(REPORT_REASONS.PLACE).toEqual(['NOT_EXIST', 'PETS_NOT_ALLOWED', 'DUPLICATE', 'OTHER'])
    expect(REPORT_REASONS.REVIEW).toEqual(['ABUSIVE', 'ADVERTISEMENT', 'UNRELATED', 'OTHER'])
  })
})

describe('validateReport', () => {
  it('사유만 고르면 메모 없이 보낸다 (AC-F-R-4-3)', () => {
    expect(validateReport(PLACE, 'NOT_EXIST', '')).toEqual({ ok: true, request: { targetType: 'PLACE', targetId: 7, reason: 'NOT_EXIST' } })
  })

  it('메모의 앞뒤 공백을 지우고 연속 공백을 하나로 줄인다. 공백뿐이면 memo가 없다 (AC-F-R-4-4)', () => {
    expect(validateReport(REVIEW, 'ADVERTISEMENT', '  링크   광고예요 ')).toMatchObject({ ok: true, request: { memo: '링크 광고예요' } })
    const blank = validateReport(REVIEW, 'ADVERTISEMENT', '   \n ')
    expect(blank).toEqual({ ok: true, request: { targetType: 'REVIEW', targetId: 3, reason: 'ADVERTISEMENT' } })
  })

  it('정리 후 정확히 200자는 통과, 201자는 막는다 (AC-F-R-4-5, AC-F-R-5-2)', () => {
    expect(validateReport(PLACE, 'OTHER', ` ${'가'.repeat(200)}  `)).toMatchObject({ ok: true })
    expect(validateReport(PLACE, 'OTHER', '가'.repeat(201))).toEqual({ ok: false, errors: { memo: '메모는 200자까지 쓸 수 있어요.' } })
  })

  it('사유가 없으면 막는다 (AC-F-R-5-1)', () => {
    expect(validateReport(PLACE, null, '')).toEqual({ ok: false, errors: { reason: '신고 사유를 골라 주세요.' } })
  })

  it('대상과 맞지 않는 사유는 고르지 않은 것으로 본다', () => {
    expect(validateReport(PLACE, 'ADVERTISEMENT', '')).toEqual({ ok: false, errors: { reason: '신고 사유를 골라 주세요.' } })
  })

  it('둘 다 틀리면 둘 다 돌려준다 (R-03)', () => {
    expect(validateReport(REVIEW, null, '가'.repeat(201))).toEqual({
      ok: false,
      errors: { reason: '신고 사유를 골라 주세요.', memo: '메모는 200자까지 쓸 수 있어요.' },
    })
  })
})
