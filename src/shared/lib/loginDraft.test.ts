import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearLoginDraft,
  clearLoginDraftOnBfcacheReturn,
  LOGIN_DRAFT_KEY,
  LOGIN_DRAFT_TTL_MS,
  readLoginDraft,
  saveLoginDraft,
  watchBfcacheReturn,
} from './loginDraft'

// U-env: 로그인 왕복 초안 봉투(설계안 1.2절). 본문(payload)은 모르는 값으로 다룬다.

const NOW = Date.UTC(2026, 11, 15, 3, 0, 0)
const PAYLOAD = { stage: 'pick', lat: 37.5, lng: 127 }

function stored(): unknown {
  const raw = sessionStorage.getItem(LOGIN_DRAFT_KEY)
  return raw === null ? null : JSON.parse(raw)
}

function putRaw(value: unknown) {
  sessionStorage.setItem(LOGIN_DRAFT_KEY, typeof value === 'string' ? value : JSON.stringify(value))
}

const envelope = (patch: Record<string, unknown> = {}) => ({ v: 1, kind: 'submission', memberId: 7, savedAt: NOW, payload: PAYLOAD, ...patch })

afterEach(() => {
  vi.restoreAllMocks()
})

describe('loginDraft — 저장과 꺼내기', () => {
  it('pawmap.loginDraft 한 칸에 봉투를 저장하고, 키 목록은 v·kind·memberId·savedAt·payload뿐이다 (AC-F-S-23-15)', () => {
    expect(saveLoginDraft('submission', 7, PAYLOAD, NOW)).toBe(true)
    expect(LOGIN_DRAFT_KEY).toBe('pawmap.loginDraft')
    expect(Object.keys(stored() as object).sort()).toEqual(['kind', 'memberId', 'payload', 'savedAt', 'v'])
    expect(stored()).toEqual({ v: 1, kind: 'submission', memberId: 7, savedAt: NOW, payload: PAYLOAD })
    // 로그인 진행 정보(pendingLogin)와 다른 키다.
    expect(sessionStorage.length).toBe(1)
  })

  it('꺼내기는 읽기만 하고 지우지 않는다', () => {
    saveLoginDraft('report', 7, PAYLOAD, NOW)
    expect(readLoginDraft(NOW)).toEqual({ status: 'valid', envelope: { v: 1, kind: 'report', memberId: 7, savedAt: NOW, payload: PAYLOAD } })
    expect(readLoginDraft(NOW).status).toBe('valid')
  })

  it('없으면 none이다', () => {
    expect(readLoginDraft(NOW)).toEqual({ status: 'none' })
  })

  it('새로 저장하면 앞의 것을 덮는다 (P-C-13)', () => {
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    saveLoginDraft('report', 7, { targetType: 'PLACE' }, NOW + 1)
    expect(stored()).toMatchObject({ kind: 'report', savedAt: NOW + 1, payload: { targetType: 'PLACE' } })
  })

  it('지우기는 키를 지운다', () => {
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    clearLoginDraft()
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })

  it.each([0, -1, 1.5, Number.NaN])('작성 회원 id가 양의 정수가 아니면(%s) 저장하지 않고 이전 저장본도 지운다', (memberId) => {
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    expect(saveLoginDraft('submission', memberId, PAYLOAD, NOW)).toBe(false)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })
})

describe('loginDraft — 30분 (P-S-32, AC-F-S-23-9·26, AC-F-R-13-16)', () => {
  it.each([
    ['방금', 0, 'valid'],
    ['29분 59초', 29 * 60_000 + 59_000, 'valid'],
    ['30분 0초', LOGIN_DRAFT_TTL_MS, 'valid'],
    ['30분 0.001초', LOGIN_DRAFT_TTL_MS + 1, 'expired'],
    ['30분 1초', LOGIN_DRAFT_TTL_MS + 1_000, 'expired'],
  ] as const)('%s 지나면 %s다', (_label, elapsed, status) => {
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    expect(readLoginDraft(NOW + elapsed).status).toBe(status)
  })

  it('30분은 30 × 60 × 1000ms다', () => {
    expect(LOGIN_DRAFT_TTL_MS).toBe(1_800_000)
  })
})

