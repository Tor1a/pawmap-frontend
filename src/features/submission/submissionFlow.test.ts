import { describe, expect, it } from 'vitest'
import { ApiError } from '../../shared/api'
import {
  EMPTY_DRAFT,
  hasInput,
  IDLE,
  nearbyView,
  showsTopSignIn,
  snapshotOf,
  transition,
  type Draft,
  type Flow,
  type FlowAction,
} from './submissionFlow'

const A = { lat: 37.5, lng: 127.0 }
const B = { lat: 37.6, lng: 127.1 }
const WITH_INPUT: Draft = { ...EMPTY_DRAFT, name: '새 카페' }

/** 액션을 차례로 적용한 마지막 전이 */
function run(flow: Flow, ...actions: FlowAction[]) {
  let t: ReturnType<typeof transition> = { flow }
  for (const a of actions) t = transition(t.flow, a)
  return t
}

const start = { type: 'start', session: 'signedIn' } as const
const confirmA = { type: 'confirmPoint', center: A, session: 'signedIn' } as const
const confirmB = { type: 'confirmPoint', center: B, session: 'signedIn' } as const
const enterOk = { type: 'enterForm', session: 'signedIn', view: 'empty' } as const

describe('hasInput — 입력한 내용(디자인 2.4절)', () => {
  it('빈 값과 공백뿐인 이름·후기는 입력이 아니다', () => {
    expect(hasInput(EMPTY_DRAFT)).toBe(false)
    expect(hasInput({ ...EMPTY_DRAFT, name: '   ', review: { ...EMPTY_DRAFT.review, comment: ' \n ' } })).toBe(false)
  })

  it.each<[string, Draft]>([
    ['이름', { ...EMPTY_DRAFT, name: 'a' }],
    ['카테고리', { ...EMPTY_DRAFT, category: 'CAFE' }],
    ['반려동물', { ...EMPTY_DRAFT, review: { ...EMPTY_DRAFT.review, pets: ['CAT'] } }],
    ['크기', { ...EMPTY_DRAFT, review: { ...EMPTY_DRAFT.review, sizes: ['SMALL'] } }],
    ['구역', { ...EMPTY_DRAFT, review: { ...EMPTY_DRAFT.review, visitedArea: 'INDOOR' } }],
    ['또 가고 싶은지(아니요)', { ...EMPTY_DRAFT, review: { ...EMPTY_DRAFT.review, revisit: false } }],
    ['후기', { ...EMPTY_DRAFT, review: { ...EMPTY_DRAFT.review, comment: '좋아요' } }],
  ])('%s 하나만 있어도 입력이 있다', (_, draft) => {
    expect(hasInput(draft)).toBe(true)
  })
})

describe('transition — 시작', () => {
  it('로그인 상태면 빈 입력으로 위치 고르기를 연다', () => {
    expect(run(IDLE, start).flow).toEqual({ step: 'pick', draft: EMPTY_DRAFT, focusTop: 0, attempt: 0 })
  })

  it('비로그인이면 시작하지 않고 S-02 띠 요청 번호만 올린다(다시 누르면 또 올라감)', () => {
    const once = run(IDLE, { type: 'start', session: 'signedOut' }).flow
    expect(once).toEqual({ step: 'idle', signInNotice: 1 })
    expect(run(once, { type: 'start', session: 'signedOut' }).flow).toEqual({ step: 'idle', signInNotice: 2 })
    expect(run(once, { type: 'clearSignInNotice' }).flow).toEqual(IDLE)
  })

  it('로그인 확인 중에는 아무 일도 없다', () => {
    expect(run(IDLE, { type: 'start', session: 'unknown' }).flow).toBe(IDLE)
  })
})

