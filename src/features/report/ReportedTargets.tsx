import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { ReportedTargetsContext, type ReportTargetKey } from './reportedTargetsContext'

/**
 * "신고함" 기억(F-R-9). 201을 받은 대상만 메모리에 둔다. 새로고침하면 사라진다(AC-F-R-9-2).
 * App 수준에 두어 장소를 바꾸거나 상세를 닫아도 남는다(R-08).
 */
export function ReportedTargetsProvider({ children }: { children: ReactNode }) {
  const [reported, setReported] = useState<ReadonlySet<ReportTargetKey>>(() => new Set())
  const markReported = useCallback((key: ReportTargetKey) => {
    setReported((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  }, [])
  const value = useMemo(() => ({ isReported: (key: ReportTargetKey) => reported.has(key), markReported }), [reported, markReported])
  return <ReportedTargetsContext value={value}>{children}</ReportedTargetsContext>
}
