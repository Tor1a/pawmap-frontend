import { useId, type CSSProperties, type Ref } from 'react'
import type { PetPolicy, Place } from '../../shared/api'
import { FeeValue, SizeValue } from './FactValue'
import { MFDS_NOTICE, MFDS_NOTICE_TITLE, SUMMARY_LABEL } from './labels'
import { feeShownBasis, isMfdsRegistered, sizeShownBasis } from './placeFacts'
import { useSummaryFold } from './useSummaryFold'

type Props = {
  place: Place
}

function SourceLine({ label, policy }: { label: string; policy: PetPolicy }) {
  return (
    <p className="pet-summary__source">
      <span>{label}</span>
      <span className="pet-summary__date">{SUMMARY_LABEL.verifiedOn(policy.verifiedOn)}</span>
    </p>
  )
}

/** 접는 대상에 붙일 속성. 접힌 줄 수는 CSS 변수로 넘긴다. */
function foldProps(id: string, lines: number | undefined, expanded: boolean, ref: Ref<HTMLElement>) {
  const folded = lines !== undefined && !expanded
  return {
    id,
    ref,
    className: folded ? 'is-folded' : undefined,
    style: folded ? ({ '--fold-lines': String(lines) } as CSSProperties) : undefined,
  }
}

/**
 * 상세 첫 화면의 동반 조건 요약(확정 명세 1.3). 장소 값(sizeAllowance·extraFeeStatus)과
 * 고른 근거(sizeShownBasis·feeShownBasis)의 원문을 그대로 보인다. 원문을 해석하지 않는다.
 * 원문이 길면 그려진 줄 수로 판정해 접고, 제목 줄 오른쪽 버튼 하나로 함께 펼친다.
 * 펼침 상태는 장소마다 새로 시작한다(부모가 key={place.id}로 다시 만든다).
 */
export function PetPolicySummary({ place }: Props) {
  const ids = { title: useId(), size: useId(), condition0: useId(), condition1: useId() }
  const size = sizeShownBasis(place)
  const fee = feeShownBasis(place)
  const shared = size !== undefined && size === fee
  const { boxRef, sizeRef, conditionRefs, decision, expanded, toggle } = useSummaryFold()

  // 결정 7-1: 항목 원문이 있으면 원문, 항목 원문도 조건 원문도 없을 때만 "정보가 없어요", 조건 원문만 있으면 값만.
  const sizeSuffix = size && (size.sizeLimit ? SUMMARY_LABEL.original(size.sizeLimit) : size.conditions ? '' : SUMMARY_LABEL.noSizeText)
  const feeSuffix = fee && (fee.extraFee ? SUMMARY_LABEL.original(fee.extraFee) : fee.conditions ? '' : SUMMARY_LABEL.noFeeText)

  // 조건 줄: 근거가 같으면 하나(요금 아래), 다르면 크기 조건·요금 조건. 접기 판정은 그려진 순서로 받는다.
  const conditionRows: { label: string; text: string; after: 'size' | 'fee' }[] = shared
    ? size.conditions
      ? [{ label: SUMMARY_LABEL.conditions, text: size.conditions, after: 'fee' }]
      : []
    : [
        ...(size?.conditions ? [{ label: SUMMARY_LABEL.sizeConditions, text: size.conditions, after: 'size' as const }] : []),
        ...(fee?.conditions ? [{ label: SUMMARY_LABEL.feeConditions, text: fee.conditions, after: 'fee' as const }] : []),
      ]
  const conditionIds = [ids.condition0, ids.condition1]
  const renderConditions = (after: 'size' | 'fee') =>
    conditionRows.map((row, i) => {
      if (row.after !== after) return null
      const fold = foldProps(conditionIds[i], decision.conditions[i], expanded, conditionRefs[i])
      return (
        <div key={row.label} className="pet-summary__row">
          <dt>{row.label}</dt>
          <dd {...fold} className={['pet-summary__conditions', fold.className].filter(Boolean).join(' ')}>
            {row.text}
          </dd>
        </div>
      )
    })

  const foldedIds = [
    ...(decision.size !== undefined ? [ids.size] : []),
    ...conditionRows.flatMap((_, i) => (decision.conditions[i] !== undefined ? [conditionIds[i]] : [])),
  ]

  return (
    <>
      <section ref={boxRef} className="pet-summary" aria-labelledby={ids.title}>
        <div className="pet-summary__head">
          <h3 id={ids.title} className="pet-summary__title">
            {SUMMARY_LABEL.title}
          </h3>
          {foldedIds.length > 0 && (
            <button
              type="button"
              className="cond-toggle"
              aria-expanded={expanded}
              aria-controls={foldedIds.join(' ')}
              onClick={toggle}
            >
              {expanded ? SUMMARY_LABEL.collapse : SUMMARY_LABEL.expand}
            </button>
          )}
        </div>
        <dl className="pet-summary__fields">
          <div className="pet-summary__row">
            <dt>{SUMMARY_LABEL.size}</dt>
            <dd {...foldProps(ids.size, decision.size, expanded, sizeRef)} data-fold="size">
              <SizeValue value={place.sizeAllowance} />
              {sizeSuffix && <span className="pet-summary__original">{sizeSuffix}</span>}
            </dd>
          </div>
          {renderConditions('size')}
          <div className="pet-summary__row">
            <dt>{SUMMARY_LABEL.fee}</dt>
            <dd>
              <FeeValue value={place.extraFeeStatus} />
              {feeSuffix && <span className="pet-summary__original">{feeSuffix}</span>}
            </dd>
          </div>
          {renderConditions('fee')}
        </dl>
        {shared ? (
          <SourceLine label={SUMMARY_LABEL.source(size.sourceName)} policy={size} />
        ) : (
          <>
            {size && <SourceLine label={SUMMARY_LABEL.sizeSource(size.sourceName)} policy={size} />}
            {fee && <SourceLine label={SUMMARY_LABEL.feeSource(fee.sourceName)} policy={fee} />}
          </>
        )}
        <p className="pet-summary__scale">{SUMMARY_LABEL.sizeScale}</p>
      </section>
      {isMfdsRegistered(place) && (
        <div className="mfds-note" role="note">
          <strong className="mfds-note__title">{MFDS_NOTICE_TITLE}</strong>
          <p>{MFDS_NOTICE}</p>
        </div>
      )}
    </>
  )
}
