import { useState } from 'react'
import { FILTER_ANNOUNCEMENT, WIDEN_ANNOUNCEMENT } from './labels'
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
  /**
   * [지도 넓게 보기]로 넓힌 조회가 끝났다는 신호(W-1~W-3). 넓힐 때마다 seq가 1씩 는다.
   * count는 거른 뒤 장소 수, capped는 반경 상한에 닿았는지. 조회 오류(F-4)에는 보내지 않는다
   */
  widen?: WidenSignal | null
}

/** 넓힌 뒤 알림 신호 */
export type WidenSignal = { seq: number; count: number; capped: boolean }

/** 넓힌 뒤 포커스 자리(디자인팀장 F-1~F-4, 설계 v2 1.5 표). top = 목록 맨 위 첫 카드, widen = [지도 넓게 보기], list = 목록 영역 */
export type WidenOutcome = { focus: 'top' | 'widen' | 'list'; announce: boolean }

/**
 * 넓힌 조회가 끝났을 때의 포커스 자리와 알림 여부.
 * - F-4 조회 오류: 목록 영역, 알림 없음(기존 오류 안내가 읽힘)
 * - F-1 1곳 이상: 첫 카드(상한이어도 W-1만)
 * - F-3 0곳 + 상한: 목록 영역(버튼이 사라짐). 처리기 유무는 보지 않는다
 * - F-2 0곳 + 상한 아님 + 처리기 있음: [지도 넓게 보기]
 * - F-2b 0곳 + 상한 아님 + 처리기 없음(지도를 다시 만드는 짧은 사이): 목록 영역, W-2
 */
export function widenOutcome({ isError, count, capped, hasZoomer }: { isError: boolean; count: number; capped: boolean; hasZoomer: boolean }): WidenOutcome {
  if (isError) return { focus: 'list', announce: false }
  if (count > 0) return { focus: 'top', announce: true }
  if (capped || !hasZoomer) return { focus: 'list', announce: true }
  return { focus: 'widen', announce: true }
}

/**
 * 필터를 바꿨을 때 숨은 status 영역에 읽힐 문장(명세 1.1 "필터를 바꿀 때 결과 알림").
 * 새 신호가 오면 조회가 끝난 결과로 한 번만 문장을 만든다.
 * 지도 이동·새 조회만으로는 문장을 바꾸지 않는다. 서버 상태는 복사하지 않고 문장만 둔다.
 */
export function useFilterAnnouncement({ change, filtersActive, count, settled, isError, widen = null }: FilterAnnouncementInput) {
  const [handledSeq, setHandledSeq] = useState(change?.seq ?? 0)
  const [handledWidenSeq, setHandledWidenSeq] = useState(widen?.seq ?? 0)
  const [message, setMessage] = useState('')
  // 같은 문장이면 DOM이 바뀌지 않아 aria-live가 다시 읽지 않는다. 끝에 보이지 않는 문자를 번갈아 붙인다.
  const show = (next: string) => setMessage(next === message ? `${next}${REPEAT_MARK}` : next)

  // 넓힌 뒤 알림(W-1~W-3). 보내는 쪽이 조회가 끝났고 오류가 아닐 때만 새 seq를 보낸다. 지도 이동만으로는 이 신호가 생기지 않는다
  if (widen && widen.seq !== handledWidenSeq) {
    setHandledWidenSeq(widen.seq)
    const result =
      widen.count > 0
        ? filtersActive
          ? FILTER_ANNOUNCEMENT.filtered(widen.count)
          : FILTER_ANNOUNCEMENT.all(widen.count)
        : widen.capped
          ? `${FILTER_ANNOUNCEMENT.none} ${WIDEN_ANNOUNCEMENT.limit}`
          : FILTER_ANNOUNCEMENT.none
    show(`${WIDEN_ANNOUNCEMENT.lead} ${result}`)
  }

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
      show(change.kind === 'reset' ? `${FILTER_ANNOUNCEMENT.reset} ${result}` : result)
    }
  }

  return message
}