describe('transition — 위치 확정과 근처 확인', () => {
  it('확정한 좌표 그대로 근처 확인으로 가고 조회 번호가 오른다', () => {
    const { flow } = run(IDLE, start, confirmA)
    expect(flow).toMatchObject({ step: 'nearby', point: A, attempt: 1, discarded: false })
  })

  it.each(['signedOut', 'unknown'] as const)('세션이 %s이면 근처 확인으로 가지 않고 띠 포커스 번호만 오른다', (session) => {
    const pick = run(IDLE, start).flow
    const { flow } = run(pick, { type: 'confirmPoint', center: A, session })
    expect(flow).toEqual({ ...pick, focusTop: 1 })
  })

  it('다시 시도하면 같은 좌표로 조회 번호만 오른다', () => {
    const { flow } = run(IDLE, start, confirmA, { type: 'retry' })
    expect(flow).toMatchObject({ step: 'nearby', point: A, attempt: 2 })
  })

  it('근처 확인이 성공한 화면(S-05·S-06)에서만 입력으로 간다(반목표 1)', () => {
    const nearby = run(IDLE, start, confirmA).flow
    for (const view of ['checking', 'failed', 'authLost', 'held'] as const) {
      expect(run(nearby, { type: 'enterForm', session: 'signedIn', view }).flow).toBe(nearby)
    }
    expect(run(nearby, { type: 'enterForm', session: 'signedIn', view: 'list' }).flow).toMatchObject({ step: 'form', point: A, auth: null })
    expect(run(nearby, enterOk).flow).toMatchObject({ step: 'form', point: A })
  })

  it('비로그인으로 입력하기를 누르면 근처 확인에 머물고 띠 포커스 번호만 오른다', () => {
    const nearby = run(IDLE, start, confirmA).flow
    const { flow } = run(nearby, { type: 'enterForm', session: 'signedOut', view: 'list' })
    expect(flow).toEqual({ ...nearby, focusTop: 1 })
  })

  it('위치 고르기에서는 입력으로 갈 수 없다', () => {
    const pick = run(IDLE, start).flow
    expect(run(pick, enterOk).flow).toBe(pick)
  })
})

describe('transition — 위치 바꾸기(F-S-7)', () => {
  it('입력 단계에서 위치를 바꾸면 입력은 남고, 새 좌표로 근처 확인을 다시 거쳐야 입력으로 간다', () => {
    const form = run(IDLE, start, confirmA, enterOk).flow
    const withInput = { ...form, draft: WITH_INPUT } as Flow
    const pick = run(withInput, { type: 'changePoint' }).flow
    expect(pick).toMatchObject({ step: 'pick', draft: WITH_INPUT })

    // 새 위치 확정 직후는 근처 확인 중이라 입력으로 갈 수 없다(AC-F-S-7-3).
    const nearby = run(pick, confirmB).flow
    expect(nearby).toMatchObject({ step: 'nearby', point: B, attempt: 2 })
    expect(run(nearby, { type: 'enterForm', session: 'signedIn', view: 'checking' }).flow).toBe(nearby)

    // 확인을 마치면 입력 단계의 좌표는 마지막으로 근처 조회를 보낸 좌표다(AC-F-S-7-2의 구조적 보장).
    expect(run(nearby, enterOk).flow).toMatchObject({ step: 'form', point: B, draft: WITH_INPUT })
  })

  it('근처 확인 중·결과를 버린 화면에서도 위치를 바꿀 수 있다', () => {
    const nearby = run(IDLE, start, confirmA, { type: 'sessionLost', nearbyPending: true }).flow
    expect(nearby).toMatchObject({ discarded: true })
    expect(run(nearby, { type: 'changePoint' }).flow).toMatchObject({ step: 'pick' })
  })
})

describe('transition — 나가기와 중단 확인(S-14)', () => {
  it('입력이 없으면 확인 없이 나가고 갈 곳을 돌려준다', () => {
    const pick = run(IDLE, start).flow
    expect(run(pick, { type: 'requestExit', exit: { kind: 'cancel' } })).toEqual({ flow: IDLE, exit: { kind: 'cancel' } })
    const exit = { kind: 'place', placeId: 7, via: 'marker' } as const
    expect(run(pick, { type: 'requestExit', exit })).toEqual({ flow: IDLE, exit })
  })

  it('근처 항목을 고르면 입력이 없을 때 바로 그 장소로 간다(F-S-8)', () => {
    const nearby = run(IDLE, start, confirmA).flow
    expect(run(nearby, { type: 'pickNearby', placeId: 9001 })).toEqual({
      flow: IDLE,
      exit: { kind: 'place', placeId: 9001, via: 'nearby' },
    })
  })

  it('입력이 있으면 확인을 띄우고, 버리기면 나가고 계속 쓰기면 그대로다', () => {
    const nearby = { ...run(IDLE, start, confirmA).flow, draft: WITH_INPUT } as Flow
    const asking = run(nearby, { type: 'pickNearby', placeId: 9001 })
    expect(asking.exit).toBeUndefined()
    expect(asking.flow).toMatchObject({ step: 'nearby', confirm: { kind: 'place', placeId: 9001, via: 'nearby' } })

    expect(run(asking.flow, { type: 'discard' })).toEqual({ flow: IDLE, exit: { kind: 'place', placeId: 9001, via: 'nearby' } })
    expect(run(asking.flow, { type: 'keep' }).flow).toEqual({ ...nearby, confirm: undefined })
  })

  it('확인이 떠 있는 동안에는 다른 진행 동작을 받지 않는다', () => {
    const pick = { ...run(IDLE, start).flow, draft: WITH_INPUT } as Flow
    const asking = run(pick, { type: 'requestExit', exit: { kind: 'cancel' } }).flow
    expect(run(asking, confirmA).flow).toBe(asking)
  })
})

