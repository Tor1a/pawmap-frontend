import { describe, expect, it } from 'vitest'
import { fitsReportLimits, hasReportInput, parseReportPayload, toReportPayload, type ReportSnapshot } from './reportDraft'

// U-rep: 로그인 왕복 신고 초안 본문(설계안 1.2절, AC-F-R-13-20·22, P-R-20).

const PLACE: ReportSnapshot = { targetType: 'PLACE', targetId: 7, placeId: 7, reason: 'PETS_NOT_ALLOWED', memo: '  메모  ' }
const REVIEW: ReportSnapshot = { targetType: 'REVIEW', targetId: 31, placeId: 7, reason: 'ADVERTISEMENT', memo: '', pages: 2 }

describe('toReportPayload', () => {
  it('장소는 다섯 키만, 리뷰는 pages를 더한 여섯 키만 둔다. 메모는 원문 그대로 (AC-F-R-13-20)', () => {
    expect(Object.keys(toReportPayload(PLACE)).sort()).toEqual(['memo', 'placeId', 'reason', 'targetId', 'targetType'])
    expect(toReportPayload(PLACE).memo).toBe('  메모  ')
    expect(Object.keys(toReportPayload(REVIEW)).sort()).toEqual(['memo', 'pages', 'placeId', 'reason', 'targetId', 'targetType'])
  })

  it('스냅숏 객체에 다른 값이 붙어 있어도 따라가지 않는다(펼쳐 넣지 않음)', () => {
    const polluted = { ...PLACE, nickname: '닉네임', placeName: '장소 이름', accessToken: 't' } as ReportSnapshot
    const json = JSON.stringify(toReportPayload(polluted))
    expect(json).not.toContain('닉네임')
    expect(json).not.toContain('장소 이름')
    expect(json).not.toContain('accessToken')
  })

  it('저장한 값은 그대로 되살아난다(왕복)', () => {
    expect(parseReportPayload(JSON.parse(JSON.stringify(toReportPayload(PLACE))))).toEqual(PLACE)
    expect(parseReportPayload(JSON.parse(JSON.stringify(toReportPayload(REVIEW))))).toEqual(REVIEW)
  })
})

describe('hasReportInput / fitsReportLimits', () => {
  it.each([
    [{ reason: 'OTHER', memo: '' }, true],
    [{ reason: null, memo: ' 메모 ' }, true],
    [{ reason: null, memo: '' }, false],
    [{ reason: null, memo: ' \t\n　' }, false],
  ] as const)('%o → %s (P-R-20, 설계 Q4)', (input, expected) => {
    expect(hasReportInput(input)).toBe(expected)
  })

  it('메모는 공백을 정리한 200자까지 (Q3)', () => {
    expect(fitsReportLimits({ memo: '가'.repeat(200) })).toBe(true)
    expect(fitsReportLimits({ memo: `  ${'가'.repeat(100)}    ${'나'.repeat(99)}  ` })).toBe(true)
    expect(fitsReportLimits({ memo: '가'.repeat(201) })).toBe(false)
  })
})

