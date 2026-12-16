// 로그인 왕복 초안의 봉투(설계안 1.2절, PRD "초안 저장 원칙").
// 로그인하러 떠나기 직전에 쓰던 제보·신고 초안을 이 탭의 sessionStorage 한 칸에 두고, 돌아와서 한 번 꺼내 쓴다.
// 여기서는 키·버전·종류·작성 회원·저장 시각·30분만 다룬다. 본문(payload)은 모르는 값이고, 형식 검사는 각 feature가 한다.
// 저장소 접근은 모두 감싸서 예외를 밖으로 내지 않는다(저장하지 못해도 로그인은 막지 않는다, P-S-34).

export const LOGIN_DRAFT_KEY = 'pawmap.loginDraft'
export const LOGIN_DRAFT_VERSION = 1
/** 30분. 저장 시각에서 30분 0초까지 유효하고 그 뒤로는 만료다(P-S-32). */
export const LOGIN_DRAFT_TTL_MS = 30 * 60 * 1000

export type LoginDraftKind = 'submission' | 'report'

export type LoginDraftEnvelope = {
  v: typeof LOGIN_DRAFT_VERSION
  kind: LoginDraftKind
  /** 초안을 쓴 회원 id. 돌아온 회원과 다르면 지운다(반목표 6) */
  memberId: number
  /** 저장한 시각(ms) */
  savedAt: number
  /** 각 feature의 초안 본문. 여기서는 검사하지 않는다 */
  payload: unknown
}

export type LoginDraftRead =
  | { status: 'none' }
  | { status: 'invalid' }
  | { status: 'expired' }
  | { status: 'valid'; envelope: LoginDraftEnvelope }

const KINDS: readonly string[] = ['submission', 'report'] satisfies LoginDraftKind[]

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0

/** sessionStorage 속성에 접근하는 것만으로 SecurityError가 날 수 있다. 그러면 저장소가 없는 것으로 본다. */
function storage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

/** 저장본을 지운다. 예외는 삼킨다. */
export function clearLoginDraft(): void {
  try {
    storage()?.removeItem(LOGIN_DRAFT_KEY)
  } catch {
    // 지우지 못해도 돌아와서의 형식 검사·회원 대조·30분이 막는다
  }
}

/**
 * 초안을 저장한다. 새로 저장하면 앞의 것을 덮는다(한 칸, P-C-13).
 * 저장하지 못하면 false를 돌려주고, 남아 있던 이전 저장본을 지워 본다(설계 Q12: 돌아와서 엉뚱한 이전 초안이 되살아나지 않게).
 * 봉투는 필드를 하나씩 골라 만든다. payload도 부르는 쪽이 필드를 골라 만든 값이어야 한다.
 */
export function saveLoginDraft(kind: LoginDraftKind, memberId: number, payload: unknown, now: number): boolean {
  if (!isPositiveInt(memberId)) {
    clearLoginDraft()
    return false
  }
  const envelope: LoginDraftEnvelope = { v: LOGIN_DRAFT_VERSION, kind, memberId, savedAt: now, payload }
  try {
    const store = storage()
    if (!store) return false
    store.setItem(LOGIN_DRAFT_KEY, JSON.stringify(envelope))
    return true
  } catch {
    clearLoginDraft()
    return false
  }
}

/**
 * 저장본을 꺼내 판정한다. 읽기만 하고 지우지 않는다(지울지는 부르는 쪽이 정한다).
 * 봉투 형식이 틀리면 invalid, 30분이 지났으면 expired다. 형식 검사가 먼저다(미래 시각은 invalid).
 */
export function readLoginDraft(now: number): LoginDraftRead {
  let raw: string | null
  try {
    raw = storage()?.getItem(LOGIN_DRAFT_KEY) ?? null
  } catch {
    return { status: 'none' }
  }
  if (raw === null) return { status: 'none' }

  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { status: 'invalid' }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { status: 'invalid' }
  const o = value as Record<string, unknown>
  if (o.v !== LOGIN_DRAFT_VERSION) return { status: 'invalid' }
  if (typeof o.kind !== 'string' || !KINDS.includes(o.kind)) return { status: 'invalid' }
  if (!isPositiveInt(o.memberId)) return { status: 'invalid' }
  if (typeof o.savedAt !== 'number' || !Number.isInteger(o.savedAt) || o.savedAt > now) return { status: 'invalid' }
  if (!('payload' in o)) return { status: 'invalid' }
  if (now - o.savedAt > LOGIN_DRAFT_TTL_MS) return { status: 'expired' }

  return {
    status: 'valid',
    envelope: { v: LOGIN_DRAFT_VERSION, kind: o.kind as LoginDraftKind, memberId: o.memberId, savedAt: o.savedAt, payload: o.payload },
  }
}

/**
 * Q7(기획 확인): 제공자 페이지에서 뒤로 와 bfcache로 복귀하면(`pageshow`의 persisted가 참) 저장본을 지운다.
 * 앱이 다시 마운트되지 않아 화면의 입력이 그대로 있으므로 잃는 것이 없다. 새로 연 경우(persisted 거짓)는 그대로 둔다.
 * 기획 답이 바뀌면 이 함수만 고친다(dev-lead 결재 C6).
 */
export function clearLoginDraftOnBfcacheReturn(event: Pick<PageTransitionEvent, 'persisted'>): void {
  if (event.persisted) clearLoginDraft()
}

/** window의 pageshow에 위 처리를 건다. 돌려준 함수로 뗀다. 앱에 한 번만 건다. */
export function watchBfcacheReturn(): () => void {
  const listener = (event: PageTransitionEvent) => clearLoginDraftOnBfcacheReturn(event)
  window.addEventListener('pageshow', listener)
  return () => window.removeEventListener('pageshow', listener)
}
