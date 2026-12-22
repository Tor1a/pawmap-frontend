import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useEffect, useImperativeHandle, useMemo, useRef, type Ref, type RefObject } from 'react'
import { PlaceDetail, type PlaceDetailHandle } from './features/place/PlaceDetail'
import { usePlaceDetail } from './features/place/usePlaceDetail'
import { PlaceHiddenNotice } from './features/report/PlaceHiddenNotice'
import { REPORT_RESTORE_FAILED } from './features/report/copy'
import { ReportControl } from './features/report/ReportControl'
import type { ReportSnapshot } from './features/report/reportDraft'
import { reportTargetKey, useReportedTargets } from './features/report/reportedTargetsContext'
import { PlaceTopReportNotice, ReviewListReportNotice } from './features/report/ReportNotices'
import { ReportScope, type ReportScopeHandle } from './features/report/ReportScope'
import { ReviewSection } from './features/review/ReviewSection'
import { reviewListQueryKey } from './features/review/useReviews'
import { LANDING } from './features/submission/copy'
import { ApiError, useSession, type ReportRequestTargetType } from './shared/api'
import { NoticeBand } from './shared/ui/NoticeBand'
import { useLandingView, type Landing } from './useLanding'
import { useReportRestore, type ReportRestore } from './useReportRestore'

/** 상세 묶음 핸들. 머리 포커스와 로그인 왕복 신고 초안 읽기 */
export type SidebarDetailHandle = PlaceDetailHandle & {
  /** 열린 신고 입력의 초안 스냅숏. 리뷰면 지금 불러와 둔 리뷰 쪽수를 붙인다. 열린 입력이 없으면 null(설계안 1.4절) */
  readReportDraft: () => ReportSnapshot | null
}

type Props = {
  placeId: number
  onClose: () => void
  /** 제보 결과 착지. 이 장소의 것일 때만 띠를 그린다 */
  landing?: Landing
  /** 결과 띠 ✕ */
  onCloseLanding?: () => void
  /** 띠의 [입력한 내용으로 내 리뷰 고치기] */
  onEditLanding?: () => void
  /** 로그인 왕복 뒤 이 장소에서 되살릴 신고(R-09·R-10). 다른 장소의 것이면 쓰지 않는다 */
  reportRestore?: ReportRestore | null
  /** R-10 띠를 닫거나 이 상세에서 신고 버튼을 눌렀을 때 복원 요청을 내린다 */
  onCloseReportRestore?: () => void
  /** 상세 위에 놓인 다른 띠(S-02)를 닫을 때 조립 화면이 상세 머리로 포커스를 돌려주는 데 쓴다 */
  ref?: Ref<SidebarDetailHandle>
  /** 모바일 시트 머리 줄의 [✕]. PlaceDetail에 그대로 넘긴다(C1-0 v3 F-1). 머리 줄은 여기서 그리지 않는다 */
  externalCloseRef?: RefObject<HTMLButtonElement | null>
}

