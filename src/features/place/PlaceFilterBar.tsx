import { useId, useRef, type ReactNode, type Ref } from 'react'
import { useChipRowScroll } from '../../shared/lib/useChipRowScroll'
import { SHEET_PAN_X_ZONE } from '../../shared/ui/BottomSheet'
import { CATEGORY_CHIP_LABEL, CATEGORY_ORDER, FILTER_DESCRIPTION, FILTER_LABEL } from './labels'
import type { PlaceFilters, PlaceFilterToggle } from './usePlaceFilters'

type Props = {
  filters: PlaceFilters
  activeCount: number
  onToggleCategory: (category: NonNullable<PlaceFilters['category']>) => void
  onToggle: (key: PlaceFilterToggle) => void
  onReset: () => void
  /** 초기화 뒤 포커스를 옮길 첫 업종 칩("카페") */
  firstCategoryRef?: Ref<HTMLButtonElement>
  /** 조건 칩 뒤, 같은 가로 스크롤 영역에 둘 다른 필터(반려동물 종류). */
  children?: ReactNode
  /** 쓸 수 없는 동안(예: 장소 제보 중) 칩과 초기화를 막는다. 켜진 값은 그대로 보인다. children은 스스로 막는다 */
  disabled?: boolean
}

const TOGGLES: PlaceFilterToggle[] = ['largeDogOk', 'noExtraFee', 'dedicatedOnly']

function Chip({
  pressed,
  label,
  ...rest
}: {
  pressed: boolean
  label: string
  onClick: () => void
  disabled?: boolean
  'aria-describedby'?: string
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button type="button" className="filter-chip" aria-pressed={pressed} {...rest}>
      {pressed && (
        <span className="filter-chip__check" aria-hidden="true">
          ✓
        </span>
      )}
      {label}
    </button>
  )
}

/**
 * 필터 두 줄(확정 명세 1.1).
 * 1줄: 업종 칩 6개(하나만, 다시 누르면 꺼짐). 2줄: 가로 스크롤 영역[조건 칩 3개 + children] │ 수 배지 + 필터 초기화.
 */
export function PlaceFilterBar({
  filters,
  activeCount,
  onToggleCategory,
  onToggle,
  onReset,
  firstCategoryRef,
  children,
  disabled = false,
}: Props) {
  const descriptionId = useId()
  // 데스크톱에서 두 칩 줄의 세로 휠·마우스 누름 위치(G-1 3). 모바일에서는 아무것도 달지 않는다
  const categoryRowRef = useRef<HTMLDivElement>(null)
  const secondRowRef = useRef<HTMLDivElement>(null)
  useChipRowScroll(categoryRowRef)
  useChipRowScroll(secondRowRef)
  return (
    <div className={disabled ? 'filter-bar filter-bar--disabled' : 'filter-bar'}>
      {/* 두 칩 줄은 가로로 미는 줄이라 모바일 시트를 끌지 않는다(PR-A 계약 1.2). 데스크톱에서는 속성만 붙고 동작은 같다 */}
      <div ref={categoryRowRef} className="filter-bar__row filter-bar__categories" role="group" aria-label={FILTER_LABEL.categoryGroup} {...SHEET_PAN_X_ZONE}>
        {CATEGORY_ORDER.map((category, i) => (
          <Chip
            key={category}
            ref={i === 0 ? firstCategoryRef : undefined}
            pressed={filters.category === category}
            label={CATEGORY_CHIP_LABEL[category]}
            disabled={disabled}
            onClick={() => onToggleCategory(category)}
          />
        ))}
      </div>
      <div className="filter-bar__row filter-bar__second">
        <div ref={secondRowRef} className="filter-bar__scroll" {...SHEET_PAN_X_ZONE}>
          <div className="filter-bar__conditions" role="group" aria-label={FILTER_LABEL.conditionGroup}>
            {TOGGLES.map((key) => (
              <Chip
                key={key}
                pressed={filters[key]}
                label={FILTER_LABEL[key]}
                aria-describedby={`${descriptionId}-${key}`}
                disabled={disabled}
                onClick={() => onToggle(key)}
              />
            ))}
          </div>
          {children}
        </div>
        {activeCount > 0 && (
          <button
            type="button"
            className="filter-reset"
            aria-label={FILTER_LABEL.resetWithCount(activeCount)}
            disabled={disabled}
            onClick={onReset}
          >
            <span className="filter-reset__count">{activeCount}</span>
            {FILTER_LABEL.reset}
          </button>
        )}
      </div>
      {TOGGLES.map((key) => (
        <span key={key} id={`${descriptionId}-${key}`} hidden>
          {FILTER_DESCRIPTION[key]}
        </span>
      ))}
    </div>
  )
}
