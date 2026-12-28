import { useEffect, useId, useRef, type ReactNode, type Ref } from 'react'
import type { SessionStatus } from '../../shared/api'
import type { MapStatus } from '../../shared/lib/mapStatus'
import { LoginStart } from '../../shared/ui/LoginStart'
import { NoticeBand } from '../../shared/ui/NoticeBand'
import { ENTRY_REASON, LIST_ENTRY_LEAD, SIGN_IN_REQUIRED, SUBMISSION_LABEL } from './copy'
import './submission.css'

type EntryProps = {
  session: SessionStatus
  mapStatus: MapStatus
  /** 제보 중이면 진입점을 누를 수 없다(이유 줄 없음) */
  active: boolean
  onStart: () => void
  /** 같은 줄 왼쪽에 놓을 것(반려동물 필터) */
  children?: ReactNode
  /** 진입점 버튼. S-02 띠를 닫을 때 포커스를 돌려줄 곳으로 조립 화면이 쓴다 */
  ref?: Ref<HTMLButtonElement>
}

/**
 * 진입점을 누를 수 없는 이유. 지도 오류 > 로그인 확인 중 > 지도 불러오는 중 순으로 하나만 보인다.
 * 모바일 메뉴 "장소 제보"도 같은 이유·순서를 쓴다(C1b 설계 v2 2.7절)
 */
// eslint-disable-next-line react/only-export-components
export function blockReason(session: SessionStatus, mapStatus: MapStatus): keyof typeof ENTRY_REASON | null {
  if (mapStatus === 'error') return 'mapError'
  if (session === 'unknown') return 'session'
  if (mapStatus === 'loading') return 'mapLoading'
  return null
}

/**
 * 사이드바 머리의 "장소 제보" 진입점(S-00, S-01, P-S-05).
 * 로그인 확인 중이거나 지도가 준비되지 않았으면 비활성 + 이유 한 줄. 비로그인이면 활성이고 누르면 S-02 띠가 뜬다.
 */
export function SubmissionEntry({ session, mapStatus, active, onStart, children, ref }: EntryProps) {
  const reasonId = useId()
  const reason = active ? null : blockReason(session, mapStatus)
  return (
    <div className="submission-entry">
      <div className="submission-entry__row">
        {children}
        <button
          ref={ref}
          type="button"
          className="review-button review-button--primary review-button--touch submission-entry__button"
          disabled={active || reason !== null}
          aria-busy={reason === 'session' ? true : undefined}
          aria-describedby={reason ? reasonId : undefined}
          onClick={onStart}
        >
          {SUBMISSION_LABEL}
        </button>
      </div>
      {reason && (
        <p id={reasonId} className="submission-entry__reason" role={reason === 'session' ? 'status' : undefined}>
          {ENTRY_REASON[reason]}
        </p>
      )}
    </div>
  )
}

type ListEntryProps = Omit<EntryProps, 'children'> & {
  /** 누를 수 없는 이유 줄을 이 줄 바로 아래에 보인다. 모바일(머리 진입점이 없음)에서만 켠다(디자인팀장 D-a) */
  showReason?: boolean
}

/**
 * 목록 끝·빈 목록 안의 진입점(S-00): "찾는 곳이 없나요?" + [장소 제보].
 * 동작은 머리 진입점과 같다. 이유 줄은 데스크톱에서는 머리에만, 모바일에서는 이 줄 바로 아래에 둔다(C1b 설계 v2 2.7절).
 */
export function SubmissionListEntry({ session, mapStatus, active, onStart, ref, showReason = false }: ListEntryProps) {
  const reasonId = useId()
  const reason = active ? null : blockReason(session, mapStatus)
  const shownReason = showReason ? reason : null
  return (
    <div className="list-entry">
      <span>{LIST_ENTRY_LEAD}</span>
      <button
        ref={ref}
        type="button"
        className="review-button review-button--touch"
        disabled={active || reason !== null}
        aria-busy={shownReason === 'session' ? true : undefined}
        aria-describedby={shownReason ? reasonId : undefined}
        onClick={onStart}
      >
        {SUBMISSION_LABEL}
      </button>
      {shownReason && (
        <p id={reasonId} className="submission-entry__reason" role={shownReason === 'session' ? 'status' : undefined}>
          {ENTRY_REASON[shownReason]}
        </p>
      )}
    </div>
  )
}

type SignInBandProps = {
  /** 비로그인으로 진입점을 누른 횟수. 바뀔 때마다 띠로 포커스를 옮기고 다시 읽힌다 */
  requests: number
  onClose: () => void
}

/** S-02: 비로그인으로 진입점을 누르면 사이드바 본문 맨 위에 뜨는 정보 띠 + [로그인]. 요청은 보내지 않는다 */
export function SubmissionSignInBand({ requests, onClose }: SignInBandProps) {
  const bandRef = useRef<HTMLDivElement>(null)
  const hintId = useId()

  useEffect(() => {
    bandRef.current?.focus()
  }, [requests])

  return (
    <NoticeBand ref={bandRef} tone="info" onClose={onClose} className="notice-band--above" actions={<LoginStart describedBy={hintId} />}>
      {/* 다시 누를 때 내용 노드를 새로 붙여 스크린리더가 다시 읽게 한다 */}
      <p key={requests} id={hintId}>
        {SIGN_IN_REQUIRED}
      </p>
    </NoticeBand>
  )
}