// 장소 상세 묶음: 장소(features/place), 리뷰(features/review), 신고(features/report)를 조립한다.
export function SidebarDetail({
  placeId,
  onClose,
  landing = null,
  onCloseLanding,
  onEditLanding,
  reportRestore = null,
  onCloseReportRestore,
  ref,
  externalCloseRef,
}: Props) {
  const queryClient = useQueryClient()
  const detailRef = useRef<PlaceDetailHandle>(null)
  const scopeRef = useRef<ReportScopeHandle>(null)
  useImperativeHandle(
    ref,
    () => ({
      focusHead: () => detailRef.current?.focusHead(),
      readReportDraft: () => {
        const draft = scopeRef.current?.readDraft()
        if (!draft) return null
        const [type, id] = draft.key.split(':') as [ReportRequestTargetType, string]
        const base = { targetType: type, targetId: Number(id), placeId, reason: draft.reason, memo: draft.memo }
        if (type === 'PLACE') return base
        // 리뷰가 화면에 보였으므로 1쪽 이상이다. 값이 없으면 1로 둔다(설계안 1.4절).
        const pages = queryClient.getQueryData<InfiniteData<unknown>>(reviewListQueryKey(placeId))?.pages.length || 1
        return { ...base, pages }
      },
    }),
    [placeId, queryClient],
  )
  const restore = reportRestore?.placeId === placeId ? reportRestore : null
  const restoreOutcome = useReportRestore(restore, placeId)
  // 회원 대조 뒤 아직 판정 전(상세·리뷰를 기다리는 중)에 세션이 끝나면(직접 로그아웃 등) 복원 요청을 버린다.
  // 그대로 두면 상세가 도착한 뒤 로그아웃한 화면에 이전 회원의 사유·메모가 열린다(Codex 3 #2, AC-F-R-13-21 취지).
  // 이미 열렸거나 복원 불가로 정해진 뒤에는 건드리지 않는다(열린 입력·R-10 띠는 지금 규칙대로).
  const restorePending = restoreOutcome === 'pending'
  useEffect(() => {
    if (!restorePending) return
    if (useSession.getState().status === 'signedOut') {
      onCloseReportRestore?.()
      return
    }
    return useSession.subscribe((state) => {
      if (state.status === 'signedOut') onCloseReportRestore?.()
    })
  }, [restorePending, onCloseReportRestore])
  // 펼칠 대상이 확인되면 ReportScope에 넘긴다. 받는 쪽은 처음 한 번만 쓴다(결재 C2-4).
  const scopeRestore = useMemo(
    () =>
      restoreOutcome === 'open' && restore
        ? { key: reportTargetKey(restore.targetType, restore.targetId), reason: restore.reason, memo: restore.memo }
        : null,
    [restoreOutcome, restore],
  )
  const { isReported } = useReportedTargets()
  const view = useLandingView(landing, placeId)
  // PlaceDetail과 같은 쿼리 키라 요청이 하나다. 장소가 숨겨졌는지(404)만 본다.
  const { error } = usePlaceDetail(placeId)
  const placeNotFound = error instanceof ApiError && error.status === 404
  const placeReported = isReported(reportTargetKey('PLACE', placeId))

  // ✕로 닫으면 상세 이름으로 포커스를 돌려준다(디자인 2.3). 이름이 없으면(P-S-23 오류 등) 상세 상자 맨 앞 [상세 닫기]로
  // 돌려준다: 띠가 있던 자리에 이어지는 요소다(components.md 5.1 접근성).
  const closeLanding = () => {
    onCloseLanding?.()
    detailRef.current?.focusHead()
  }

  // R-10 띠 ✕도 결과 띠와 같은 규칙으로 돌려준다(상세 이름, 없으면 [상세 닫기]).
  const closeRestoreFailed = () => {
    onCloseReportRestore?.()
    detailRef.current?.focusHead()
  }

  return (
    // 상세가 닫히거나 다른 장소로 바뀌면 열린 신고 입력·띠가 함께 사라진다(P-C-10).
    <ReportScope key={placeId} ref={scopeRef} restore={scopeRestore} onReportPress={onCloseReportRestore}>
      {/* 제보 결과 띠: 상세 상자 밖 바로 위(정정 C). 나타나면 띠로 포커스를 옮긴다. */}
      {view.band && landing && (
        <NoticeBand
          key={`${landing.placeId}-${landing.kind}`}
          tone={view.band.tone}
          className="notice-band--above"
          focusOnMount
          onClose={closeLanding}
          actions={
            view.band.fixButton ? (
              <button type="button" className="review-button review-button--touch" onClick={onEditLanding}>
                {LANDING.fixWithDraft}
              </button>
            ) : undefined
          }
        >
          {view.band.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </NoticeBand>
      )}
      {/* 신고 복원 불가(R-10): 네 경우 모두 상세 상자 바로 위의 같은 띠. 원인을 말하지 않는다. */}
      {restoreOutcome === 'failed' && (
        <NoticeBand tone="info" className="notice-band--above report-restore-failed" focusOnMount onClose={closeRestoreFailed}>
          <p>{REPORT_RESTORE_FAILED}</p>
        </NoticeBand>
      )}
      <PlaceTopReportNotice placeHidden={placeNotFound && placeReported} />
      <PlaceDetail
        ref={detailRef}
        placeId={placeId}
        onClose={onClose}
        externalCloseRef={externalCloseRef}
        afterLinks={(place) =>
          place.userSubmitted ? <ReportControl target={{ type: 'PLACE', id: place.id, placeId: place.id, subject: place.name }} /> : null
        }
        // 이 화면에서 접수한 장소가 다시 불러와 404면 숨겨진 것이다(R-06). C-09가 포커스를 받는다. 접수 기록이 없는 404는 기본 문구.
        notFound={placeReported ? <PlaceHiddenNotice /> : undefined}
      >
        <ReviewSection
          key={placeId}
          placeId={placeId}
          reviewActions={(review) => <ReportControl target={{ type: 'REVIEW', id: review.id, placeId, subject: review.nickname }} />}
          listTop={<ReviewListReportNotice />}
          autoOpenWrite={view.autoOpenWrite}
          editDraft={view.editDraft}
        />
      </PlaceDetail>
    </ReportScope>
  )
}
