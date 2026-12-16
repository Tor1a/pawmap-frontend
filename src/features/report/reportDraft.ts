import type { ReportRequestReason, ReportRequestTargetType } from '../../shared/api'
import { normalizeSpaces } from '../../shared/lib/text'
import { REPORT_MEMO_MAX, REPORT_REASONS } from './reportValues'

// 로그인 왕복 신고 초안의 본문(설계안 1.2절 "신고 payload"). 봉투(shared/lib/loginDraft)에 실려 sessionStorage에 간다.
// 두는 값: 대상 종류, 대상 id, 장소 id, 사유, 메모, 리뷰면 떠날 때 불러와 둔 리뷰 쪽수(PRD "두는 값: 신고", P-R-20).
// 두지 않는 값: 장소 이름, 리뷰 작성자·내용, 닉네임(P-C-13). 메모는 사용자가 쓴 원문 그대로 둔다(설계 Q4).

/** 떠날 때의 열린 신고 입력. 장소 신고면 targetId가 placeId와 같고 pages가 없다 */
export type ReportSnapshot = {
  targetType: ReportRequestTargetType
  targetId: number
  placeId: number
  reason: ReportRequestReason | null
  memo: string
  /** 리뷰 신고면 떠날 때 불러와 둔 리뷰 목록 쪽수(1 이상) */
  pages?: number
}

export type ReportDraftPayload = ReportSnapshot

const TARGET_TYPES: readonly string[] = ['PLACE', 'REVIEW'] satisfies ReportRequestTargetType[]

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 저장할 입력이 있는지. 사유가 있거나 메모가 공백을 정리한 뒤 비어 있지 않으면 있다(P-R-20, 설계 Q4). */
export function hasReportInput({ reason, memo }: { reason: ReportRequestReason | null; memo: string }): boolean {
  return reason !== null || normalizeSpaces(memo) !== ''
}

/**
 * Q3(기획 확인): 메모가 길이 한도(공백 정리 뒤 200자) 안인지. 떠날 때 거짓이면 저장하지 않고 이전 저장본도 지운다.
 * 돌아와서의 형식 검사(parseReportPayload)도 이 함수를 그대로 쓴다(제보의 fitsSubmissionLimits와 같은 기준).
 */
export function fitsReportLimits({ memo }: { memo: string }): boolean {
  return normalizeSpaces(memo).length <= REPORT_MEMO_MAX
}

/** 저장할 본문을 만든다. 필드를 하나씩 골라 새 객체로 만든다(펼쳐 넣지 않는다, AC-F-R-13-20). */
export function toReportPayload(snapshot: ReportSnapshot): ReportDraftPayload {
  const base = {
    targetType: snapshot.targetType,
    targetId: snapshot.targetId,
    placeId: snapshot.placeId,
    reason: snapshot.reason,
    memo: snapshot.memo,
  }
  return snapshot.targetType === 'REVIEW' ? { ...base, pages: snapshot.pages } : base
}

/**
 * 저장소에서 꺼낸 본문을 검사해 되살릴 값으로 바꾼다. 하나라도 형식에 맞지 않으면 null(P-S-35, AC-F-R-13-22).
 * - 대상 종류는 PLACE·REVIEW. 대상 id·장소 id는 양의 정수. 장소 신고는 대상 id가 장소 id와 같다.
 * - 사유는 없거나(null) 그 대상의 사유 목록 안. 메모는 문자열이고 한도 안.
 * - 리뷰 신고는 pages가 양의 정수. 장소 신고에 pages가 있으면 형식 오류로 본다(저장하는 쪽은 넣지 않는다).
 */
export function parseReportPayload(raw: unknown): ReportSnapshot | null {
  if (!isRecord(raw)) return null
  const { targetType, targetId, placeId, reason, memo, pages } = raw
  if (typeof targetType !== 'string' || !TARGET_TYPES.includes(targetType)) return null
  const type = targetType as ReportRequestTargetType
  if (!isPositiveInt(targetId) || !isPositiveInt(placeId)) return null
  if (reason !== null && (typeof reason !== 'string' || !(REPORT_REASONS[type] as readonly string[]).includes(reason))) return null
  if (typeof memo !== 'string' || !fitsReportLimits({ memo })) return null

  const base = { targetType: type, targetId, placeId, reason: reason as ReportRequestReason | null, memo }
  if (type === 'PLACE') {
    if (targetId !== placeId || 'pages' in raw) return null
    return base
  }
  if (!isPositiveInt(pages)) return null
  return { ...base, pages }
}
