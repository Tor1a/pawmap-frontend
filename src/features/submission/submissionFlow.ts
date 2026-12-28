import {
  ApiError,
  type PlaceSubmissionRequest,
  type PlaceSubmissionRequestCategory,
  type PlaceSubmissionResult,
  type SessionStatus,
  type SubmissionCandidate,
} from '../../shared/api'
import type { LatLng } from '../../shared/lib/geo'
import { EMPTY_REVIEW_FORM, type ReviewFormValues } from '../../shared/lib/reviewValues'
import { validateSubmission, type FieldErrors } from './submissionValues'

// 장소 제보 흐름의 단계 전이(설계 v1 2.2절 + v2 2.2절). 순수 함수만 둔다.
// 세션은 리듀서 밖(훅)에서 읽어 액션에 실어 보낸다. 서버 상태(근처 목록)는 상태에 복사하지 않는다.

export type Draft = {
  name: string
  category: PlaceSubmissionRequestCategory | null
  review: ReviewFormValues
}

/** 제보를 닫고 갈 곳. cancel은 평소 목록으로, place는 그 장소 상세로, submitted는 등록한(연결된) 장소 상세로 간다. */
export type Exit =
  | { kind: 'cancel' }
  | { kind: 'place'; placeId: number; via: 'marker' | 'nearby' }
  /** review: 제보에 입력했던 리뷰 값. 결과 착지에서 "입력한 내용으로 내 리뷰 고치기"(F-S-16)에 쓴다 */
  | { kind: 'submitted'; result: PlaceSubmissionResult; review: ReviewFormValues }

/** 전송 실패 종류. bad=400(A-04), network=네트워크·명세 밖(A-05) */
export type SubmitError = null | 'bad' | 'network'

/** form의 [제보 등록] 위 띠 자리. 401을 받음(C-10) / 비로그인으로 누름(C-01) */
export type AuthNotice = null | 'lost' | 'signInRequired'

type Active = {
  draft: Draft
  /** 있으면 중단 확인(S-14)을 보인다. 확인 뒤 갈 곳이다 */
  confirm?: Exit
  /** 단계 맨 위 C-01 띠로 포커스를 다시 옮기라는 요청 번호 */
  focusTop: number
  /** 근처 조회를 보낸 횟수. 쿼리 키에 넣어 같은 좌표를 다시 확인해도 캐시를 쓰지 않게 한다 */
  attempt: number
  /**
   * 로그인 왕복 뒤 되살린 흐름이면 복원 안내 띠(W-33)를 보인다. pick이면 앞 문장만 쓴다(S-16).
   * 단계 머리가 바뀌거나 중단 확인(S-14)이 뜨면 지우고, 한 번 사라지면 다시 켜지 않는다. undefined면 띠 없음.
   */
  restored?: SubmissionStage
}

/** 로그인하러 떠날 때의 단계. pick: 위치 지정(S-03), nearby: 그 뒤(S-04~S-15, 돌아오면 S-04부터) */
export type SubmissionStage = 'pick' | 'nearby'

/** 로그인하러 떠날 때 저장하고 돌아와 되살리는 값(설계안 1.4절). 근처 후보·오류·확인 상자는 두지 않는다. */
export type SubmissionSnapshot = {
  stage: SubmissionStage
  /** pick이면 떠나는 순간의 지도 중심(핀), nearby면 마지막으로 근처 확인을 보낸 좌표 */
  point: LatLng
  draft: Draft
}

