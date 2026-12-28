import { useEffect, useId, useRef } from 'react'
import { useSession, type ReportRequestTargetType } from '../../shared/api'
import { LoginStart } from '../../shared/ui/LoginStart'
import { NoticeBand } from '../../shared/ui/NoticeBand'
import { REPORT_BUTTON, REPORT_RECEIVED, REPORT_RESTORED, REPORT_TARGET_GONE, REPORTED_BUTTON, reportButtonLabel, SIGN_IN_TO_REPORT } from './copy'
import { reportTargetKey, useReportedTargets } from './reportedTargetsContext'
import { ReportForm, type ReportFormHandle } from './ReportForm'
import { useReportScope, type ReportNotice } from './reportScopeContext'
import { useReport } from './useReport'
import './report.css'

export interface ReportTarget {
  type: ReportRequestTargetType
  id: number
  /** 재조회 범위. 장소면 id와 같다 */
  placeId: number
  /** 접근 가능한 이름에 넣는 대상 이름. 장소 이름 또는 리뷰 작성자 닉네임 */
  subject: string
}

const NOTICE_TEXT: Record<ReportNotice['kind'], (type: ReportRequestTargetType) => string> = {
  signIn: () => SIGN_IN_TO_REPORT,
  received: () => REPORT_RECEIVED,
  gone: (type) => REPORT_TARGET_GONE[type],
}

/** 신고 결과 띠(C-02 정보 + [로그인], C-08 성공, A-12 오류). 버튼 아래나 옮겨진 자리에 쓴다. */
export function ReportNoticeBand({ notice, type, onClose, className }: { notice: ReportNotice; type: ReportRequestTargetType; onClose: () => void; className?: string }) {
  const textId = useId()
  const tone = notice.kind === 'signIn' ? 'info' : notice.kind === 'received' ? 'success' : 'error'
  return (
    // 비로그인 안내(R-01)는 누른 버튼에 포커스를 둔 채 읽히게 하고, 결과 띠(R-05~R-07)는 띠로 포커스를 옮긴다.
    <NoticeBand
      tone={tone}
      focusOnMount={notice.kind !== 'signIn'}
      onClose={onClose}
      className={className}
      actions={notice.kind === 'signIn' ? <LoginStart describedBy={textId} /> : undefined}
    >
      <p id={textId}>{NOTICE_TEXT[notice.kind](type)}</p>
    </NoticeBand>
  )
}

/**
 * 로그인 왕복 뒤 되살린 신고 입력 바로 위의 복원 띠(R-09, W-34). 입력 상자 밖에 둔다.
 * 나타날 때 한 번 띠로 포커스를 옮기고(스크롤 없이), 띠 맨 위가 보이는 영역 맨 위에 오게 스크롤한다(scroll-margin-top 8px).
 * NoticeBand의 focusOnMount는 스크롤을 막지 않아 쓰지 않는다.
 */
function RestoredReportBand({ onClose }: { onClose: () => void }) {
  const bandRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const band = bandRef.current
    band?.focus({ preventScroll: true })
    band?.scrollIntoView?.({ block: 'start' })
  }, [])
  return (
    <NoticeBand ref={bandRef} tone="info" className="report-restored" onClose={onClose}>
      <p>{REPORT_RESTORED}</p>
    </NoticeBand>
  )
}

/**
 * 신고 버튼과 그 아래 펼치는 입력·결과 띠(R-00~R-08). 장소는 "장소 신고" 줄, 리뷰는 review__actions 줄에 놓인다.
 * ReportScope(상세 하나)와 ReportedTargetsProvider(App) 안에서 쓴다.
 */
