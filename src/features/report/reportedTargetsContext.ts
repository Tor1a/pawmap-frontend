import { createContext, useContext } from 'react'
import type { ReportRequestTargetType } from '../../shared/api'

/** 'PLACE:12', 'REVIEW:7' */
export type ReportTargetKey = `${ReportRequestTargetType}:${number}`

export function reportTargetKey(type: ReportRequestTargetType, id: number): ReportTargetKey {
  return `${type}:${id}`
}

export interface ReportedTargetsValue {
  isReported: (key: ReportTargetKey) => boolean
  markReported: (key: ReportTargetKey) => void
}

export const ReportedTargetsContext = createContext<ReportedTargetsValue | null>(null)

/** 이 화면(새로고침 전)에서 201을 받은 신고 대상. ReportedTargetsProvider 안에서만 쓴다. */
export function useReportedTargets(): ReportedTargetsValue {
  const value = useContext(ReportedTargetsContext)
  if (!value) throw new Error('ReportedTargetsProvider 안에서 써야 합니다(App.tsx에서 감싼다).')
  return value
}