export type Flow =
  | { step: 'idle'; /** 비로그인으로 진입점을 누른 횟수(S-02 띠 포커스 요청 번호). 0이면 띠 없음 */ signInNotice: number }
  | (Active & { step: 'pick' })
  | (Active & {
      step: 'nearby'
      /** 근처 조회를 보낸 좌표 그대로. 전송 좌표는 이 값을 이어받은 form.point다 */
      point: LatLng
      /** 응답 대기 중 세션이 풀려 결과를 버림(S-04 비로그인) */
      discarded: boolean
      /** 결과를 버린 뒤 다시 로그인되어 자동으로 다시 조회함. 이 조회 결과에는 포커스를 옮기지 않는다 */
      resumed: boolean
    })
  | (Active & {
      step: 'form'
      point: LatLng
      auth: AuthNotice
      errors: FieldErrors
      submitError: SubmitError
      /** 검사 실패 때마다 오른다. 첫 오류 항목으로 포커스를 옮기라는 요청 번호 */
      focusError: number
      /** [제보 등록] 위 띠를 띄울 때마다 오른다. 같은 띠여도 다시 포커스하고 다시 읽히게 한다 */
      focusSubmit: number
      /**
       * 마지막으로 보낸 요청의 리뷰 값. 전송 중에도 입력은 잠기지 않으므로(S-10), 성공 때 고치기 폼(F-S-16)에는
       * 응답 시점의 입력이 아니라 이 값을 넘긴다(S-13 "방금 제보에 입력한 리뷰 값").
       */
      sentReview: ReviewFormValues | null
    })

export type FlowAction =
  | { type: 'start'; session: SessionStatus }
  | { type: 'clearSignInNotice' }
  | { type: 'confirmPoint'; center: LatLng; session: SessionStatus }
  | { type: 'retry' }
  | { type: 'enterForm'; session: SessionStatus; view: NearbyView }
  | { type: 'pickNearby'; placeId: number }
  | { type: 'changePoint' }
  | { type: 'requestExit'; exit: Exit }
  | { type: 'discard' }
  | { type: 'keep' }
  | { type: 'sessionLost'; nearbyPending: boolean }
  | { type: 'sessionRegained' }
  | { type: 'edit'; patch: Partial<Draft> }
  | { type: 'submit'; session: SessionStatus }
  | { type: 'submitFailed'; failure: 'bad' | 'network' | 'lost' }
  | { type: 'submitSucceeded'; result: PlaceSubmissionResult }
  | { type: 'closeSubmitBand' }
  /** 로그인 왕복 뒤 되살림. idle에서만 받는다(F-S-23) */
  | ({ type: 'restore' } & SubmissionSnapshot)
  /** 복원 안내 띠 ✕ */
  | { type: 'closeRestoredBand' }

/** 전이 결과. exit가 있으면 흐름을 닫고 그곳으로 가고, request가 있으면 그대로 전송한다. */
export type Transition = { flow: Flow; exit?: Exit; request?: PlaceSubmissionRequest }

export const IDLE: Flow = { step: 'idle', signInNotice: 0 }

export const EMPTY_DRAFT: Draft = { name: '', category: null, review: EMPTY_REVIEW_FORM }

/**
 * 입력한 내용이 있는지(디자인 2.4절). 이름·카테고리·리뷰 항목·후기 중 하나라도 있으면 참이다.
 * 핀 위치만 정한 것은 입력으로 보지 않는다.
 */
export function hasInput(draft: Draft): boolean {
  const { review } = draft
  return (
    draft.name.trim() !== '' ||
    draft.category !== null ||
    review.pets.length > 0 ||
    review.sizes.length > 0 ||
    review.visitedArea !== null ||
    review.revisit !== null ||
    review.comment.trim() !== ''
  )
}

/** 나가기: 입력이 없으면 바로 나가고, 있으면 중단 확인을 띄운다. 확인이 뜨면 복원 안내 띠는 사라진다(S-16). */
function leave(flow: Exclude<Flow, { step: 'idle' }>, exit: Exit): Transition {
  if (hasInput(flow.draft)) return { flow: { ...flow, confirm: exit, restored: undefined } }
  return { flow: IDLE, exit }
}

