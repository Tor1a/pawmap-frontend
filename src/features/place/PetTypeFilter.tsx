import { PetType } from '../../shared/api'
import { PET_TYPE_LABEL } from './labels'

type Props = {
  value: PetType | undefined
  onChange: (value: PetType | undefined) => void
  /** 쓸 수 없는 동안(예: 장소 제보 중) 선택지를 막는다. 선택값은 그대로 보인다 */
  disabled?: boolean
}

const OPTIONS: { value: PetType | undefined; label: string }[] = [
  { value: undefined, label: '전체' },
  { value: PetType.DOG, label: PET_TYPE_LABEL.DOG },
  { value: PetType.CAT, label: PET_TYPE_LABEL.CAT },
]

export function PetTypeFilter({ value, onChange, disabled = false }: Props) {
  return (
    <div className={disabled ? 'pet-filter pet-filter--disabled' : 'pet-filter'} role="group" aria-label="반려동물 종류">
      {OPTIONS.map((opt) => (
        <button
          key={opt.label}
          type="button"
          className="pet-filter__option"
          aria-pressed={value === opt.value}
          disabled={disabled}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}
