import { useCallback, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import type { ReportTargetKey } from './reportedTargetsContext'
import { ReportScopeContext, type ReportInputValues, type ReportNotice } from './reportScopeContext'

export type ReportScopeHandle = {
  /** 지금 열린 신고 입력의 대상·사유·메모. 열린 입력이 없으면 null(로그인 왕복 초안 저장, 설계안 1.4절) */
  readDraft: () => ReportInputValues | null
}

type Props = {
  children: ReactNode
  /** 로그인 왕복 뒤 되살릴 입력(R-09). 처음 값이 들어올 때 한 번만 쓴다(결재 C2-4) */
  restore?: ReportInputValues | null
  /** 이 범위의 신고 버튼을 눌렀을 때 */
  onReportPress?: () => void
  ref?: Ref<ReportScopeHandle>
}

/**
 * 상세 하나 범위의 열린 신고 입력과 결과 띠. 조립 쪽이 장소 ID를 key로 감싼다.
 * 상세를 닫거나 다른 장소로 바뀌면 입력·띠가 확인 없이 함께 사라진다(P-C-10).
 */
export function ReportScope({ children, restore = null, onReportPress, ref }: Props) {
  const [open, setOpen] = useState<ReportTargetKey | null>(null)
  const [notice, setNotice] = useState<ReportNotice | null>(null)
  const [mounted, setMounted] = useState<ReadonlySet<ReportTargetKey>>(() => new Set())
  const [restored, setRestored] = useState<ReportInputValues | null>(null)
  const [restoredBand, setRestoredBand] = useState<ReportTargetKey | null>(null)
  // 열린 입력의 사유·메모 스냅숏. 입력이 이벤트 핸들러·열림/닫힘 이펙트에서 쓰고, 떠날 때 핸들로 읽는다.
  const draftRef = useRef<ReportInputValues | null>(null)
  // 되살리기는 이 범위에서 한 번만 한다. prop 객체가 새로 만들어져 들어와도 다시 열지 않는다(결재 C2-4).
  // 렌더 중 상태 조정이라 StrictMode가 렌더를 두 번 해도 상태 하나로 한 번만 적용된다.
  const [consumed, setConsumed] = useState(false)
  if (restore && !consumed) {
    setConsumed(true)
    setNotice(null)
    setOpen(restore.key)
    setRestored({ key: restore.key, reason: restore.reason, memo: restore.memo })
    setRestoredBand(restore.key)
  }
  // 복원 값과 띠는 그 키의 입력이 열려 있는 동안만 산다. 닫거나 다른 대상을 열면 지운다([닫기] 뒤 다시 열면 빈 입력, P-R-19).
  if (restored && open !== restored.key) {
    setRestored(null)
    setRestoredBand(null)
  }

  useImperativeHandle(ref, () => ({ readDraft: () => draftRef.current }), [])

  const writeDraft = useCallback((key: ReportTargetKey, values: Omit<ReportInputValues, 'key'> | null) => {
    if (values) draftRef.current = { key, ...values }
    else if (draftRef.current?.key === key) draftRef.current = null
  }, [])

  const register = useCallback((key: ReportTargetKey) => {
    setMounted((prev) => new Set(prev).add(key))
    return () =>
      setMounted((prev) => {
        const next = new Set(prev)
        next.delete(key)
        return next
      })
  }, [])

  const closeRestoredBand = useCallback(() => setRestoredBand(null), [])

  const value = useMemo(
    () => ({ open, setOpen, notice, setNotice, mounted, register, restored, restoredBand, closeRestoredBand, writeDraft, onReportPress }),
    [open, notice, mounted, register, restored, restoredBand, closeRestoredBand, writeDraft, onReportPress],
  )
  return <ReportScopeContext value={value}>{children}</ReportScopeContext>
}
