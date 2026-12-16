import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import type { LocationCandidate } from '../../shared/api'
import { useDebouncedValue } from './useDebouncedValue'
import { useLocationSearch } from './useLocationSearch'

type Props = {
  onSelect: (candidate: LocationCandidate) => void
  /** 쓸 수 없는 동안(예: 장소 제보 중) 입력을 막는다. 입력한 글자는 다시 쓸 수 있게 되면 돌아온다 */
  disabled?: boolean
  /** 막혀 있는 동안 보일 자리표시 글 */
  disabledPlaceholder?: string
}

const DEBOUNCE_MS = 300
const MAX_LENGTH = 50
const KIND_LABEL = { REGION: '지역', PLACE: '장소' } as const

/** 지명 입력 + 자동완성 후보. 입력·열림·하이라이트 상태만 가지고, 고른 결과는 onSelect로 넘긴다. */
export function LocationSearch({ onSelect, disabled = false, disabledPlaceholder }: Props) {
  const listId = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [chosenName, setChosenName] = useState<string | null>(null)
  const query = useDebouncedValue(text, DEBOUNCE_MS).trim()

  // 방금 고른 이름을 그대로 두는 동안에는 다시 검색하지 않는다. 입력을 고치면 다시 검색한다.
  const search = useLocationSearch(query, text !== chosenName)

  // 입력이 비었거나 아직 디바운스 전이면 이전 검색 결과를 보여주지 않는다.
  const waiting = text.trim() !== query
  const candidates = !waiting && query.length > 0 ? (search.data ?? []) : []
  const showError = !disabled && open && !waiting && query.length > 0 && search.isError
  const showEmpty = !disabled && open && !waiting && query.length > 0 && search.isSuccess && candidates.length === 0
  const expanded = !disabled && open && candidates.length > 0

  // 후보가 갱신되어 강조하던 항목이 사라지면 강조를 푼다.
  const activeValid = active >= 0 && active < candidates.length
  const activeIndex = activeValid ? active : -1

  useEffect(() => {
    if (!expanded || activeIndex < 0) return
    // 높이가 제한된 목록에서 강조한 옵션이 보이게 한다. (jsdom에는 scrollIntoView가 없다)
    document.getElementById(`${listId}-option-${activeIndex}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [expanded, activeIndex, listId])

  const optionId = (i: number) => `${listId}-option-${i}`

  const choose = (c: LocationCandidate) => {
    setText(c.name)
    setChosenName(c.name)
    setOpen(false)
    setActive(-1)
    onSelect(c)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 한글 조합 중의 방향키·Enter·Esc는 IME가 쓰므로 무시한다.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' && candidates.length > 0) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i < 0 || i >= candidates.length ? 0 : (i + 1) % candidates.length))
    } else if (e.key === 'ArrowUp' && candidates.length > 0) {
      e.preventDefault()
      setOpen(true)
      setActive((i) => (i <= 0 || i >= candidates.length ? candidates.length - 1 : i - 1))
    } else if (e.key === 'Enter' && expanded && activeIndex >= 0) {
      e.preventDefault()
      choose(candidates[activeIndex])
    } else if (e.key === 'Escape') {
      setOpen(false)
      setActive(-1)
    }
  }

  return (
    <div className="location-search">
      <input
        type="search"
        role="combobox"
        className="location-search__input"
        placeholder={disabled && disabledPlaceholder ? disabledPlaceholder : '지역이나 장소를 검색해 보세요'}
        aria-label="지명 검색"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && activeIndex >= 0 ? optionId(activeIndex) : undefined}
        maxLength={MAX_LENGTH}
        // 막힌 동안에는 자리표시 글이 보이도록 입력값을 비워 보인다(입력 상태는 그대로 둔다).
        value={disabled ? '' : text}
        disabled={disabled}
        onChange={(e) => {
          setText(e.target.value)
          setChosenName(null)
          setOpen(true)
          setActive(-1)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {expanded && (
        <ul id={listId} role="listbox" className="location-search__list" aria-label="검색 후보">
          {candidates.map((c, i) => (
            <li
              key={`${c.kind}-${c.name}-${c.lat}-${c.lng}`}
              id={optionId(i)}
              role="option"
              aria-selected={i === activeIndex}
              className="location-search__option"
              // 클릭이 input의 blur(목록 닫힘)보다 먼저 처리되도록 포커스 이동을 막는다.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(c)}
            >
              <span className="location-search__kind">{KIND_LABEL[c.kind]}</span>
              <span className="location-search__name">{c.name}</span>
              {c.address && <span className="location-search__address">{c.address}</span>}
            </li>
          ))}
        </ul>
      )}
      {!expanded && (showEmpty || showError) && (
        <p id={listId} className="location-search__message" role="status">
          {showError ? '지금은 지명 검색을 쓸 수 없어요' : '검색 결과가 없어요'}
        </p>
      )}
    </div>
  )
}