describe('loginDraft — 봉투 형식 검사 (P-S-35, AC-F-S-23-20, AC-F-R-13-22 저장 시각)', () => {
  it.each<[string, unknown]>([
    ['JSON 깨짐', '{"v":1,'],
    ['JSON이 객체가 아님', '"draft"'],
    ['null', 'null'],
    ['배열', '[]'],
    ['버전 2', envelope({ v: 2 })],
    ['버전 없음', envelope({ v: undefined })],
    ['알 수 없는 kind', envelope({ kind: 'review' })],
    ['memberId 0', envelope({ memberId: 0 })],
    ['memberId 음수', envelope({ memberId: -3 })],
    ['memberId 소수', envelope({ memberId: 1.5 })],
    ['memberId 문자열', envelope({ memberId: '7' })],
    ['savedAt 문자열', envelope({ savedAt: String(NOW) })],
    ['savedAt 소수', envelope({ savedAt: NOW + 0.5 })],
    ['savedAt 없음', envelope({ savedAt: undefined })],
    ['savedAt 미래', envelope({ savedAt: NOW + 1 })],
    ['payload 없음', envelope({ payload: undefined })],
  ])('%s → invalid', (_label, value) => {
    putRaw(value)
    expect(readLoginDraft(NOW)).toEqual({ status: 'invalid' })
    // 판정은 읽기만 한다. 지우는 것은 부르는 쪽이 정한다.
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
  })

  it('형식이 틀리면 만료보다 먼저 invalid다(미래 시각은 지난 시간으로 계산하지 않는다)', () => {
    putRaw(envelope({ v: 2, savedAt: NOW - LOGIN_DRAFT_TTL_MS - 1 }))
    expect(readLoginDraft(NOW).status).toBe('invalid')
  })
})

describe('loginDraft — 저장소를 쓸 수 없을 때 (AC-F-S-23-21, P-S-34, 설계 R8)', () => {
  it('setItem이 예외를 내면 던지지 않고 false를 돌려주며, 남아 있던 이전 저장본을 지운다 (Q12)', () => {
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('quota', 'QuotaExceededError')
    })
    expect(() => saveLoginDraft('report', 7, PAYLOAD, NOW)).not.toThrow()
    expect(saveLoginDraft('report', 7, PAYLOAD, NOW)).toBe(false)
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })

  it('setItem과 removeItem이 모두 예외를 내도 던지지 않는다', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied')
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(saveLoginDraft('submission', 7, PAYLOAD, NOW)).toBe(false)
    expect(() => clearLoginDraft()).not.toThrow()
  })

  it('sessionStorage 속성 접근이 SecurityError면 저장 false, 꺼내기 none, 지우기는 조용히 넘어간다', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    expect(saveLoginDraft('submission', 7, PAYLOAD, NOW)).toBe(false)
    expect(readLoginDraft(NOW)).toEqual({ status: 'none' })
    expect(() => clearLoginDraft()).not.toThrow()
  })

  it('getItem이 예외를 내면 none이다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied')
    })
    expect(readLoginDraft(NOW)).toEqual({ status: 'none' })
  })
})

describe('loginDraft — bfcache 복귀 (Q7 기획 확인: 저장본을 지운다)', () => {
  it('persisted가 참인 pageshow면 지우고, 거짓이면(새로 열기) 그대로 둔다', () => {
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    clearLoginDraftOnBfcacheReturn({ persisted: false })
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
    clearLoginDraftOnBfcacheReturn({ persisted: true })
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
  })

  it('watchBfcacheReturn은 window pageshow에 걸고, 돌려준 함수로 뗀다', () => {
    const stop = watchBfcacheReturn()
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()

    stop()
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
  })
})

describe('loginDraft — 봉투 밖의 값 (반목표 6, QA 답변 3절: 허용하는 메타값은 v·kind뿐)', () => {
  it('저장소에 봉투 밖의 키가 있어도 꺼낸 값에는 따라오지 않는다', () => {
    putRaw(envelope({ accessToken: 'secret', nickname: '목업 회원' }))
    const read = readLoginDraft(NOW)
    expect(read.status).toBe('valid')
    if (read.status !== 'valid') return
    expect(Object.keys(read.envelope).sort()).toEqual(['kind', 'memberId', 'payload', 'savedAt', 'v'])
    expect(JSON.stringify(read)).not.toMatch(/secret|목업 회원/)
  })

  it('저장 시각이 지금과 같으면(0ms) 유효하고, 1ms 앞서면 invalid다. 만료 경계는 그 시각에서 30분 뒤다', () => {
    putRaw(envelope({ savedAt: NOW }))
    expect(readLoginDraft(NOW).status).toBe('valid')
    expect(readLoginDraft(NOW + LOGIN_DRAFT_TTL_MS).status).toBe('valid')
    expect(readLoginDraft(NOW + LOGIN_DRAFT_TTL_MS + 1).status).toBe('expired')
    expect(readLoginDraft(NOW - 1).status).toBe('invalid')
  })
})

describe('loginDraft — bfcache 복귀를 실제 PageTransitionEvent로 (Q7)', () => {
  it('persisted 참이면 지우고, 거짓이면 그대로 둔다. 뗀 뒤에는 반응하지 않는다', () => {
    const stop = watchBfcacheReturn()
    saveLoginDraft('submission', 7, PAYLOAD, NOW)
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }))
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
    stop()
  })

  it('저장본이 없을 때 persisted 참이 와도 던지지 않는다', () => {
    const stop = watchBfcacheReturn()
    expect(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))).not.toThrow()
    stop()
  })

  it('저장소 접근이 막혀 있어도 persisted 참 pageshow가 던지지 않는다', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError')
    })
    const stop = watchBfcacheReturn()
    expect(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))).not.toThrow()
    stop()
  })
})