describe('transition — 응답 대기 중 로그아웃(v2 2.2)', () => {
  it('근처 조회가 pending일 때 세션이 풀리면 결과를 버린다', () => {
    const nearby = run(IDLE, start, confirmA).flow
    expect(run(nearby, { type: 'sessionLost', nearbyPending: true }).flow).toMatchObject({ discarded: true })
  })

  it('결과가 이미 왔으면(대기 중 아님) 상태를 바꾸지 않는다', () => {
    const nearby = run(IDLE, start, confirmA).flow
    expect(run(nearby, { type: 'sessionLost', nearbyPending: false }).flow).toBe(nearby)
  })

  it('다른 단계에서는 상태를 바꾸지 않는다(입력·위치 그대로)', () => {
    const pick = run(IDLE, start).flow
    expect(run(pick, { type: 'sessionLost', nearbyPending: false }).flow).toBe(pick)
  })

  it('결과를 버린 화면에서는 입력으로 가지 않는다', () => {
    const held = run(IDLE, start, confirmA, { type: 'sessionLost', nearbyPending: true }).flow
    expect(run(held, enterOk).flow).toBe(held)
  })
})

describe('nearbyView — 근처 확인 화면 고르기', () => {
  const list = [{ id: 1, name: 'a', category: 'CAFE', lat: 0, lng: 0, distanceMeters: 3 }]
  const ok = (data: typeof list) => ({ status: 'success' as const, data })
  const fail = (error: unknown) => ({ status: 'error' as const, error })

  it('대기·0건·1건 이상·실패를 S-04·S-05·S-06·S-07로 고른다', () => {
    expect(nearbyView(false, { status: 'pending' }, 'signedIn')).toBe('checking')
    expect(nearbyView(false, ok([]), 'signedIn')).toBe('empty')
    expect(nearbyView(false, ok(list), 'signedIn')).toBe('list')
    expect(nearbyView(false, fail(new ApiError(400, 'x')), 'signedIn')).toBe('failed')
    expect(nearbyView(false, fail(new TypeError('Failed to fetch')), 'signedIn')).toBe('failed')
  })

  it('401이면 결과를 버렸어도 401 화면이 이긴다', () => {
    expect(nearbyView(false, fail(new ApiError(401, 'x')), 'signedOut')).toBe('authLost')
    expect(nearbyView(true, fail(new ApiError(401, 'x')), 'signedOut')).toBe('authLost')
  })

  it('결과를 버렸으면 성공·네트워크 오류여도 진행 동작 없는 화면이다', () => {
    expect(nearbyView(true, ok(list), 'signedOut')).toBe('held')
    expect(nearbyView(true, fail(new TypeError('Failed to fetch')), 'signedOut')).toBe('held')
    expect(nearbyView(true, { status: 'pending' }, 'signedOut')).toBe('held')
  })

  it('비로그인 상태의 401 아닌 실패는 다시 시도 없는 화면이다', () => {
    expect(nearbyView(false, fail(new ApiError(400, 'x')), 'signedOut')).toBe('held')
  })
})

