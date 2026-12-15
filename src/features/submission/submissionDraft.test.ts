import { describe, expect, it } from 'vitest'
import { EMPTY_DRAFT, type SubmissionSnapshot } from './submissionFlow'
import { SUBMISSION_CATEGORIES } from './submissionValues'
import { fitsSubmissionLimits, parseSubmissionPayload, toSubmissionPayload, type SubmissionDraftPayload } from './submissionDraft'

// U-sub: 제보 초안 본문의 직렬화와 형식 검사(설계안 1.2절 제보 payload, P-S-35, AC-F-S-23-15·20).

const REVIEW = { pets: ['DOG', 'CAT'], sizes: ['SMALL'], visitedArea: 'PARTIAL', revisit: true, comment: '  조용한  카페  ' } as const

const SNAPSHOT: SubmissionSnapshot = {
  stage: 'nearby',
  point: { lat: 37.5665, lng: 126.978 },
  draft: { name: '  새 카페 ', category: 'CAFE', review: { ...REVIEW, pets: [...REVIEW.pets], sizes: [...REVIEW.sizes] } },
}

const VALID: SubmissionDraftPayload = toSubmissionPayload(SNAPSHOT)

/** JSON을 한 번 거친 값(저장소에서 읽은 값과 같은 모양) */
const viaJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

describe('toSubmissionPayload — 두는 값만 고른다 (AC-F-S-23-15)', () => {
  it('키 목록이 stage·lat·lng·name·category·review이고, review는 다섯 항목뿐이다. 값은 원문 그대로다(Q4)', () => {
    expect(Object.keys(VALID).sort()).toEqual(['category', 'lat', 'lng', 'name', 'review', 'stage'])
    expect(Object.keys(VALID.review).sort()).toEqual(['comment', 'pets', 'revisit', 'sizes', 'visitedArea'])
    expect(VALID).toEqual({
      stage: 'nearby',
      lat: 37.5665,
      lng: 126.978,
      name: '  새 카페 ',
      category: 'CAFE',
      review: { pets: ['DOG', 'CAT'], sizes: ['SMALL'], visitedArea: 'PARTIAL', revisit: true, comment: '  조용한  카페  ' },
    })
  })

  it('초안 객체에 다른 값이 붙어 있어도 따라 들어가지 않는다(펼쳐 넣지 않음)', () => {
    const leaky = {
      ...SNAPSHOT,
      candidates: [{ id: 1 }],
      draft: { ...SNAPSHOT.draft, accessToken: 'secret', nickname: '목업 회원', review: { ...SNAPSHOT.draft.review, author: 'x' } },
    } as unknown as SubmissionSnapshot
    const text = JSON.stringify(toSubmissionPayload(leaky))
    expect(text).not.toMatch(/secret|목업 회원|candidates|author|nickname|accessToken/)
  })

  it('배열은 복사한다(저장 뒤 화면 상태가 바뀌어도 저장값이 따라 바뀌지 않는다)', () => {
    expect(VALID.review.pets).not.toBe(SNAPSHOT.draft.review.pets)
  })
})

describe('parseSubmissionPayload — 형식 검사 (P-S-35)', () => {
  it('저장값을 그대로 되살린다: 단계·좌표·이름·카테고리·리뷰 다섯 항목', () => {
    expect(parseSubmissionPayload(viaJson(VALID))).toEqual(SNAPSHOT)
  })

  it.each([
    ['1단계(pick), 입력 없음', { ...toSubmissionPayload({ stage: 'pick', point: { lat: 0, lng: 0 }, draft: EMPTY_DRAFT }) }],
    ['좌표 경계(-90, 180)', { ...VALID, lat: -90, lng: 180 }],
    ['좌표 경계(90, -180)', { ...VALID, lat: 90, lng: -180 }],
    ['카테고리 없음', { ...VALID, category: null }],
    ['이름 100자(앞뒤 공백 제외)', { ...VALID, name: `  ${'가'.repeat(100)}  ` }],
    ['후기 200자(공백 정리 뒤)', { ...VALID, review: { ...VALID.review, comment: ` ${'나'.repeat(100)}   ${'다'.repeat(99)} ` } }],
    ['리뷰 항목 미선택', { ...VALID, review: { pets: [], sizes: [], visitedArea: null, revisit: null, comment: '' } }],
  ])('%s는 통과한다', (_label, payload) => {
    expect(parseSubmissionPayload(viaJson(payload))).not.toBeNull()
  })

  it.each<[string, unknown]>([
    ['객체가 아님', 'draft'],
    ['null', null],
    ['배열', []],
    ['알 수 없는 단계', { ...VALID, stage: 'form' }],
    ['단계 없음', { ...VALID, stage: undefined }],
    ['위도 범위 밖', { ...VALID, lat: 90.0001 }],
    ['위도 범위 밖(음수)', { ...VALID, lat: -91 }],
    ['경도 범위 밖', { ...VALID, lng: 180.5 }],
    ['위도 NaN(저장하면 null)', { ...VALID, lat: Number.NaN }],
    ['위도 문자열', { ...VALID, lat: '37.5' }],
    ['경도 Infinity(저장하면 null)', { ...VALID, lng: Number.POSITIVE_INFINITY }],
    ['카테고리 7번째 값', { ...VALID, category: 'HOSPITAL' }],
    ['카테고리 소문자', { ...VALID, category: 'cafe' }],
    ['이름 101자', { ...VALID, name: '가'.repeat(101) }],
    ['이름이 문자열 아님', { ...VALID, name: 3 }],
    ['후기 201자', { ...VALID, review: { ...VALID.review, comment: '라'.repeat(201) } }],
    ['후기가 문자열 아님', { ...VALID, review: { ...VALID.review, comment: null } }],
    ['리뷰 없음', { ...VALID, review: undefined }],
    ['반려동물 값이 enum 밖', { ...VALID, review: { ...VALID.review, pets: ['DOG', 'BIRD'] } }],
    ['반려동물이 배열 아님', { ...VALID, review: { ...VALID.review, pets: 'DOG' } }],
    ['크기 값이 enum 밖', { ...VALID, review: { ...VALID.review, sizes: ['HUGE'] } }],
    ['구역 값이 enum 밖', { ...VALID, review: { ...VALID.review, visitedArea: 'ROOF' } }],
    ['또 가고 싶은지가 boolean 아님', { ...VALID, review: { ...VALID.review, revisit: 'yes' } }],
  ])('%s → null', (_label, payload) => {
    expect(parseSubmissionPayload(viaJson(payload))).toBeNull()
  })

  it('되살린 값에 저장값의 다른 키가 따라오지 않는다', () => {
    const restored = parseSubmissionPayload({ ...VALID, nickname: 'x', review: { ...VALID.review, author: 'y' } })
    expect(JSON.stringify(restored)).not.toMatch(/nickname|author/)
  })
})

