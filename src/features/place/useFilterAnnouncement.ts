import { useState } from 'react'
import { FILTER_ANNOUNCEMENT } from './labels'
import type { PlaceFilterChange } from './usePlaceFilters'

// 같은 문장을 다시 읽히기 위해 번갈아 붙이는 줄바꿈 없는 공백(화면에 보이지 않는다)
const REPEAT_MARK = '\u00A0'

/** 필터를 바꾼 신호. 바꿀 때마다 seq가 1씩 는다. */
export type FilterChangeSignal = { kind: PlaceFilterChange; seq: number }

export const nextFilterChange = (prev: FilterChangeSignal | null, kind: PlaceFilterChange): FilterChangeSignal => ({
  kind,
  seq: (prev?.seq ?? 0) + 1,
})

export type FilterAnnouncementInput = {
  /** usePlaceFilters의 onChange로 만든 마지막 신호 */
  change: FilterChangeSignal | null
  /** 필터가 하나라도 켜졌는지 */
  filtersActive: boolean
  /** 거른 뒤 장소 수(목록이 없으면 undefined) */
  count: number | undefined
  /** 지금 보이는 목록이 끝난 조회의 결과인지(조회 중·placeholder가 아님) */
  settled: boolean
  isError: boolean
}

/**
 * 필터를 바꿨을 때 숨은 status 영역에 읽힐 문장(명세 1.1 "필터를 바꿀 때 결과 알림").
 * 새 신호가 오면 조회가 끝난 결과로 한 번만 문장을 만든다.
 * 지도 이동·새 조회만으로는 문장을 바꾸지 않는다. 서버 상태는 복사하지 않고 문장만 둔다.
 */
export function useFilterAnnouncement({ change, filtersActive, count, settled, isError }: FilterAnnouncementInput) {
  const [handledSeq, setHandledSeq] = useState(change?.seq ?? 0)
  const [message, setMessage] = useState('')

  // 렌더 중 상태 조정: 기다리던 결과가 나오면 문장을 만들고 그 신호를 처리한 것으로 둔다.
  if (change && change.seq !== handledSeq && settled) {
    setHandledSeq(change.seq)
    if (!isError && count !== undefined) {
      const result =
        change.kind === 'reset' || !filtersActive
          ? FILTER_ANNOUNCEMENT.all(count)
          : count === 0
            ? FILTER_ANNOUNCEMENT.none
            : FILTER_ANNOUNCEMENT.filtered(count)
      const next = change.kind === 'reset' ? `${FILTER_ANNOUNCEMENT.reset} ${result}` : result
      // 같은 문장이면 DOM이 바뀌지 않아 aria-live가 다시 읽지 않는다. 끝에 보이지 않는 문자를 번갈아 붙인다.
      setMessage(next === message ? `${next}${REPEAT_MARK}` : next)
    }
  }

  return message
}