describe('showsTopSignIn — 단계 맨 위 C-01 띠(세션에서 파생)', () => {
  const pick = run(IDLE, start).flow
  const nearby = run(IDLE, start, confirmA).flow
  const form = run(IDLE, start, confirmA, enterOk).flow

  it('제보 중이고 비로그인일 때만 보인다', () => {
    expect(showsTopSignIn(pick, 'signedOut', null)).toBe(true)
    expect(showsTopSignIn(pick, 'signedIn', null)).toBe(false)
    expect(showsTopSignIn(IDLE, 'signedOut', null)).toBe(false)
    expect(showsTopSignIn(nearby, 'signedOut', 'held')).toBe(true)
    expect(showsTopSignIn(form, 'signedOut', null)).toBe(true)
  })

  it('401 화면에서는 C-10이 대신해 보이지 않는다', () => {
    expect(showsTopSignIn(nearby, 'signedOut', 'authLost')).toBe(false)
    expect(showsTopSignIn({ ...form, auth: 'lost' } as Flow, 'signedOut', null)).toBe(false)
  })
})

describe('transition — 다시 로그인되면 같은 위치로 다시 확인(dev-lead 결재 9.1)', () => {
  it('결과를 버린 상태에서 다시 로그인되면 버림을 풀고 같은 좌표로 조회 번호를 올린다', () => {
    const held = run(IDLE, start, confirmA, { type: 'sessionLost', nearbyPending: true }).flow
    const { flow } = run(held, { type: 'sessionRegained' })
    expect(flow).toMatchObject({ step: 'nearby', point: A, attempt: 2, discarded: false, resumed: true })
  })

  it('결과를 버리지 않았으면 다시 로그인돼도 그대로다', () => {
    const nearby = run(IDLE, start, confirmA).flow
    expect(run(nearby, { type: 'sessionRegained' }).flow).toBe(nearby)
    const pick = run(IDLE, start).flow
    expect(run(pick, { type: 'sessionRegained' }).flow).toBe(pick)
  })

  it('사용자가 다시 시도하면 자동 재조회 표시가 풀린다', () => {
    const resumed = run(IDLE, start, confirmA, { type: 'sessionLost', nearbyPending: true }, { type: 'sessionRegained' }).flow
    expect(run(resumed, { type: 'retry' }).flow).toMatchObject({ resumed: false, attempt: 3 })
  })
})

