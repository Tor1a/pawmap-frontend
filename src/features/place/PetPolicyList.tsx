import { useId } from 'react'
import type { PetPolicy } from '../../shared/api'
import { PET_POLICY_LIST_TITLE, PET_POLICY_SCOPE_LABEL, PET_TYPE_LABEL } from './labels'

type Props = {
  policies: PetPolicy[]
}

/** 출처별 동반 근거. 공공데이터 이용 조건에 맞춰 항목마다 출처(sourceName)를 함께 보여준다. */
export function PetPolicyList({ policies }: Props) {
  const titleId = useId()
  return (
    <section className="pet-policies" aria-labelledby={titleId}>
      <h3 id={titleId} className="pet-policies__title">
        {PET_POLICY_LIST_TITLE}
      </h3>
      {policies.length === 0 ? (
        <p className="pet-policies__empty">출처가 확인된 동반 근거가 없습니다.</p>
      ) : (
        // 명세상 verifiedOn 최신순으로 오므로 받은 순서를 그대로 쓴다.
        <ul className="pet-policies__list">
          {policies.map((policy, index) => (
            // 같은 출처가 같은 날짜로 두 번 올 수도 있으므로 순서를 키로 쓴다. 목록은 다시 정렬하지 않는다.
            <li key={index} className="pet-policy">
              <dl className="pet-policy__fields">
                <dt>구역</dt>
                <dd>{PET_POLICY_SCOPE_LABEL[policy.scope]}</dd>
                <dt>동물</dt>
                <dd>{policy.allowedPets.map((pet) => PET_TYPE_LABEL[pet]).join(', ')}</dd>
                {policy.sizeLimit && (
                  <>
                    <dt>크기 제한</dt>
                    <dd>{policy.sizeLimit}</dd>
                  </>
                )}
                {policy.conditions && (
                  <>
                    <dt>조건</dt>
                    <dd>{policy.conditions}</dd>
                  </>
                )}
                {policy.extraFee && (
                  <>
                    <dt>추가 요금</dt>
                    <dd>{policy.extraFee}</dd>
                  </>
                )}
              </dl>
              <p className="pet-policy__source">
                <span>출처: {policy.sourceName}</span>
                <span className="pet-policy__date">{policy.verifiedOn} 기준</span>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