export function transition(flow: Flow, action: FlowAction): Transition {
  const same = { flow }

  if (flow.step === 'idle') {
    switch (action.type) {
      case 'start':
        if (action.session === 'signedIn') {
          return { flow: { step: 'pick', draft: EMPTY_DRAFT, focusTop: 0, attempt: 0 } }
        }
        // 비로그인이면 시작하지 않고 S-02 띠를 보인다(다시 누르면 다시 포커스). 확인 중이면 진입점이 비활성이다.
        if (action.session === 'signedOut') return { flow: { ...flow, signInNotice: flow.signInNotice + 1 } }
        return same
      case 'clearSignInNotice':
        return flow.signInNotice === 0 ? same : { flow: IDLE }
      case 'restore':
        // 되살린 값은 단계·좌표·입력뿐이다. 근처 후보·오류·확인 상자는 초기값으로 시작한다(F-S-23 "되살리지 않는다").
        // pick: 근처 조회 없음(AC-F-S-23-6). nearby: attempt 1로 같은 좌표에 근처 조회를 한 번 보낸다(AC-F-S-23-1).
        // 입력 단계로 바로 가지 않는다. form은 근처 확인이 성공한 화면의 enterForm으로만 들어간다(반목표 1).
        if (action.stage === 'pick') {
          return { flow: { step: 'pick', draft: action.draft, focusTop: 0, attempt: 0, restored: 'pick' } }
        }
        return {
          flow: {
            step: 'nearby',
            draft: action.draft,
            focusTop: 0,
            attempt: 1,
            point: action.point,
            discarded: false,
            resumed: false,
            restored: 'nearby',
          },
        }
      default:
        return same
    }
  }

  // 중단 확인이 떠 있는 동안에는 확인 상자 동작과 세션 변화·입력 고침만 받는다.
  if (flow.confirm) {
    if (action.type === 'discard') return { flow: IDLE, exit: flow.confirm }
    if (action.type === 'keep') return { flow: { ...flow, confirm: undefined } }
    if (action.type !== 'sessionLost' && action.type !== 'sessionRegained' && action.type !== 'edit') return same
  }

  if (action.type === 'requestExit') return leave(flow, action.exit)
  if (action.type === 'closeRestoredBand') return flow.restored === undefined ? same : { flow: { ...flow, restored: undefined } }

  switch (flow.step) {
    case 'pick':
      if (action.type === 'confirmPoint') {
        // 비로그인이면 요청 없이 단계 맨 위 C-01 띠로 포커스를 옮긴다.
        if (action.session !== 'signedIn') return { flow: { ...flow, focusTop: flow.focusTop + 1 } }
        return {
          flow: {
            step: 'nearby',
            draft: flow.draft,
            focusTop: flow.focusTop,
            attempt: flow.attempt + 1,
            point: action.center,
            discarded: false,
            resumed: false,
          },
        }
      }
      return same

    case 'nearby':
      switch (action.type) {
        case 'retry':
          // 다시 시도는 401이 아닌 실패 화면에만 있다.
          return { flow: { ...flow, attempt: flow.attempt + 1, discarded: false, resumed: false } }
        case 'enterForm':
          // 근처 확인이 성공한 화면(S-05·S-06)에서만 입력으로 간다(반목표 1).
          if (flow.discarded || (action.view !== 'empty' && action.view !== 'list')) return same
          if (action.session !== 'signedIn') return { flow: { ...flow, focusTop: flow.focusTop + 1 } }
          return {
            flow: {
              step: 'form',
              draft: flow.draft,
              focusTop: flow.focusTop,
              attempt: flow.attempt,
              point: flow.point,
              auth: null,
              errors: {},
              submitError: null,
              focusError: 0,
              focusSubmit: 0,
              sentReview: null,
            },
          }
        case 'pickNearby':
          return leave(flow, { kind: 'place', placeId: action.placeId, via: 'nearby' })
        case 'changePoint':
          return { flow: { step: 'pick', draft: flow.draft, focusTop: flow.focusTop, attempt: flow.attempt } }
        case 'sessionLost':
          return action.nearbyPending ? { flow: { ...flow, discarded: true } } : same
        case 'sessionRegained':
          // 결과를 버린 까닭(비로그인)이 없어졌으니 같은 좌표로 다시 확인한다(dev-lead 결재 9.1). 새 문구 없이 S-04부터 다시 거친다.
          return flow.discarded ? { flow: { ...flow, discarded: false, resumed: true, attempt: flow.attempt + 1 } } : same
        default:
          return same
      }

    case 'form':
      switch (action.type) {
        case 'changePoint':
          return { flow: { step: 'pick', draft: flow.draft, focusTop: flow.focusTop, attempt: flow.attempt } }
        case 'edit':
          return { flow: { ...flow, draft: { ...flow.draft, ...action.patch } } }
        case 'submit': {
          const result = validateSubmission(flow.draft, flow.point)
          // 검사 실패: 요청 없이 항목 오류를 보이고 첫 오류 항목으로 포커스한다(반목표 2).
          if (!result.ok) return { flow: { ...flow, errors: result.errors, focusError: flow.focusError + 1 } }
          // 비로그인: 요청 없이 [제보 등록] 바로 위 띠를 C-01로(401 띠가 있었으면 바꾼다).
          if (action.session !== 'signedIn') {
            return { flow: { ...flow, errors: {}, submitError: null, auth: 'signInRequired', focusSubmit: flow.focusSubmit + 1 } }
          }
          return { flow: { ...flow, errors: {}, submitError: null, auth: null, sentReview: flow.draft.review }, request: result.request }
        }
        case 'submitFailed':
          return {
            flow: {
              ...flow,
              auth: action.failure === 'lost' ? 'lost' : null,
              submitError: action.failure === 'lost' ? null : action.failure,
              focusSubmit: flow.focusSubmit + 1,
            },
          }
        case 'submitSucceeded':
          return { flow: IDLE, exit: { kind: 'submitted', result: action.result, review: flow.sentReview ?? flow.draft.review } }
        case 'closeSubmitBand':
          return { flow: { ...flow, auth: null, submitError: null } }
        case 'sessionRegained':
          // 로그인 안내(C-01·C-10)를 띄운 까닭이 없어졌으니 그 띠만 거둔다. 입력·검사 오류·전송 오류 띠는 그대로, 새 문구 없음(nearby 9.1과 같은 원칙).
          return flow.auth === null ? same : { flow: { ...flow, auth: null } }
        default:
          return same
      }
  }
}