export function ReportControl({ target }: { target: ReportTarget }) {
  const key = reportTargetKey(target.type, target.id)
  const status = useSession((s) => s.status)
  const { isReported } = useReportedTargets()
  const scope = useReportScope()
  const report = useReport()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const formRef = useRef<ReportFormHandle>(null)
  const reported = isReported(key)
  const isOpen = scope.open === key && !reported
  const notice = scope.notice?.key === key ? scope.notice : null
  const { register, setNotice } = scope
  const signInNoticeShown = notice?.kind === 'signIn'

  useEffect(() => register(key), [register, key])

  // 비로그인 안내를 띄운 뒤 같은 상세에서 세션이 돌아오면 그 안내([로그인] 포함)만 거둔다(추가 리뷰 2).
  useEffect(() => {
    if (status === 'signedIn' && signInNoticeShown) setNotice(null)
  }, [status, signInNoticeShown, setNotice])

  const focusButton = () => buttonRef.current?.focus()

  const press = () => {
    if (reported || report.isPending) return
    scope.onReportPress?.()
    if (status === 'signedOut') {
      // 입력을 열지 않고 버튼 아래 C-02. 요청 없음(R-01).
      scope.setOpen(null)
      scope.setNotice({ key, kind: 'signIn' })
      return
    }
    scope.setNotice(null)
    // 다른 입력이 열려 있으면 버리고 이것을 연다. 같은 버튼을 다시 누르면 닫는다.
    scope.setOpen(isOpen ? null : key)
  }

  const button = reported ? (
    <button
      ref={buttonRef}
      type="button"
      className="review-button review-button--touch review-button--done"
      aria-disabled="true"
      aria-label={reportButtonLabel(target.type, target.subject, true)}
    >
      {REPORTED_BUTTON}
    </button>
  ) : (
    <button
      ref={buttonRef}
      type="button"
      className="review-button review-button--touch"
      aria-label={reportButtonLabel(target.type, target.subject, false)}
      aria-expanded={isOpen}
      disabled={status === 'unknown' || report.isPending}
      aria-busy={status === 'unknown' || undefined}
      onClick={press}
    >
      {REPORT_BUTTON[target.type]}
    </button>
  )

  // 되살린 값은 그 키의 입력을 처음 펼칠 때만 쓴다(R-09). 복원 띠는 입력 상자 밖 바로 위다.
  const restoredValues = isOpen && scope.restored?.key === key ? scope.restored : undefined
  const showRestoredBand = isOpen && scope.restoredBand === key

  const below = isOpen ? (
    <>
      {showRestoredBand && (
        <RestoredReportBand
          onClose={() => {
            scope.closeRestoredBand()
            formRef.current?.focusReason()
          }}
        />
      )}
      <ReportForm
        ref={formRef}
        target={target}
        report={report}
        initialValues={restoredValues}
        scrollOnOpen={!showRestoredBand}
        onSubmitPressed={scope.closeRestoredBand}
        // 사유·메모 스냅숏(로그인 왕복 초안). 닫히면 자기 키일 때만 비운다.
        onDraftChange={(values) => scope.writeDraft(key, values)}
        // 응답은 입력을 닫은 뒤에도 온다. 그사이 다른 대상의 입력을 열었으면 그 입력은 닫지 않는다(Codex 리뷰 2).
        onReceived={() => {
          scope.setOpen((cur) => (cur === key ? null : cur))
          scope.setNotice({ key, kind: 'received' })
        }}
        onGone={() => {
          scope.setOpen((cur) => (cur === key ? null : cur))
          scope.setNotice({ key, kind: 'gone' })
        }}
        onClose={() => scope.setOpen(null)}
        focusReportButton={focusButton}
      />
    </>
  ) : notice ? (
    <ReportNoticeBand
      notice={notice}
      type={target.type}
      onClose={() => {
        scope.setNotice(null)
        focusButton()
      }}
    />
  ) : null

  if (target.type === 'PLACE') {
    return (
      <div className="report-row">
        {button}
        {below}
      </div>
    )
  }
  return (
    <>
      <div className="review__actions">{button}</div>
      {below}
    </>
  )
}