describe('transition — 입력과 전송(S-08~S-10, S-15)', () => {
  const REVIEW_OK = { pets: ['CAT'], sizes: [], visitedArea: 'INDOOR', revisit: false, comment: '' } as const
  const VALID: Partial<Draft> = { name: ' 새 카페 ', category: 'CAFE', review: { ...REVIEW_OK, pets: ['CAT'], sizes: [] } }
  const form = () => run(IDLE, start, confirmA, enterOk).flow
  const filled = () => run(form(), { type: 'edit', patch: VALID }).flow
  const submitIn = { type: 'submit', session: 'signedIn' } as const

  it('검사에 실패하면 요청 없이 항목 오류와 포커스 요청 번호만 바뀐다(반목표 2)', () => {
    const t = run(form(), submitIn)
    expect(t.request).toBeUndefined()
    expect(t.flow).toMatchObject({
      step: 'form',
      focusError: 1,
      errors: { name: '장소 이름을 입력해 주세요.', category: '카테고리를 골라 주세요.', review: { field: 'pets' } },
    })
  })

  it('검사를 통과하고 로그인 상태면 오류·띠를 지우고 요청을 돌려준다. 좌표는 근처 확인 좌표다', () => {
    const failed = run(form(), submitIn).flow
    const t = run(failed, { type: 'edit', patch: VALID }, submitIn)
    expect(t.flow).toMatchObject({ errors: {}, submitError: null, auth: null })
    expect(t.request).toEqual({ name: '새 카페', category: 'CAFE', lat: A.lat, lng: A.lng, review: { pets: ['CAT'], sizes: [], visitedArea: 'INDOOR', revisit: false } })
  })

  it('위치를 바꾸고 새로 확인하면 전송 좌표는 마지막 근처 확인 좌표다 (AC-F-S-7-2)', () => {
    const t = run(filled(), { type: 'changePoint' }, confirmB, enterOk, submitIn)
    expect(t.request).toMatchObject({ name: '새 카페', lat: B.lat, lng: B.lng })
  })

  it.each(['signedOut', 'unknown'] as const)('세션이 %s이면 요청 없이 [제보 등록] 위 띠를 C-01로 하고 포커스 번호를 올린다', (session) => {
    const t = run(filled(), { type: 'submit', session })
    expect(t.request).toBeUndefined()
    expect(t.flow).toMatchObject({ auth: 'signInRequired', focusSubmit: 1 })
    // 다시 누르면 같은 띠로 다시 포커스한다.
    expect(run(t.flow, { type: 'submit', session }).flow).toMatchObject({ auth: 'signInRequired', focusSubmit: 2 })
  })

  it.each([
    ['bad', { submitError: 'bad', auth: null }],
    ['network', { submitError: 'network', auth: null }],
    ['lost', { submitError: null, auth: 'lost' }],
  ] as const)('전송 실패(%s)는 입력을 그대로 두고 띠를 띄운다', (failure, expected) => {
    const sent = run(filled(), submitIn).flow
    const { flow } = run(sent, { type: 'submitFailed', failure })
    expect(flow).toMatchObject({ ...expected, focusSubmit: 1, draft: { name: ' 새 카페 ', category: 'CAFE' } })
  })

  it('401 띠가 있을 때 비로그인으로 누르면 같은 자리 띠가 C-01로 바뀐다(S-15)', () => {
    const lost = run(filled(), submitIn, { type: 'submitFailed', failure: 'lost' }).flow
    expect(run(lost, { type: 'submit', session: 'signedOut' }).flow).toMatchObject({ auth: 'signInRequired' })
  })

  it('201이면 흐름을 닫고 등록 결과와 입력한 리뷰 값을 들고 나간다', () => {
    const result = { placeId: 1234, linkedToExisting: false }
    const before = run(filled(), submitIn).flow
    if (before.step !== 'form') throw new Error('form 단계가 아니다')
    expect(run(filled(), submitIn, { type: 'submitSucceeded', result })).toEqual({
      flow: IDLE,
      exit: { kind: 'submitted', result, review: before.draft.review },
    })
  })

  it('전송 중 리뷰를 고쳐도 201이면 보낸 시점의 리뷰 값을 들고 나간다 (Codex 리뷰 2 #4, S-13)', () => {
    const result = { placeId: 1234, linkedToExisting: true }
    const sent = run(filled(), submitIn).flow
    if (sent.step !== 'form') throw new Error('form 단계가 아니다')
    const sentReview = sent.draft.review
    const t = run(sent, { type: 'edit', patch: { review: { ...sentReview, comment: '전송 뒤에 고친 후기' } } }, { type: 'submitSucceeded', result })
    expect(t.exit).toEqual({ kind: 'submitted', result, review: sentReview })
  })

  it('실패 뒤 리뷰를 고쳐 다시 보내면 201 때 마지막으로 보낸 리뷰 값을 들고 나간다 (검토 #21 m6c)', () => {
    const result = { placeId: 1234, linkedToExisting: true }
    const failed = run(filled(), submitIn, { type: 'submitFailed', failure: 'network' }).flow
    if (failed.step !== 'form') throw new Error('form 단계가 아니다')
    const reviewB = { ...failed.draft.review, comment: '다시 보낼 때 고친 후기' }
    const t = run(failed, { type: 'edit', patch: { review: reviewB } }, submitIn, { type: 'submitSucceeded', result })
    expect(t.exit).toEqual({ kind: 'submitted', result, review: reviewB })
  })

  it('띠를 닫으면 실패·로그인 표시를 지운다', () => {
    const lost = run(filled(), submitIn, { type: 'submitFailed', failure: 'lost' }).flow
    expect(run(lost, { type: 'closeSubmitBand' }).flow).toMatchObject({ auth: null, submitError: null })
  })

  it('입력이 있으면 그만두기는 확인을 띄우고, 확인 중에도 입력 고침은 받되 전송은 받지 않는다 (AC-F-S-18-1)', () => {
    const asking = run(filled(), { type: 'requestExit', exit: { kind: 'cancel' } }).flow
    expect(asking).toMatchObject({ confirm: { kind: 'cancel' } })
    expect(run(asking, submitIn).request).toBeUndefined()
    expect(run(asking, { type: 'edit', patch: { name: '다른 이름' } }).flow).toMatchObject({ draft: { name: '다른 이름' }, confirm: { kind: 'cancel' } })
  })

  it('입력이 없으면 그만두기는 묻지 않고 닫힌다 (AC-F-S-18-2)', () => {
    expect(run(form(), { type: 'requestExit', exit: { kind: 'cancel' } })).toEqual({ flow: IDLE, exit: { kind: 'cancel' } })
  })

  // 추가 리뷰 1: 양식 단계에서 다시 로그인되면 로그인 안내(C-01·C-10)만 거둔다(T-1~T-4).
  it('T-1 C-01 띠(signInRequired)가 있을 때 다시 로그인되면 auth만 지우고 입력·오류·포커스 번호는 그대로다', () => {
    const before = run(filled(), { type: 'submit', session: 'signedOut' }).flow
    expect(before).toMatchObject({ auth: 'signInRequired' })
    const after = run(before, { type: 'sessionRegained' }).flow
    expect(after).toEqual({ ...before, auth: null })
  })

  it('T-2 C-10 띠(lost)가 있을 때 다시 로그인되면 auth만 지운다', () => {
    const before = run(filled(), submitIn, { type: 'submitFailed', failure: 'lost' }).flow
    expect(before).toMatchObject({ auth: 'lost' })
    const after = run(before, { type: 'sessionRegained' }).flow
    expect(after).toEqual({ ...before, auth: null })
  })

  it('T-3 로그인 안내가 없으면(전송 오류 띠만) 다시 로그인돼도 같은 상태 그대로다', () => {
    const before = run(filled(), submitIn, { type: 'submitFailed', failure: 'network' }).flow
    expect(before).toMatchObject({ auth: null, submitError: 'network' })
    expect(run(before, { type: 'sessionRegained' }).flow).toBe(before)
  })

  it('T-4 중단 확인이 떠 있어도 다시 로그인되면 확인은 그대로 두고 auth만 지운다', () => {
    const asking = run(filled(), { type: 'submit', session: 'signedOut' }, { type: 'requestExit', exit: { kind: 'cancel' } }).flow
    expect(asking).toMatchObject({ auth: 'signInRequired', confirm: { kind: 'cancel' } })
    const after = run(asking, { type: 'sessionRegained' }).flow
    expect(after).toEqual({ ...asking, auth: null })
    expect(after).toMatchObject({ confirm: { kind: 'cancel' } })
  })
})

