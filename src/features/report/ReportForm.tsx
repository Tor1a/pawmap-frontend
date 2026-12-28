import { useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react'
import { ApiError, useSession, type ReportRequestReason } from '../../shared/api'
import { normalizeSpaces } from '../../shared/lib/text'
import { FieldError } from '../../shared/ui/FieldError'
import { LoginStart } from '../../shared/ui/LoginStart'
import { NoticeBand } from '../../shared/ui/NoticeBand'
import {
  CLOSE_BUTTON,
  MEMO_LABEL,
  OTHER_REASON_HELP,
  REASON_LABEL,
  REASON_LEGEND,
  REPORT_FORM_LABEL,
  REPORT_RULE,
  reportErrorMessage,
  SIGN_IN_TO_REPORT,
  SUBMIT_BUTTON,
  SUBMITTING_BUTTON,
} from './copy'
import { REPORT_MEMO_MAX, REPORT_REASONS, validateReport, type ReportFieldErrors } from './reportValues'
import type { ReportTarget } from './ReportControl'
import type { useReport } from './useReport'

type Props = {
  target: ReportTarget
  report: ReturnType<typeof useReport>
  /** 접수(201) */
  onReceived: () => void
  /** 404: 입력을 닫고 띠를 옮긴다 */
  onGone: () => void
  onClose: () => void
  /** 띠를 닫은 뒤 포커스를 돌려줄 신고 버튼 */
  focusReportButton: () => void
  /** 처음 사유·메모(로그인 왕복 뒤 되살린 값, R-09). 두 useState의 초기값으로만 쓴다 */
  initialValues?: { reason: ReportRequestReason | null; memo: string }
  /** 열 때 입력이 보이도록 스크롤할지. 복원 띠가 스크롤을 맡을 때는 끈다(설계안 3.3절) */
  scrollOnOpen?: boolean
  /** [신고 보내기]를 누른 순간(검사·전송보다 먼저). 복원 띠를 내리는 데 쓴다 */
  onSubmitPressed?: () => void
  /** 사유·메모가 바뀔 때(열릴 때 포함). 닫히면(언마운트) null. 로그인 왕복 초안 스냅숏에 쓴다 */
  onDraftChange?: (values: { reason: ReportRequestReason | null; memo: string } | null) => void
  ref?: Ref<ReportFormHandle>
}

export type ReportFormHandle = {
  /** 선택된 사유로 포커스를 옮긴다. 사유가 없으면 첫 사유(R-09 띠 ✕) */
  focusReason: () => void
}

/** 신고 입력(R-02~R-04, R-07). 사유·메모는 여기 useState라 닫으면 버려진다(P-R-19). */
export function ReportForm({
  target,
  report,
  onReceived,
  onGone,
  onClose,
  focusReportButton,
  initialValues,
  scrollOnOpen = true,
  onSubmitPressed,
  onDraftChange,
  ref,
}: Props) {
  const signedOut = useSession((s) => s.status === 'signedOut')
  const [reason, setReason] = useState<ReportRequestReason | null>(initialValues?.reason ?? null)
  const [memo, setMemo] = useState(initialValues?.memo ?? '')
  const [errors, setErrors] = useState<ReportFieldErrors>({})
  // 오류 값은 mutation(report.error)에서 읽고, 이 입력에서 보일지만 여기 둔다.
  // mutation은 ReportControl에 있어 입력을 닫았다 열어도 남으므로, 이 입력에서 보낸 뒤에만 보인다.
  const [showError, setShowError] = useState(false)
  const [pressedWhileSignedOut, setPressedWhileSignedOut] = useState(false)
  const [bandDismissed, setBandDismissed] = useState(false)
  // 같은 띠가 이미 있어도 다시 붙여 포커스를 옮기고 스크린리더가 다시 읽게 한다.
  const [bandSeq, setBandSeq] = useState(0)
  const sending = useRef(false)
  const formRef = useRef<HTMLFormElement>(null)
  const firstReasonRef = useRef<HTMLInputElement>(null)
  const memoRef = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const reasonErrorId = `${id}-reason-error`
  const memoErrorId = `${id}-memo-error`
  const bandTextId = `${id}-band`

  // 세션이 바뀌면 닫아 둔 띠를 다시 보인다. 다시 로그인하면(signedIn이 되는 순간) 지난 401 안내와 비로그인 누름 표시도 지운다.
  useEffect(
    () =>
      useSession.subscribe((state, prev) => {
        if (state.status !== prev.status) setBandDismissed(false)
        if (state.status === 'signedIn' && prev.status !== 'signedIn') {
          setShowError(false)
          setPressedWhileSignedOut(false)
        }
      }),
    [],
  )

  // 열 때 입력이 보이도록 스크롤한다(R.2, N-05). 복원 띠가 있으면 띠가 스크롤을 맡는다.
  useEffect(() => {
    if (scrollOnOpen) formRef.current?.scrollIntoView?.({ block: 'nearest' })
    // 열릴 때 한 번만 본다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 열린 동안의 사유·메모를 초안 스냅숏으로 알린다. 열릴 때 처음 값을 알리고, 닫히면 null을 알린다.
  useEffect(() => {
    onDraftChange?.({ reason, memo })
    return () => onDraftChange?.(null)
    // 열림·닫힘에만 건다. 입력이 바뀔 때는 이벤트 핸들러가 알린다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      focusReason: () => {
        const checked = formRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')
        ;(checked ?? firstReasonRef.current)?.focus()
      },
    }),
    [],
  )

  const changeReason = (value: ReportRequestReason) => {
    setReason(value)
    onDraftChange?.({ reason: value, memo })
  }

  const changeMemo = (value: string) => {
    setMemo(value)
    onDraftChange?.({ reason, memo: value })
  }

  // 404는 입력을 닫고 띠를 옮기므로(onGone) 여기서는 보이지 않는다.
  const lastError = showError && report.error && !(report.error instanceof ApiError && report.error.status === 404) ? report.error : null
  const lastStatus = lastError instanceof ApiError ? lastError.status : null
  // login이면 띠 안에 [로그인]을 둔다(C-02, 401의 C-10). 403·409·네트워크 오류 띠에는 두지 않는다.
  const band: { tone: 'info' | 'error'; text: string; login: boolean } | null = bandDismissed
    ? null
    : pressedWhileSignedOut || (signedOut && lastStatus !== 401)
      ? { tone: 'info', text: SIGN_IN_TO_REPORT, login: true }
      : lastError !== null
        ? { tone: 'error', text: reportErrorMessage(lastError, target.type), login: lastStatus === 401 }
        : null

  const showBandAgain = () => {
    setBandDismissed(false)
    setBandSeq((n) => n + 1)
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (report.isPending || sending.current) return
    onSubmitPressed?.()
    if (signedOut) {
      // 요청을 보내지 않고 보내기 바로 위 C-02 띠로 포커스를 옮긴다.
      setPressedWhileSignedOut(true)
      showBandAgain()
      return
    }
    const result = validateReport(target, reason, memo)
    if (!result.ok) {
      setErrors(result.errors)
      if (result.errors.reason) firstReasonRef.current?.focus()
      else memoRef.current?.focus()
      return
    }
    setErrors({})
    setShowError(true)
    setBandDismissed(false)
    sending.current = true
    report.mutate(
      { request: result.request, placeId: target.placeId },
      {
        onSuccess: onReceived,
        onError: (error) => {
          if (error instanceof ApiError && error.status === 404) {
            onGone()
            return
          }
          // 전송 중 로그아웃했다가 다시 로그인되면 구독이 showError를 내렸을 수 있다. 이 요청의 실패는 보인다(검토 #21).
          setShowError(true)
          showBandAgain()
        },
        onSettled: () => {
          sending.current = false
        },
      },
    )
  }

  const pending = report.isPending
  const memoLength = normalizeSpaces(memo).length

  return (
    <form ref={formRef} className="review-form report-form" aria-label={REPORT_FORM_LABEL[target.type]} onSubmit={submit} noValidate>
      <p className="report-form__rule">{REPORT_RULE[target.type]}</p>
      <fieldset className="review-form__group" aria-describedby={errors.reason ? reasonErrorId : undefined}>
        <legend>{REASON_LEGEND}</legend>
        {REPORT_REASONS[target.type].map((value, i) => (
          <label key={value} className="review-form__choice review-form__choice--touch">
            <input
              ref={i === 0 ? firstReasonRef : undefined}
              type="radio"
              name={`${id}-reason`}
              value={value}
              checked={reason === value}
              onChange={() => changeReason(value)}
            />
            {REASON_LABEL[value]}
          </label>
        ))}
      </fieldset>
      {errors.reason && <FieldError id={reasonErrorId}>{errors.reason}</FieldError>}
      {reason === 'OTHER' && <p className="report-form__help">{OTHER_REASON_HELP}</p>}
      <label className="review-form__comment">
        {MEMO_LABEL}
        <textarea
          ref={memoRef}
          value={memo}
          rows={2}
          aria-invalid={errors.memo ? true : undefined}
          aria-describedby={errors.memo ? memoErrorId : undefined}
          onChange={(e) => changeMemo(e.target.value)}
        />
        <span className="review-form__count" aria-hidden="true">
          {memoLength}/{REPORT_MEMO_MAX}
        </span>
      </label>
      {errors.memo && <FieldError id={memoErrorId}>{errors.memo}</FieldError>}
      {band && (
        <NoticeBand
          key={bandSeq}
          tone={band.tone}
          focusOnMount={bandSeq > 0}
          onClose={() => {
            setBandDismissed(true)
            focusReportButton()
          }}
          actions={band.login ? <LoginStart describedBy={bandTextId} /> : undefined}
        >
          <p id={bandTextId}>{band.text}</p>
        </NoticeBand>
      )}
      <div className="review-form__actions">
        <button type="submit" className="review-button review-button--primary review-button--touch" disabled={pending} aria-busy={pending || undefined}>
          {pending ? SUBMITTING_BUTTON : SUBMIT_BUTTON}
        </button>
        <button type="button" className="review-button review-button--touch" disabled={pending} onClick={onClose}>
          {CLOSE_BUTTON}
        </button>
      </div>
    </form>
  )
}
