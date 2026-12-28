import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { LoginStart } from '../../shared/ui/LoginStart'
import { NoticeBand } from '../../shared/ui/NoticeBand'
import { ConfirmBox } from './ConfirmBox'
import { QUIT, RESTORED_NOTICE, SIGN_IN_REQUIRED, STEP_HEAD, SUBMISSION_LABEL } from './copy'
import { FormStep } from './FormStep'
import { NearbyStep } from './NearbyStep'
import { PickStep } from './PickStep'
import { showsTopSignIn } from './submissionFlow'
import type { SubmissionFlowApi } from './useSubmissionFlow'
import './submission.css'

type Props = {
  submission: SubmissionFlowApi
  /** 위치 고르기(S-03) 안내와 버튼 줄 사이에 둘 한 줄(모바일 S-5b, C1-0 v3 F-2b). 없으면 DOM이 그대로다 */
  pickNotice?: ReactNode
}

/**
 * 제보 중 사이드바 본문(단계 화면). 단계 머리(번호·이름·그만두기) + 중단 확인 + 본문.
 * 세션이 풀리면 본문 맨 위에 C-01 띠를 세션에서 파생해 보인다(상태에 저장하지 않음).
 */
export function SubmissionPanel({ submission, pickNotice }: Props) {
  const { flow, session, nearbyView, nearbyPlaces } = submission
  const titleRef = useRef<HTMLHeadingElement>(null)
  const topBandRef = useRef<HTMLDivElement>(null)
  const topHintId = useId()
  // ✕로 닫은 C-01 띠. 다음 진행 버튼 누름(focusTop 증가) 때 다시 보인다.
  const [topClosedAt, setTopClosedAt] = useState<number | null>(null)

  const step = flow.step === 'idle' ? null : flow.step
  const focusTop = flow.step === 'idle' ? 0 : flow.focusTop
  // 단계나 근처 확인 결과 화면이 바뀌면 단계 이름으로 포커스를 옮긴다.
  // 실패 화면은 오류 띠가 포커스를 가져가고, 결과를 버린 화면은 사용자가 머리에서 로그아웃한 직후라 옮기지 않는다.
  // 다시 로그인되어 자동으로 다시 확인할 때(resumed)도 단계가 그대로라 옮기지 않는다. 결과는 status·alert로 알린다.
  const viewKey = step === 'nearby' ? `nearby:${nearbyView}` : step
  const quiet = flow.step === 'nearby' && flow.resumed
  // 복원(S-16)으로 마운트한 첫 화면. 이 화면에서는 복원 띠가 포커스를 받으므로 단계 이름으로 옮기지 않는다.
  // 화면 종류가 한 번 바뀌면 지우고, 그 뒤로는 기존 규칙을 따른다(디자인 확인 Q10 (a)).
  // 값으로 비교하므로 StrictMode가 이펙트를 다시 돌려도 같은 화면에서는 옮기지 않는다.
  const restoredViewRef = useRef(flow.step !== 'idle' && flow.restored ? viewKey : null)

  useEffect(() => {
    if (restoredViewRef.current !== null) {
      if (restoredViewRef.current === viewKey) return
      restoredViewRef.current = null
    }
    if (quiet || nearbyView === 'failed' || nearbyView === 'authLost' || nearbyView === 'held') return
    titleRef.current?.focus()
    // 화면 종류가 바뀔 때만 옮긴다(quiet가 풀리는 것만으로는 옮기지 않음).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewKey, nearbyView])

  useEffect(() => {
    if (focusTop > 0) topBandRef.current?.focus()
  }, [focusTop])

  if (flow.step === 'idle') return null

  const head = STEP_HEAD[flow.step]
  const showTop = showsTopSignIn(flow, session, nearbyView) && topClosedAt !== focusTop
  const focusTitle = () => titleRef.current?.focus()

  return (
    <section className={`submission-step submission-step--${flow.step}`} aria-label={SUBMISSION_LABEL}>
      <div className="submission-step__head">
        <div className="submission-step__titles">
          <p className="submission-step__count">{head.count}</p>
          <h2 ref={titleRef} className="submission-step__title" tabIndex={-1}>
            {head.title}
          </h2>
        </div>
        <button
          type="button"
          className="review-button review-button--touch submission-step__quit"
          // 전송 중에는 서버가 이미 처리했을 수 있어 중간에 버리지 않는다(S-10).
          disabled={submission.submitting}
          onClick={() => submission.requestExit({ kind: 'cancel' })}
        >
          {QUIT}
        </button>
      </div>
      <div className="submission-step__body">
        {/* 복원 띠(W-33)는 본문 맨 위, C-01·공용 status 영역보다 위다. 같은 자리라 2단계 안 화면이 바뀌어도 같은 요소로 남는다. */}
        {flow.restored && (
          <NoticeBand
            tone="info"
            className="submission-step__restored"
            focusOnMount
            onClose={() => {
              submission.closeRestoredBand()
              focusTitle()
            }}
          >
            <p>{RESTORED_NOTICE[flow.restored]}</p>
          </NoticeBand>
        )}
        {flow.confirm && (
          <ConfirmBox
            onDiscard={submission.discard}
            onKeep={() => {
              submission.keep()
              focusTitle()
            }}
          />
        )}
        {showTop && (
          <NoticeBand
            ref={topBandRef}
            tone="info"
            className="submission-panel__signin-band"
            onClose={() => {
              setTopClosedAt(focusTop)
              focusTitle()
            }}
            actions={<LoginStart describedBy={topHintId} />}
          >
            {/* 진행 버튼을 다시 누를 때 내용 노드를 새로 붙여 스크린리더가 다시 읽게 한다 */}
            <p key={focusTop} id={topHintId}>
              {SIGN_IN_REQUIRED}
            </p>
          </NoticeBand>
        )}
        {flow.step === 'pick' && <PickStep showHint={session !== 'signedOut'} onConfirm={submission.confirmPoint} pickNotice={pickNotice} />}
        {flow.step === 'nearby' && nearbyView && (
          <NearbyStep
            view={nearbyView}
            attempt={flow.attempt}
            places={nearbyPlaces}
            onEnterForm={submission.enterForm}
            onPickNearby={submission.pickNearby}
            onRetry={submission.retry}
            onChangePoint={submission.changePoint}
            onBandClosed={focusTitle}
            quiet={quiet}
          />
        )}
        {flow.step === 'form' && (
          <FormStep
            flow={flow}
            submitting={submission.submitting}
            onEdit={submission.edit}
            onSubmit={submission.submit}
            onShowOnMap={submission.showOnMap}
            onChangePoint={submission.changePoint}
            onCloseBand={() => {
              submission.closeSubmitBand()
              focusTitle()
            }}
          />
        )}
      </div>
    </section>
  )
}
