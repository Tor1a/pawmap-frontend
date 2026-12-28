import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useRef } from 'react'
import { startLogin, type Provider } from './features/auth/loginUrl'
import { readCachedMemberId, useCurrentMemberCheck } from './features/auth/useAuthActions'
import { fitsSubmissionLimits, parseSubmissionPayload, toSubmissionPayload } from './features/submission/submissionDraft'
import { fitsReportLimits, hasReportInput, parseReportPayload, toReportPayload, type ReportSnapshot } from './features/report/reportDraft'
import type { SubmissionSnapshot } from './features/submission/submissionFlow'
import { useSession } from './shared/api'
import { clearLoginDraft, readLoginDraft, saveLoginDraft, type LoginDraftEnvelope, type LoginDraftKind } from './shared/lib/loginDraft'

// 로그인 왕복 초안(설계안 1.4·1.5절)을 조립한다. 봉투(shared/lib/loginDraft)와 각 feature의 본문 검사를 여기서 잇는다.
// - 떠날 때: 모든 로그인 입구(머리·띠·안내 옆 [로그인])에서 제공자를 고르는 순간 한 곳에서 저장한다(onLogin).
// - 돌아왔을 때: 마운트 → 로그인 확인 → 회원 응답 → 회원 대조 → 저장본 삭제 → 그리기. 이 탭에서 한 번만 판단한다.
// 저장소 읽기·지우기는 이펙트와 이벤트 핸들러에서만 한다(결재 C2-1).

/** 떠날 때 만든 초안. fits가 거짓이면 길이 한도를 넘은 것이다(설계 Q3). */
type Departure = { kind: LoginDraftKind; payload: unknown; fits: boolean }

type Options = {
  /** 진행 중인 제보의 스냅숏. 제보 중이 아니면 null */
  readSubmission: () => SubmissionSnapshot | null
  /** 판단을 통과한 제보 초안을 그린다(S-16) */
  restoreSubmission: (snapshot: SubmissionSnapshot) => void
  /** 열린 신고 입력의 스냅숏. 열린 입력이 없으면 null */
  readReport: () => ReportSnapshot | null
  /** 판단을 통과한 신고 초안으로 상세를 열고 복원을 시작한다(R-09·R-10) */
  restoreReport: (snapshot: ReportSnapshot) => void
  /** 판단 전에 사용자가 제보를 시작했거나 장소를 열었는지(설계 Q6) */
  isBusy: () => boolean
}

/**
 * 떠날 때 저장할 초안을 고른다(설계안 1.4절 1·2단계).
 * 제보가 진행 중이면 제보다(신고 입력은 제보 중에 열려 있을 수 없다, P-C-12).
 * 아니면 열린 신고 입력을 본다. 사유도 메모도 없으면 만들지 않는다(P-R-20).
 */
function departureOf({ readSubmission, readReport }: Options): Departure | null {
  const snapshot = readSubmission()
  if (snapshot) {
    const payload = toSubmissionPayload(snapshot)
    return { kind: 'submission', payload, fits: fitsSubmissionLimits(payload) }
  }
  const report = readReport()
  if (report && hasReportInput(report)) {
    const payload = toReportPayload(report)
    return { kind: 'report', payload, fits: fitsReportLimits(payload) }
  }
  return null
}

export function useLoginDraft(options: Options) {
  const { restoreSubmission, restoreReport, isBusy } = options
  const queryClient = useQueryClient()
  const session = useSession((s) => s.status)
  const member = useCurrentMemberCheck()
  const memberId = member.status === 'ready' ? member.memberId : null
  // 이 탭(이 마운트)에서 판단을 마쳤는지. cleanup에서 되돌리지 않는다(결재 C2-2: 저장본은 이미 지워졌다).
  const decidedRef = useRef(false)

  // ① 마운트 직후: 형식이 틀렸거나 30분이 지난 저장본은 세션과 상관없이 바로 지운다(안내 없음).
  useEffect(() => {
    const read = readLoginDraft(Date.now())
    if (read.status === 'invalid' || read.status === 'expired') clearLoginDraft()
  }, [])

  /** ④⑤ 판단과 그리기. 읽기 → 지우기 → 그리기를 한 동기 구간에서 끝낸다(결재 C2-2). */
  const decide = useEffectEvent((currentMemberId: number) => {
    decidedRef.current = true
    // ②③을 기다리는 사이 30분이 지났을 수 있어 다시 읽는다.
    const read = readLoginDraft(Date.now())
    if (read.status === 'none') return
    clearLoginDraft()
    if (read.status !== 'valid') return
    if (read.envelope.memberId !== currentMemberId) return
    if (isBusy()) return
    dispatch(read.envelope, { restoreSubmission, restoreReport })
  })

  // ② 세션 확인 중이면 기다리고, 비로그인이면 아무것도 하지 않는다(저장본 유지, P-S-33).
  // ③ 회원 응답을 기다린다. 조회가 실패하면 판단을 보류하고 저장본을 둔다(설계 Q5).
  useEffect(() => {
    if (decidedRef.current || session !== 'signedIn' || memberId === null) return
    decide(memberId)
  }, [session, memberId])

  /**
   * 로그인하러 떠나기 직전에 초안을 저장한다(설계안 1.4절). 예외를 밖으로 내지 않는다.
   * 만들 초안이 없으면 아무것도 하지 않는다(기존 저장본도 그대로, AC-F-S-23-25).
   */
  const saveOnDeparture = () => {
    try {
      const departure = departureOf(options)
      if (!departure) return
      const author = readCachedMemberId(queryClient)
      // 작성 회원을 모르거나(P-S-34) 길이 한도를 넘으면(Q3) 저장하지 않고, 엉뚱한 이전 초안이 되살아나지 않게 지운다.
      if (author === null || !departure.fits) {
        clearLoginDraft()
        return
      }
      saveLoginDraft(departure.kind, author, departure.payload, Date.now())
    } catch {
      // 초안을 만들다 실패해도 로그인은 막지 않는다(P-S-34). 이전 저장본은 지워 본다(설계 Q12와 같은 이유).
      clearLoginDraft()
    }
  }

  /** 모든 로그인 입구의 제공자 버튼. 저장이 어떻게 끝나든 로그인을 시작한다(결재 C3). */
  const onLogin = (provider: Provider) => {
    try {
      saveOnDeparture()
    } finally {
      startLogin(provider)
    }
  }

  return { onLogin }
}

/** ⑤ 종류에 따라 나눠 보낸다. 본문 형식이 틀리면 그리지 않는다(저장본은 이미 지웠다, P-S-35·AC-F-R-13-22). */
function dispatch(envelope: LoginDraftEnvelope, handlers: Pick<Options, 'restoreSubmission' | 'restoreReport'>) {
  if (envelope.kind === 'submission') {
    const snapshot = parseSubmissionPayload(envelope.payload)
    if (snapshot) handlers.restoreSubmission(snapshot)
    return
  }
  const report = parseReportPayload(envelope.payload)
  if (report) handlers.restoreReport(report)
}