// ── 로그인 왕복 뒤 복원(F-S-23, 설계안 2.1절) ──

describe('restore — 되살린 제보 흐름 (U-flow)', () => {
  const RESTORED_DRAFT: Draft = {
    name: '되살린 카페',
    category: 'CAFE',
    review: { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '좋아요' },
  }
  const restorePick = { type: 'restore', stage: 'pick', point: A, draft: RESTORED_DRAFT } as const
  const restoreNearby = { type: 'restore', stage: 'nearby', point: B, draft: RESTORED_DRAFT } as const

  it('S-03으로 되살리면 입력을 그대로 두고 근처 조회 없이(attempt 0) 앞 문장 띠를 켠다 (AC-F-S-23-6)', () => {
    const t = run(IDLE, restorePick)
    expect(t).toEqual({ flow: { step: 'pick', draft: RESTORED_DRAFT, focusTop: 0, attempt: 0, restored: 'pick' } })
  })

  it('S-04로 되살리면 같은 좌표로 근처 조회를 한 번(attempt 1) 보내고 띠를 켠다. 전송은 하지 않는다 (AC-F-S-23-1·3)', () => {
    const t = run(IDLE, restoreNearby)
    expect(t).toEqual({
      flow: { step: 'nearby', draft: RESTORED_DRAFT, focusTop: 0, attempt: 1, point: B, discarded: false, resumed: false, restored: 'nearby' },
    })
    expect(t.request).toBeUndefined()
    expect(t.exit).toBeUndefined()
  })

  it('idle이 아니면 받지 않는다(진행 중인 흐름을 덮지 않음)', () => {
    for (const flow of [run(IDLE, start).flow, run(IDLE, start, confirmA).flow, run(IDLE, start, confirmA, enterOk).flow]) {
      expect(transition(flow, restoreNearby).flow).toBe(flow)
    }
  })

  it('되살린 뒤 입력 단계는 근처 확인이 성공한 화면에서만 열리고, 오류·전송 상태는 초기값이다 (AC-F-S-23-2·4, 반목표 1)', () => {
    const nearby = run(IDLE, restoreNearby).flow
    expect(run(nearby, { type: 'enterForm', session: 'signedIn', view: 'checking' }).flow).toBe(nearby)
    const form = run(nearby, enterOk).flow
    expect(form).toEqual({
      step: 'form', draft: RESTORED_DRAFT, focusTop: 0, attempt: 1, point: B,
      auth: null, errors: {}, submitError: null, focusError: 0, focusSubmit: 0, sentReview: null,
    })
  })

  it('[제보 등록]을 누르기 전에는 요청을 내지 않는다 (AC-F-S-23-3)', () => {
    const form = run(IDLE, restoreNearby, enterOk).flow
    expect(run(form, { type: 'submit', session: 'signedIn' }).request).toEqual({
      name: '되살린 카페', category: 'CAFE', lat: B.lat, lng: B.lng,
      review: { pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true, comment: '좋아요' },
    })
  })
})

