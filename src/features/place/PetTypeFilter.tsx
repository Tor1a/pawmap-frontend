import { PetType } from '../../shared/api'
import { PET_TYPE_LABEL } from './labels'

type Props = {
  value: PetType | undefined
  onChange: (value: PetType | undefined) => void
}

const OPTIONS: { value: PetType | undefined; label: string }[] = [
  { value: undefined, label: '전체' },
  { value: PetType.DOG, label: PET_TYPE_LABEL.DOG },
  { value: PetType.CAT, label: PET_TYPE_LABEL.CAT },
]

export function PetTypeFilter({ value, onChange }: Props) {
  return (
    <div className="pet-filter" role="group" aria-label="반려동물 종류">
      {OPTIONS.map((opt) => (
        <button
          key={opt.label}
          type="button"
          className="pet-filter__option"
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}