describe('parseReportPayload 형식 오류 (AC-F-R-13-22)', () => {
  const place = toReportPayload(PLACE) as Record<string, unknown>
  const review = toReportPayload(REVIEW) as Record<string, unknown>
  it.each([
    ['객체가 아님', 'x'],
    ['배열', []],
    ['null', null],
    ['targetType 알 수 없음', { ...place, targetType: 'USER' }],
    ['targetId 0', { ...place, targetId: 0, placeId: 0 }],
    ['targetId 음수', { ...review, targetId: -1 }],
    ['targetId 소수', { ...review, targetId: 1.5 }],
    ['targetId 문자열', { ...review, targetId: '31' }],
    ['placeId 없음', { ...review, placeId: undefined }],
    ['장소 신고인데 targetId ≠ placeId', { ...place, targetId: 8 }],
    ['장소 신고에 pages', { ...place, pages: 1 }],
    ['대상과 맞지 않는 사유(장소에 ABUSIVE)', { ...place, reason: 'ABUSIVE' }],
    ['대상과 맞지 않는 사유(리뷰에 NOT_EXIST)', { ...review, reason: 'NOT_EXIST' }],
    ['사유 알 수 없음', { ...place, reason: 'SPAM' }],
    ['memo 숫자', { ...place, memo: 3 }],
    ['memo 없음', { ...place, memo: undefined }],
    ['memo 201자', { ...place, memo: '가'.repeat(201) }],
    ['REVIEW인데 pages 0', { ...review, pages: 0 }],
    ['REVIEW인데 pages 1.5', { ...review, pages: 1.5 }],
    ['REVIEW인데 pages 없음', { ...review, pages: undefined }],
  ])('%s → null', (_label, raw) => {
    expect(parseReportPayload(JSON.parse(JSON.stringify(raw ?? null)))).toBeNull()
  })

  it('사유가 null이어도(메모만) 형식은 맞다 (AC-F-R-13-5)', () => {
    expect(parseReportPayload({ ...place, reason: null })).toEqual({ ...PLACE, reason: null })
  })

  it('되살린 값에 저장값의 다른 키가 따라오지 않는다', () => {
    expect(parseReportPayload({ ...review, nickname: 'x' })).toEqual(REVIEW)
  })
})

// ════════════════════════════════════════════════════════════════════
// fe-associate 구역(#4): 형식 오류 행렬 보강과 경계 (AC-F-R-13-5·20·22, P-R-20)
// ════════════════════════════════════════════════════════════════════

describe('fe-associate: parseReportPayload 경계', () => {
  const place = toReportPayload(PLACE) as Record<string, unknown>
  const review = toReportPayload(REVIEW) as Record<string, unknown>

  it.each([
    ['장소: 허용 사유 NOT_EXIST', { ...place, reason: 'NOT_EXIST' }],
    ['장소: 허용 사유 DUPLICATE', { ...place, reason: 'DUPLICATE' }],
    ['장소: 허용 사유 OTHER', { ...place, reason: 'OTHER' }],
    ['리뷰: 허용 사유 ABUSIVE', { ...review, reason: 'ABUSIVE' }],
    ['리뷰: 허용 사유 UNRELATED', { ...review, reason: 'UNRELATED' }],
    ['리뷰: 허용 사유 OTHER', { ...review, reason: 'OTHER' }],
    ['리뷰: 사유 null(메모만)', { ...review, reason: null }],
    ['메모 정확히 200자', { ...place, memo: '가'.repeat(200) }],
    ['메모 앞뒤·연속 공백을 정리하면 200자', { ...place, memo: `   ${'가'.repeat(100)}    ${'나'.repeat(99)}   ` }],
    ['리뷰: 장소 id와 대상 id가 달라도 된다', { ...review, targetId: 31, placeId: 7 }],
    ['리뷰: pages가 큰 양의 정수', { ...review, pages: 50 }],
  ])('%s → 되살린다', (_label, raw) => {
    expect(parseReportPayload(JSON.parse(JSON.stringify(raw)))).not.toBeNull()
  })

  it.each([
    ['targetType 소문자', { ...place, targetType: 'place' }],
    ['targetType 없음', { ...place, targetType: undefined }],
    ['targetType 숫자', { ...place, targetType: 1 }],
    ['장소: placeId 문자열', { ...place, placeId: '7' }],
    ['리뷰: placeId 0', { ...review, placeId: 0 }],
    ['리뷰: placeId 음수', { ...review, placeId: -7 }],
    ['리뷰: placeId 소수', { ...review, placeId: 7.5 }],
    ['리뷰: targetId 0', { ...review, targetId: 0 }],
    ['리뷰: targetId null', { ...review, targetId: null }],
    ['장소: targetId 문자열', { ...place, targetId: '7' }],
    ['사유 빈 문자열', { ...place, reason: '' }],
    ['사유 소문자', { ...place, reason: 'other' }],
    ['사유 숫자', { ...review, reason: 1 }],
    ['사유 없음(undefined, null과 다르다)', { ...place, reason: undefined }],
    ['리뷰: 장소 사유(NOT_EXIST)', { ...review, reason: 'NOT_EXIST' }],
    ['장소: 리뷰 사유(ADVERTISEMENT)', { ...place, reason: 'ADVERTISEMENT' }],
    ['memo null', { ...place, memo: null }],
    ['memo 배열', { ...place, memo: ['a'] }],
    ['memo 공백 정리 뒤 201자', { ...place, memo: `  ${'가'.repeat(101)}   ${'나'.repeat(99)}  ` }],
    ['리뷰: pages 문자열', { ...review, pages: '2' }],
    ['리뷰: pages 음수', { ...review, pages: -1 }],
    ['리뷰: pages null', { ...review, pages: null }],
    ['장소: pages가 undefined로라도 키가 있음', { ...place, pages: undefined }],
  ])('%s → null', (_label, raw) => {
    // JSON을 거치면 undefined 값 키가 사라진다. 저장소에서 꺼낸 값과 같게 만들지 않고 객체 그대로 검사한다.
    expect(parseReportPayload(raw)).toBeNull()
  })

  it('JSON 왕복으로 NaN·Infinity가 null이 된 pages도 거른다', () => {
    expect(parseReportPayload(JSON.parse(JSON.stringify({ ...review, pages: Number.NaN })))).toBeNull()
    expect(parseReportPayload(JSON.parse(JSON.stringify({ ...review, targetId: Number.POSITIVE_INFINITY })))).toBeNull()
  })
})

