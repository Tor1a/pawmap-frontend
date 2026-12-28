import { useId, useState } from 'react'
import type { SubmissionCandidate } from '../../shared/api'
import { categoryLabel } from '../../shared/lib/category'
import { AUTH_LOST } from '../../shared/ui/copy'
import { LoginStart } from '../../shared/ui/LoginStart'
import { NoticeBand } from '../../shared/ui/NoticeBand'
import {
  CHANGE_POINT,
  ENTER_FORM,
  NEARBY_CHECKING,
  NEARBY_DESC,
  NEARBY_EMPTY,
  NEARBY_EMPTY_HINT,
  NEARBY_FAILED,
  NEARBY_LIST_LABEL,
  NEARBY_TITLE,
  nearbyDistance,
  nearbyItemLabel,
  NOT_HERE,
  RETRY,
} from './copy'
import type { NearbyView } from './submissionFlow'

type Props = {
  view: NearbyView
  /** 근처 조회 번호. 닫은 오류 띠는 다음 조회에서 다시 보인다 */
  attempt: number
  places: SubmissionCandidate[]
  onEnterForm: () => void
  onPickNearby: (placeId: number) => void
  onRetry: () => void
  onChangePoint: () => void
  /** 오류 띠를 닫으면 포커스를 돌려줄 곳(단계 제목) */
  onBandClosed: () => void
  /** 다시 로그인되어 자동으로 다시 확인한 결과. 오류 띠가 포커스를 가져가지 않고 alert로만 알린다 */
  quiet?: boolean
}

/**
 * S-04~S-07 근처 확인 본문. 근처 확인이 성공한 화면(S-05·S-06)에만 입력으로 가는 동작이 있다.
 * [위치 바꾸기]는 화면이 바뀌어도 같은 요소로 둔다. 자동 재조회처럼 포커스를 옮기지 않는 전환에서 포커스를 잃지 않게 한다.
 */
export function NearbyStep({ view, attempt, places, onEnterForm, onPickNearby, onRetry, onChangePoint, onBandClosed, quiet = false }: Props) {
  const authLostId = useId()
  // 오류 띠를 닫으면 띠 안 동작을 본문으로 옮겨 계속 쓸 수 있게 한다. 닫은 띠는 그 조회·화면에서만 닫혀 있다.
  const screenId = `${view}-${attempt}`
  const [closedFor, setClosedFor] = useState<string | null>(null)
  const bandClosed = closedFor === screenId
  const closeBand = () => {
    setClosedFor(screenId)
    onBandClosed()
  }

  const retryButton = (
    <button type="button" className="review-button review-button--touch" onClick={onRetry}>
      {RETRY}
    </button>
  )
  const changePointButton = (
    <button type="button" className="review-button review-button--touch" onClick={onChangePoint}>
      {CHANGE_POINT}
    </button>
  )

  const primary =
    view === 'empty' ? (
      <button type="button" className="review-button review-button--primary review-button--touch" onClick={onEnterForm}>
        {ENTER_FORM}
      </button>
    ) : view === 'list' ? (
      <button type="button" className="review-button review-button--primary review-button--touch" onClick={onEnterForm}>
        {NOT_HERE}
      </button>
    ) : view === 'failed' ? (
      retryButton
    ) : null
  // 실패 띠가 열려 있으면 동작은 띠 안에 둔다(S-07). 자동 재조회 결과(quiet)는 포커스가 있던 버튼을 지키려고 본문에 둔다.
  const actionsInBand = view === 'failed' && !bandClosed && !quiet
  const showActions = !actionsInBand

  return (
    <>
      {renderStatus()}
      {renderContent()}
      {showActions && (
        <div className="submission-step__actions">
          {primary}
          {changePointButton}
        </div>
      )}
    </>
  )

  /**
   * 본문 맨 위 status 영역 하나(디자인 팀장 결정). S-04부터 같은 요소로 두고 글만 바꾼다.
   * 바뀐 글이 읽히도록 영역을 새로 만들지 않는다. 보이는 모양(문단 종류)만 화면에 맞춰 바꾼다.
   * S-07·401은 alert 띠가 알리므로 영역을 비운다. 결과를 버린 화면(held)도 비운다.
   */
  function renderStatus() {
    const [className, text] =
      view === 'checking'
        ? ['submission-step__status', NEARBY_CHECKING]
        : view === 'empty'
          ? ['submission-step__text', <strong key="t">{NEARBY_EMPTY}</strong>]
          : view === 'list'
            ? ['submission-step__text', <strong key="t">{NEARBY_TITLE}</strong>]
            : ['visually-hidden', null]
    return (
      <p className={className} role="status">
        {text}
      </p>
    )
  }

  function renderContent() {
    switch (view) {
      case 'checking':
        return null
      case 'empty':
        return <p className="submission-step__status">{NEARBY_EMPTY_HINT}</p>
      case 'list':
        return (
          <>
            <p className="submission-step__status">{NEARBY_DESC}</p>
            <ul className="nearby-list" aria-label={NEARBY_LIST_LABEL}>
              {places.map((place) => {
                // 명세상 자유 문자열이라 모르는 카테고리는 원문 그대로 보인다.
                const category = categoryLabel(place.category)
                return (
                  <li key={place.id}>
                    <button
                      type="button"
                      className="nearby-item"
                      aria-label={nearbyItemLabel(place.name, category, place.distanceMeters)}
                      onClick={() => onPickNearby(place.id)}
                    >
                      <span className="nearby-item__name">{place.name}</span>
                      <span className="nearby-item__category">{category}</span>
                      <span className="nearby-item__distance">{nearbyDistance(place.distanceMeters)}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )
      case 'failed':
        if (bandClosed) return null
        return (
          <NoticeBand
            tone="error"
            focusOnMount={!quiet}
            onClose={closeBand}
            actions={
              actionsInBand ? (
                <>
                  {retryButton}
                  {changePointButton}
                </>
              ) : undefined
            }
          >
            <p>{NEARBY_FAILED}</p>
          </NoticeBand>
        )
      case 'authLost':
        // 401은 fetcher가 갱신·재시도까지 한 결과라 다시 시도가 없다. 띠 안에 [로그인]을 둔다.
        if (bandClosed) return null
        return (
          <NoticeBand tone="error" focusOnMount={!quiet} onClose={closeBand} actions={<LoginStart describedBy={authLostId} />}>
            <p id={authLostId}>{AUTH_LOST}</p>
          </NoticeBand>
        )
      case 'held':
        // 결과를 버렸거나 비로그인으로 실패한 화면. 단계 맨 위 C-01 띠와 [위치 바꾸기]만 둔다.
        return null
    }
  }
}
