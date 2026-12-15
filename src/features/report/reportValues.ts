import { ReportRequestReason, type ReportRequest, type ReportRequestTargetType } from '../../shared/api'
import { normalizeSpaces } from '../../shared/lib/text'
import { memoTooLong, REASON_REQUIRED } from './copy'

export const REPORT_MEMO_MAX = 200

/** 대상별로 고를 수 있는 신고 사유(서버는 대상과 맞지 않으면 400). 화면에 이 순서로 보인다. */
export const REPORT_REASONS: Record<ReportRequestTargetType, readonly ReportRequestReason[]> = {
  PLACE: [ReportRequestReason.NOT_EXIST, ReportRequestReason.PETS_NOT_ALLOWED, ReportRequestReason.DUPLICATE, ReportRequestReason.OTHER],
  REVIEW: [ReportRequestReason.ABUSIVE, ReportRequestReason.ADVERTISEMENT, ReportRequestReason.UNRELATED, ReportRequestReason.OTHER],
}

export interface ReportFieldErrors {
  reason?: string
  memo?: string
}

export type ReportValidation = { ok: true; request: ReportRequest } | { ok: false; errors: ReportFieldErrors }

/** 신고 입력 검사. 틀린 항목을 모두 돌려준다(R-03: 둘 다 틀리면 둘 다 보인다). */
export function validateReport(
  target: { type: ReportRequestTargetType; id: number },
  reason: ReportRequestReason | null,
  memo: string,
): ReportValidation {
  const errors: ReportFieldErrors = {}
  if (reason === null || !REPORT_REASONS[target.type].includes(reason)) errors.reason = REASON_REQUIRED
  // 서버처럼 앞뒤 공백을 지우고 연속 공백을 하나로 줄인 뒤 센다.
  const normalized = normalizeSpaces(memo)
  if (normalized.length > REPORT_MEMO_MAX) errors.memo = memoTooLong(REPORT_MEMO_MAX)
  if (errors.reason || errors.memo || reason === null) return { ok: false, errors }
  return {
    ok: true,
    request: { targetType: target.type, targetId: target.id, reason, ...(normalized ? { memo: normalized } : {}) },
  }
}
