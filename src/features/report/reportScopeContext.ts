import { createContext, useContext, type Dispatch, type SetStateAction } from 'react'
import type { ReportRequestReason } from '../../shared/api'
import type { ReportTargetKey } from './reportedTargetsContext'

/** 신고 버튼 아래(또는 옮겨진 자리)의 결과 띠. signIn = C-02, received = C-08, gone = 404(A-12) */
export type ReportNoticeKind = 'signIn' | 'received' | 'gone'

export interface ReportNotice {
  key: ReportTargetKey
  kind: ReportNoticeKind
}

/** 열린 신고 입력의 사유·메모. 로그인 왕복 초안(떠날 때 저장, 돌아와 되살림)에 쓴다 */
export interface ReportInputValues {
  key: ReportTargetKey
  reason: ReportRequestReason | null
  memo: string
}

export interface ReportScopeValue {
  /** 열린 신고 입력(동시에 하나) */
  open: ReportTargetKey | null
  /** 함수형 갱신을 받는다. 늦게 온 응답이 지금 열린 다른 입력을 닫지 않도록 "내가 열려 있을 때만" 닫는 데 쓴다 */
  setOpen: Dispatch<SetStateAction<ReportTargetKey | null>>
  notice: ReportNotice | null
  setNotice: (notice: ReportNotice | null) => void
  /** 지금 화면에 있는 신고 버튼. 대상이 사라지면 띠를 다른 자리로 옮기는 데 쓴다 */
  mounted: ReadonlySet<ReportTargetKey>
  register: (key: ReportTargetKey) => () => void
  /** 로그인 왕복 뒤 되살린 입력값(R-09). 그 키의 입력을 처음 펼칠 때만 쓴다. open이 그 키를 벗어나면 지워진다 */
  restored: ReportInputValues | null
  /** 복원 띠(W-34)를 보일 키. 한 번 사라지면 다시 켜지지 않는다 */
  restoredBand: ReportTargetKey | null
  closeRestoredBand: () => void
  /** 열린 입력의 사유·메모 스냅숏을 적는다. null이면 그 키의 것일 때만 지운다. 렌더 중에는 부르지 않는다 */
  writeDraft: (key: ReportTargetKey, values: Omit<ReportInputValues, 'key'> | null) => void
  /** 이 범위의 신고 버튼을 눌렀을 때(R-10 띠를 내리는 데 쓴다) */
  onReportPress?: () => void
}

export const ReportScopeContext = createContext<ReportScopeValue | null>(null)

export function useReportScope(): ReportScopeValue {
  const value = useContext(ReportScopeContext)
  if (!value) throw new Error('ReportScope 안에서 써야 합니다.')
  return value
}
