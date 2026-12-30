import { useId, type ReactNode } from 'react'
import type { RelaxKey, RelaxOption } from './appliedFilters'
import { EMPTY_RESULT_LABEL, FILTER_LABEL, LIST_MESSAGE } from './labels'
import './place.css'

type Props = {
  /** [끄기] 후보(relaxOptions). 빈 배열이면 확정 S-3 모양(필터 초기화 주 버튼, 두 문장 설명) */
  options: RelaxOption[]
  onRelax: (key: RelaxKey) => void
  onResetFilters: () => void
  /**
   * [지도 넓게 보기]. 넓힐 수 있을 때만 넘긴다(지도 준비됨 + 상한 아님). 판정은 조립 화면 한 곳에서 한다(설계 v2 1.3).
   * 없으면 버튼을 그리지 않는다
   */
  onWiden?: () => void
  /** 반경 상한에 걸렸으면 그 거리(km). 상한 설명 문장(L-04b, E-2)에만 쓴다 */
  clampedKm?: number
  /** 화면 필터 전 목록도 0곳이고 반려동물 종류가 꺼짐 = 지역 탓. 참이면 S-2 모양 */
  nearbyEmpty?: boolean
  /**
   * 머리 [필터 초기화]가 같은 화면에 보이고 누를 수 있는지. 조립 화면이 머리에 넘기는 값으로 한 번만 계산한다.
   * 원인 묶음이 있고 이 값이 참일 때만 안의 [필터 초기화]를 숨긴다. 없거나 거짓이면 그린다(dev-lead 3절 조건 2)
   */
  headResetUsable?: boolean
  /**
   * 조회 중(지도 이동 뒤 이전 결과를 보이는 동안)이면 참. [끄기]는 같은 자리·같은 요소로 누를 수 있게 두고
   * "· N곳"과 읽는 이름의 곳 수만 뺀다(R-2, 디자인팀장 12-29). 흐림·비활성·알림 없음
   */
  countPending?: boolean
  /** 마지막 줄 슬롯(장소 제보 진입점). 로그인 확인·포커스 복귀는 그 부품이 맡는다 */
  emptyAction?: ReactNode
  /** 그림 슬롯. 그림 자산(PR-D) 전에는 비워 두면 자리 원만 그린다 */
  art?: ReactNode
}

/**
 * 거른 목록 0곳(S-2, S-3). role="status"를 달지 않는다: 결과 알림(useFilterAnnouncement)이 이미 읽는다.
 * 버튼 순서(위 → 아래): 원인 묶음([끄기]) → [필터 초기화](숨기지 않을 때) → [지도 넓게 보기] → [장소 제보].
 * [지도 넓게 보기]는 지도가 준비된 뒤 나타나도 이 자리에만 들어간다(디자인팀장 알림 1 조건).
 * 0곳 보충 줄(MF-L1·VF-L1·VF-L2)이 들어오면 원인 묶음이 없는 S-3에만 그린다(S-2·원인 묶음 있음에는 그리지 않음, 설계 v2 12절).
 */
export function EmptyResult({
  options,
  onRelax,
  onResetFilters,
  onWiden,
  clampedKm,
  nearbyEmpty = false,
  headResetUsable = false,
  countPending = false,
  emptyAction,
  art,
}: Props) {
  const id = useId()
  const titleId = `${id}-t`
  // 넓힌 뒤 포커스 판정 기준(data-widen)과 같은 요소 유지(고정 key). 불러오는 동안 이 요소가 그대로 남아야 한다(디자인 3절 2)
  const widen = (className: string) =>
    onWiden && (
      <button key="widen" type="button" className={className} data-widen="" onClick={onWiden}>
        {EMPTY_RESULT_LABEL.widen}
      </button>
    )

  if (nearbyEmpty) {
    // S-2: 넓히기가 주 행동이다(D10). 넓힐 수 없으면 [장소 제보]만 남는다
    return (
      <section className="empty-result" aria-labelledby={titleId}>
        <div className="empty-result__art" aria-hidden="true">
          {art}
        </div>
        <h3 id={titleId} className="empty-result__title">
          {LIST_MESSAGE.emptyNearbyTitle}
        </h3>
        <p className="empty-result__hint">{LIST_MESSAGE.emptyNearbyHint}</p>
        {widen('empty-result__primary')}
        {emptyAction && <div className="empty-result__more">{emptyAction}</div>}
      </section>
    )
  }

  const hasOptions = options.length > 0
  const hint = hasOptions
    ? clampedKm === undefined
      ? LIST_MESSAGE.emptyFilteredLead
      : LIST_MESSAGE.emptyFilteredClampedLead(clampedKm)
    : clampedKm === undefined
      ? LIST_MESSAGE.emptyFilteredHint
      : LIST_MESSAGE.emptyFilteredClampedHint(clampedKm)
  const showReset = !hasOptions || !headResetUsable
  const more = widen('text-button') || emptyAction

  return (
    <section className={hasOptions ? 'empty-result empty-result--compact' : 'empty-result'} aria-labelledby={titleId}>
      <div className="empty-result__art" aria-hidden="true">
        {art}
      </div>
      <h3 id={titleId} className="empty-result__title">
        {LIST_MESSAGE.emptyFiltered}
      </h3>
      <p className="empty-result__hint">{hint}</p>
      {hasOptions && (
        <div className="empty-result__relax" role="group" aria-labelledby={`${id}-r`}>
          <p id={`${id}-r`} className="empty-result__relax-head">
            {EMPTY_RESULT_LABEL.relaxHeading}
          </p>
          {options.map((o) => (
            <button
              key={o.key}
              type="button"
              className="relax-button"
              aria-label={countPending ? EMPTY_RESULT_LABEL.relaxNamePending(o.label) : EMPTY_RESULT_LABEL.relaxName(o.label, o.count)}
              onClick={() => onRelax(o.key)}
            >
              <svg className="relax-button__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <circle cx="12" cy="12" r="8.5" />
                <path d="M8 12h8" />
              </svg>
              <span className="relax-button__label">{EMPTY_RESULT_LABEL.relax(o.label)}</span>
              {!countPending && <span className="relax-button__count">· {o.count}곳</span>}
              <svg className="relax-button__chev" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          ))}
        </div>
      )}
      {showReset && (
        <button type="button" className="empty-result__primary" onClick={onResetFilters}>
          {FILTER_LABEL.reset}
        </button>
      )}
      {more && (
        <div className="empty-result__more">
          {widen('text-button')}
          {emptyAction}
        </div>
      )}
    </section>
  )
}