describe('fitsSubmissionLimits — 떠날 때 한도 판단(Q3)은 돌아와서의 형식 검사와 같은 기준이다', () => {
  it.each([
    ['이름 100자', `  ${'가'.repeat(100)}  `, '', true],
    ['이름 101자', '가'.repeat(101), '', false],
    ['후기 200자(공백 정리 뒤)', '카페', ` ${'나'.repeat(199)}   `, true],
    ['후기 201자', '카페', '나'.repeat(201), false],
    ['연속 공백은 하나로 센다', '카페', `${'나'.repeat(100)}${' '.repeat(50)}${'다'.repeat(99)}`, true],
  ])('%s → %s, 형식 검사와 결과가 같다', (_label, name, comment, fits) => {
    const payload = { ...VALID, name, review: { ...VALID.review, comment } }
    expect(fitsSubmissionLimits(payload)).toBe(fits)
    expect(parseSubmissionPayload(viaJson(payload)) !== null).toBe(fits)
  })
})

describe('parseSubmissionPayload — 형식 검사 보강 (AC-F-S-23-20 행렬)', () => {
  it.each<[string, unknown]>([
    ['반려동물 목록에 숫자', { ...VALID, review: { ...VALID.review, pets: ['DOG', 1] } }],
    ['크기 목록이 null', { ...VALID, review: { ...VALID.review, sizes: null } }],
    ['구역이 숫자', { ...VALID, review: { ...VALID.review, visitedArea: 1 } }],
    ['카테고리가 숫자', { ...VALID, category: 1 }],
    ['카테고리가 undefined(키 없음)', { ...VALID, category: undefined }],
    ['또 가고 싶은지가 undefined(키 없음)', { ...VALID, review: { ...VALID.review, revisit: undefined } }],
    ['구역이 undefined(키 없음)', { ...VALID, review: { ...VALID.review, visitedArea: undefined } }],
    ['이름 키 없음', { ...VALID, name: undefined }],
    ['경도 키 없음', { ...VALID, lng: undefined }],
    ['리뷰가 배열', { ...VALID, review: [] }],
    ['이름이 공백 포함 101자(앞뒤 공백 아닌 가운데)', { ...VALID, name: `${'가'.repeat(50)} ${'나'.repeat(50)}가` }],
  ])('%s → null', (_label, payload) => {
    expect(parseSubmissionPayload(viaJson(payload))).toBeNull()
  })

  it.each([
    ['위도 0, 경도 0', { lat: 0, lng: 0 }],
    ['위도 90, 경도 180', { lat: 90, lng: 180 }],
    ['위도 -90, 경도 -180', { lat: -90, lng: -180 }],
  ])('좌표 경계 %s는 통과한다', (_label, point) => {
    expect(parseSubmissionPayload(viaJson({ ...VALID, ...point }))).toMatchObject({ point })
  })

  it('이름 앞뒤에 공백이 아주 많아도 정리한 길이가 100자 이내면 통과하고, 되살린 이름은 원문 그대로다(Q4)', () => {
    const name = `${' '.repeat(300)}${'가'.repeat(100)}${' '.repeat(300)}`
    expect(parseSubmissionPayload(viaJson({ ...VALID, name }))?.draft.name).toBe(name)
  })

  it('카테고리 6종이 모두 통과한다', () => {
    expect(SUBMISSION_CATEGORIES).toHaveLength(6)
    for (const category of SUBMISSION_CATEGORIES) {
      expect(parseSubmissionPayload(viaJson({ ...VALID, category }))).not.toBeNull()
    }
  })
})
