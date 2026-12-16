// 신고 문구(명세 R.5). 테스트는 이 상수를 import하지 않고 글자 그대로 단언한다.
// 숨김 기준 인원은 어느 문구에도 넣지 않는다(P-R-15).
import { ApiError, type ReportRequestReason, type ReportRequestTargetType } from '../../shared/api'
import { AUTH_LOST } from '../../shared/ui/copy'

/** C-12 보이는 버튼 글자 */
export const REPORT_BUTTON = { PLACE: '장소 신고', REVIEW: '신고' } as const
/** C-12 "신고함" (앞 기호는 색 외 구분 수단) */
export const REPORTED_BUTTON = '✓ 신고함'

/** W-26 신고 버튼 접근 가능한 이름 */
export function reportButtonLabel(type: ReportRequestTargetType, subject: string, reported: boolean): string {
  const base = type === 'PLACE' ? `${subject} 장소 신고` : `${subject}님의 리뷰 신고`
  return reported ? `${base}함` : base
}

/** C-02 */
export const SIGN_IN_TO_REPORT = "신고하려면 위의 '로그인'을 눌러 주세요."
/** C-08 */
export const REPORT_RECEIVED = '신고가 접수됐어요.'
/** C-09 */
export const REPORTED_PLACE_HIDDEN = '신고가 접수되어 이 장소는 이제 지도에 보이지 않아요.'

/** W-34 로그인 왕복 뒤 신고 입력 복원 안내(R-09) */
export const REPORT_RESTORED = '로그인 전에 쓰던 신고를 불러왔어요. 내용을 확인하고 보내 주세요.'
/** W-35 신고 복원 불가 안내(R-10 네 경우). 원인을 말하지 않는다 */
export const REPORT_RESTORE_FAILED = '로그인 전에 쓰던 신고를 불러오지 못했어요.'

/** W-32 입력 상자 이름(화면 밖) */
export const REPORT_FORM_LABEL = { PLACE: '장소 신고 입력', REVIEW: '리뷰 신고 입력' } as const
/** W-30 숨김 규칙 알림(숫자 없음) */
export const REPORT_RULE = {
  PLACE: '신고가 쌓이면 이 장소는 지도에서 보이지 않게 돼요.',
  REVIEW: '신고가 쌓이면 이 리뷰는 다른 사람에게 보이지 않게 돼요.',
} as const
/** W-27 */
export const REASON_LEGEND = '신고 사유'
/** W-29 "기타" 도움말 */
export const OTHER_REASON_HELP = '어떤 문제인지 메모로 알려 주시면 확인에 도움이 돼요.'
/** W-28 */
export const MEMO_LABEL = '메모 (선택)'
/** W-31 */
export const SUBMIT_BUTTON = '신고 보내기'
export const SUBMITTING_BUTTON = '보내는 중…'
export const CLOSE_BUTTON = '닫기'

/** 사유 표시 이름(명세 R.4) */
export const REASON_LABEL: Record<ReportRequestReason, string> = {
  NOT_EXIST: '없는 곳',
  PETS_NOT_ALLOWED: '동반 불가',
  DUPLICATE: '중복',
  ABUSIVE: '욕설·비방',
  ADVERTISEMENT: '광고',
  UNRELATED: '관계없는 내용',
  OTHER: '기타',
}

/** A-08 */
export const REASON_REQUIRED = '신고 사유를 골라 주세요.'
/** A-09 */
export function memoTooLong(max: number): string {
  return `메모는 ${max}자까지 쓸 수 있어요.`
}

/** A-12 (대상별) */
export const REPORT_TARGET_GONE = {
  PLACE: '이미 숨겨졌거나 없어진 장소예요.',
  REVIEW: '이미 숨겨졌거나 없어진 리뷰예요.',
} as const

/** 신고 거절·실패 문구(명세 R-07). 응답 코드가 없으면(네트워크) A-10 */
export function reportErrorMessage(error: unknown, type: ReportRequestTargetType): string {
  const status = error instanceof ApiError ? error.status : null
  switch (status) {
    case 403: // A-11
      return type === 'PLACE' ? '내가 제보한 장소는 신고할 수 없어요.' : '내가 쓴 리뷰는 신고할 수 없어요.'
    case 409: // A-13, A-14
      return type === 'PLACE' ? '이미 신고한 장소예요.' : '이미 신고한 리뷰예요.'
    case 404:
      return REPORT_TARGET_GONE[type]
    case 401: // C-10
      return AUTH_LOST
    default: // A-10: 400, 명세 밖 응답, 네트워크
      return '신고하지 못했어요. 잠시 후 다시 시도해 주세요.'
  }
}