describe('fe-associate: 저장·되살림 값 (AC-F-R-13-5·20)', () => {
  it('toReportPayload는 사유 null·빈 메모도 키를 그대로 둔다', () => {
    const payload = toReportPayload({ ...PLACE, reason: null, memo: '메모만' })
    expect(payload).toEqual({ targetType: 'PLACE', targetId: 7, placeId: 7, reason: null, memo: '메모만' })
    expect(Object.keys(payload).sort()).toEqual(['memo', 'placeId', 'reason', 'targetId', 'targetType'])
  })

  it('장소 신고 스냅숏에 pages가 붙어 있어도 저장 본문에는 넣지 않는다', () => {
    const payload = toReportPayload({ ...PLACE, pages: 3 })
    expect('pages' in payload).toBe(false)
    expect(parseReportPayload(JSON.parse(JSON.stringify(payload)))).toEqual(PLACE)
  })

  it('리뷰 신고 스냅숏에 pages가 없으면 저장 본문의 pages는 undefined라 되살릴 때 거른다', () => {
    const { pages: _pages, ...withoutPages } = REVIEW
    const payload = toReportPayload(withoutPages as ReportSnapshot)
    expect(parseReportPayload(JSON.parse(JSON.stringify(payload)))).toBeNull()
  })

  it('메모는 정리하지 않은 원문 그대로 왕복한다(보낼 때 정리)', () => {
    const memo = '  앞뒤   공백\n줄바꿈  '
    const back = parseReportPayload(JSON.parse(JSON.stringify(toReportPayload({ ...PLACE, memo }))))
    expect(back?.memo).toBe(memo)
  })
})

describe('fe-associate: hasReportInput / fitsReportLimits 경계 (P-R-20, Q3·Q4)', () => {
  it.each([
    [{ reason: 'ADVERTISEMENT', memo: '' }, true],
    [{ reason: null, memo: '가' }, true],
    [{ reason: null, memo: ' ' }, false],
  ] as const)('%o → %s', (input, expected) => {
    // 줄바꿈 없는 공백(u00a0)은 normalizeSpaces가 공백으로 보는지 현재 동작을 고정한다.
    expect(hasReportInput(input)).toBe(expected)
  })

  it('한도는 글자 수로 센다: 200자는 맞고 201자는 넘는다. 공백만 길어도 한도에 들지 않는다', () => {
    expect(fitsReportLimits({ memo: '가'.repeat(201) })).toBe(false)
    expect(fitsReportLimits({ memo: ` ${' '.repeat(500)} ${'가'.repeat(200)}  ` })).toBe(true)
    expect(fitsReportLimits({ memo: '' })).toBe(true)
  })
})