describe('복원 안내 띠가 사라지는 때 (AC-F-S-23-23, 설계안 2.1절, dev-lead 결재 C4 S-16 띠)', () => {
  const draft: Draft = { ...EMPTY_DRAFT, name: '되살린 카페' }
  const pickBand = () => run(IDLE, { type: 'restore', stage: 'pick', point: A, draft }).flow
  const nearbyBand = () => run(IDLE, { type: 'restore', stage: 'nearby', point: A, draft }).flow
  const restoredOf = (flow: Flow) => (flow.step === 'idle' ? 'idle' : flow.restored)

  it('✕(closeRestoredBand)로 닫으면 띠만 사라지고 입력은 그대로다', () => {
    const closed = run(nearbyBand(), { type: 'closeRestoredBand' }).flow
    expect(restoredOf(closed)).toBeUndefined()
    expect(closed).toMatchObject({ step: 'nearby', draft, point: A, attempt: 1 })
  })

  it.each<[string, () => Flow, FlowAction]>([
    ['S-03 → [이 위치로 정하기](로그인)', pickBand, confirmB],
    ['S-05/06 → [여기에 없어요]', nearbyBand, enterOk],
    ['2단계 → [위치 바꾸기]', nearbyBand, { type: 'changePoint' }],
  ])('단계 머리가 바뀌면 사라진다: %s', (_label, from, action) => {
    const next = run(from(), action).flow
    expect(next.step).not.toBe(from().step)
    expect(restoredOf(next)).toBeUndefined()
  })

  it('[그만두기]로 S-14가 뜨면 사라지고, [계속 쓰기] 뒤에도 다시 나오지 않는다', () => {
    for (const from of [pickBand, nearbyBand]) {
      const asking = run(from(), { type: 'requestExit', exit: { kind: 'cancel' } }).flow
      expect(asking).toMatchObject({ confirm: { kind: 'cancel' } })
      expect(restoredOf(asking)).toBeUndefined()
      const kept = run(asking, { type: 'keep' }).flow
      expect(kept).toMatchObject({ step: from().step, draft })
      expect(restoredOf(kept)).toBeUndefined()
    }
  })

  it('입력이 없으면 [그만두기]는 바로 닫는다(띠도 함께) (AC-F-S-23-14)', () => {
    const empty = run(IDLE, { type: 'restore', stage: 'pick', point: A, draft: EMPTY_DRAFT }).flow
    expect(run(empty, { type: 'requestExit', exit: { kind: 'cancel' } })).toEqual({ flow: IDLE, exit: { kind: 'cancel' } })
  })

  it.each<[string, () => Flow, FlowAction]>([
    ['[다시 시도](S-07)', nearbyBand, { type: 'retry' }],
    ['로그아웃됨', nearbyBand, { type: 'sessionLost', nearbyPending: false }],
    ['응답 대기 중 로그아웃됨', nearbyBand, { type: 'sessionLost', nearbyPending: true }],
    ['다시 로그인됨', nearbyBand, { type: 'sessionRegained' }],
    ['입력 고침', nearbyBand, { type: 'edit', patch: { name: '고친 이름' } }],
    ['비로그인으로 [이 위치로 정하기]', pickBand, { type: 'confirmPoint', center: B, session: 'signedOut' }],
    ['비로그인으로 [여기에 없어요]', nearbyBand, { type: 'enterForm', session: 'signedOut', view: 'list' }],
  ])('단계가 그대로면 남는다: %s', (_label, from, action) => {
    const before = from()
    const next = run(before, action).flow
    expect(next.step).toBe(before.step)
    expect(restoredOf(next)).toBe(restoredOf(before))
  })

  it('띠가 없을 때 closeRestoredBand는 아무것도 바꾸지 않는다', () => {
    const plain = run(IDLE, start).flow
    expect(transition(plain, { type: 'closeRestoredBand' }).flow).toBe(plain)
    expect(transition(IDLE, { type: 'closeRestoredBand' }).flow).toBe(IDLE)
  })
})