/**
 * 로그인하러 떠날 때 저장할 단계·좌표·입력(설계안 1.4절). 제보가 진행 중이 아니면 null.
 * 중단 확인(S-14)이 떠 있어도 그 아래 단계를 따른다(D-17). 입력 단계(전송 중·실패·검사 오류 포함)는 nearby로 저장해
 * 돌아오면 근처 확인부터 다시 거친다. 순수 함수다: 지도 중심은 부르는 쪽이 넘긴다.
 */
export function snapshotOf(flow: Flow, center: LatLng): SubmissionSnapshot | null {
  if (flow.step === 'idle') return null
  if (flow.step === 'pick') return { stage: 'pick', point: center, draft: flow.draft }
  return { stage: 'nearby', point: flow.point, draft: flow.draft }
}

/**
 * 근처 확인 단계에서 보일 화면(설계 v1 2.2 "쿼리 결과" 행 + v2 2.2 세션 행).
 * - checking: S-04 / empty: S-05 / list: S-06 / failed: S-07(400·네트워크)
 * - authLost: S-07 401. 결과를 버린 뒤에도 401이 이긴다
 * - held: 진행 동작이 없는 화면(S-04 비로그인, S-07 비로그인). 단계 맨 위 C-01과 [위치 바꾸기]만 있다
 */
export type NearbyView = 'checking' | 'empty' | 'list' | 'failed' | 'authLost' | 'held'

export type NearbyQueryState = {
  status: 'pending' | 'error' | 'success'
  data?: SubmissionCandidate[]
  error?: unknown
}

export function nearbyView(discarded: boolean, query: NearbyQueryState, session: SessionStatus): NearbyView {
  if (query.status === 'error' && query.error instanceof ApiError && query.error.status === 401) return 'authLost'
  if (discarded) return 'held'
  if (query.status === 'pending') return 'checking'
  if (query.status === 'error') return session === 'signedOut' ? 'held' : 'failed'
  return query.data && query.data.length > 0 ? 'list' : 'empty'
}

/** 단계 맨 위 C-01 띠를 보일지. 세션에서 파생하고 상태에 저장하지 않는다(v2 2.2). 401 화면에서는 C-10이 대신한다. */
export function showsTopSignIn(flow: Flow, session: SessionStatus, view: NearbyView | null): boolean {
  if (flow.step === 'idle' || session !== 'signedOut') return false
  if (view === 'authLost') return false
  if (flow.step === 'form' && flow.auth === 'lost') return false
  return true
}