describe('snapshotOf — 떠날 때 저장할 단계·좌표·입력 (설계안 1.4절, D-17)', () => {
  const CENTER = { lat: 37.7, lng: 127.2 }
  const draft: Draft = { ...EMPTY_DRAFT, name: '쓰던 카페', category: 'PARK' }

  it('idle이면 저장할 것이 없다', () => {
    expect(snapshotOf(IDLE, CENTER)).toBeNull()
    expect(snapshotOf(run(IDLE, { type: 'start', session: 'signedOut' }).flow, CENTER)).toBeNull()
  })

  // 1단계에는 입력 칸이 없다. 입력이 있는 1단계는 입력 단계에서 [위치 바꾸기]로 돌아온 경우다.
  const pickWithInput = () => run(IDLE, start, confirmA, enterOk, { type: 'edit', patch: draft }, { type: 'changePoint' }).flow

  it('S-03(pick)은 떠나는 순간의 지도 중심(핀)과 입력이다. 입력이 비어 있어도 진행 중이면 저장한다', () => {
    expect(snapshotOf(run(IDLE, start).flow, CENTER)).toEqual({ stage: 'pick', point: CENTER, draft: EMPTY_DRAFT })
    expect(snapshotOf(pickWithInput(), CENTER)).toEqual({ stage: 'pick', point: CENTER, draft })
  })

  it('S-04~S-07(nearby)과 입력 단계(form, 전송 실패 포함)는 마지막으로 근처 확인을 보낸 좌표다', () => {
    expect(snapshotOf(run(IDLE, start, confirmA).flow, CENTER)).toEqual({ stage: 'nearby', point: A, draft: EMPTY_DRAFT })
    const form = run(IDLE, start, confirmA, enterOk, { type: 'edit', patch: draft }).flow
    expect(snapshotOf(form, CENTER)).toEqual({ stage: 'nearby', point: A, draft })
    const failed = run(form, { type: 'submitFailed', failure: 'lost' }).flow
    expect(snapshotOf(failed, CENTER)).toEqual({ stage: 'nearby', point: A, draft })
  })

  it('S-14(중단 확인)는 그 아래 단계를 따른다: S-03에서 부르면 pick, 2·3단계에서 부르면 nearby (D-17, AC-F-S-23-6)', () => {
    const exit = { type: 'requestExit', exit: { kind: 'cancel' } } as const
    const pickAsking = run(pickWithInput(), exit).flow
    expect(pickAsking).toMatchObject({ step: 'pick', confirm: { kind: 'cancel' } })
    expect(snapshotOf(pickAsking, CENTER)).toEqual({ stage: 'pick', point: CENTER, draft })
    const formAsking = run(IDLE, start, confirmA, enterOk, { type: 'edit', patch: draft }, exit).flow
    expect(snapshotOf(formAsking, CENTER)).toEqual({ stage: 'nearby', point: A, draft })
  })

  it('저장한 것을 되살리면 같은 단계·좌표·입력이다', () => {
    const form = run(IDLE, start, confirmA, enterOk, { type: 'edit', patch: draft }).flow
    const snap = snapshotOf(form, CENTER)
    if (!snap) throw new Error('스냅숏이 없다')
    expect(run(IDLE, { type: 'restore', ...snap }).flow).toMatchObject({ step: 'nearby', point: A, draft, attempt: 1, restored: 'nearby' })
  })
})
