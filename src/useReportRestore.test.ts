import { describe, expect, it } from 'vitest'
import { reportRestoreOutcome, type ReportRestoreInput } from './useReportRestore'

// U-out: 신고 복원 결과 판정(설계안 3.2절 표). fe-senior는 표의 각 줄 1건씩, 경계 보강은 fe-associate #4.

const PLACE = { type: 'PLACE' } as const
const REVIEW = { type: 'REVIEW', id: 12, pages: 2 } as const
const ok = { status: 'success', userSubmitted: true } as const
const mine = { status: 'success', id: null } as const
const list = (pages: number[][], hasNextPage = false) => ({ status: 'success', pages, hasNextPage }) as const

const input = (over: Partial<ReportRestoreInput>): ReportRestoreInput => ({
  target: REVIEW,
  detail: ok,
  myReview: mine,
  list: list([[1, 2], [12]]),
  ...over,
})

describe('reportRestoreOutcome', () => {
  it.each<[string, Partial<ReportRestoreInput>, string]>([
    ['상세 받는 중', { detail: { status: 'pending' } }, 'pending'],
    ['상세 실패(404 포함)', { detail: { status: 'error' } }, 'failed'],
    ['장소: userSubmitted 참', { target: PLACE }, 'open'],
    ['장소: userSubmitted 거짓', { target: PLACE, detail: { status: 'success', userSubmitted: false } }, 'failed'],
    ['장소: 리뷰 목록 실패와 무관', { target: PLACE, list: { status: 'error' } }, 'open'],
    ['리뷰: 내 리뷰 받는 중', { myReview: { status: 'pending' } }, 'pending'],
    ['리뷰: 내 리뷰 실패(Q9)', { myReview: { status: 'error' } }, 'failed'],
    ['리뷰: 목록 실패', { list: { status: 'error' } }, 'failed'],
    ['리뷰: 목록 받는 중', { list: { status: 'pending' } }, 'pending'],
    ['리뷰: 쪽이 모자라고 다음 쪽 있음', { list: list([[12]], true) }, 'pending'],
    ['리뷰: 범위 안에 있음', {}, 'open'],
    ['리뷰: 범위 안에 없음', { list: list([[1, 2], [3]]) }, 'failed'],
    ['리뷰: 쪽이 먼저 끝남(다음 쪽 없음)', { list: list([[1, 2]]) }, 'failed'],
    ['리뷰: 저장 쪽수 너머 쪽에만 있음', { list: list([[1], [2], [12]]) }, 'failed'],
    ['리뷰: 대상이 내 리뷰', { myReview: { status: 'success', id: 12 } }, 'failed'],
  ])('%s → %s', (_label, over, expected) => {
    expect(reportRestoreOutcome(input(over))).toBe(expected)
  })
})

// ════════════════════════════════════════════════════════════════════
// fe-associate 구역(#4): 표의 순서(앞 줄이 이긴다)와 경계 (설계안 3.2절)
// ════════════════════════════════════════════════════════════════════

describe('fe-associate: reportRestoreOutcome 순서와 경계', () => {
  it.each<[string, Partial<ReportRestoreInput>, string]>([
    // 상세가 먼저다
    ['상세 받는 중이면 리뷰 목록 실패보다 먼저 pending', { detail: { status: 'pending' }, list: { status: 'error' } }, 'pending'],
    ['상세 받는 중이면 내 리뷰 실패보다 먼저 pending', { detail: { status: 'pending' }, myReview: { status: 'error' } }, 'pending'],
    ['상세 실패면 목록에 대상이 있어도 failed', { detail: { status: 'error' }, list: list([[12]]) }, 'failed'],
    ['장소: 상세 실패는 failed', { target: PLACE, detail: { status: 'error' } }, 'failed'],
    ['장소: 상세 받는 중은 pending', { target: PLACE, detail: { status: 'pending' } }, 'pending'],
    // 장소 신고는 리뷰 쪽 쿼리를 보지 않는다
    ['장소: 내 리뷰 실패와 무관', { target: PLACE, myReview: { status: 'error' } }, 'open'],
    ['장소: 내 리뷰 받는 중과 무관', { target: PLACE, myReview: { status: 'pending' } }, 'open'],
    ['장소: 리뷰 목록 받는 중과 무관', { target: PLACE, list: { status: 'pending' } }, 'open'],
    // 리뷰 신고는 userSubmitted를 보지 않는다
    ['리뷰: userSubmitted 거짓이어도 대상이 범위 안이면 open', { detail: { status: 'success', userSubmitted: false } }, 'open'],
    // 내 리뷰 조회가 목록보다 먼저다
    ['리뷰: 내 리뷰 받는 중이면 목록 실패보다 먼저 pending', { myReview: { status: 'pending' }, list: { status: 'error' } }, 'pending'],
    ['리뷰: 내 리뷰 실패는 목록이 멀쩡해도 failed', { myReview: { status: 'error' }, list: list([[12]]) }, 'failed'],
    ['리뷰: 목록 실패는 대상이 이미 받은 쪽에 있어도 failed(쪽 하나라도 실패)', { list: { status: 'error' } }, 'failed'],
    // 쪽수
    ['리뷰: 쪽수 2 중 1쪽에서 찾았어도 다음 쪽이 남았으면 pending(받을 만큼 받는다)', { list: list([[12]], true) }, 'pending'],
    ['리뷰: 저장 쪽수만큼 받았고 다음 쪽이 있어도 범위 안에 있으면 open', { list: list([[1], [12]], true) }, 'open'],
    ['리뷰: 저장 쪽수만큼 받았고 다음 쪽이 있어도 범위 안에 없으면 failed(더 받지 않는다)', { list: list([[1], [2]], true) }, 'failed'],
    ['리뷰: 저장 쪽수보다 모자라지만 다음 쪽이 없으면(쪽이 먼저 끝남) 범위 안에 있으면 open', { list: list([[12]]) }, 'open'],
    ['리뷰: 저장 쪽수 1이면 1쪽에서 끝', { target: { type: 'REVIEW', id: 12, pages: 1 }, list: list([[12]], true) }, 'open'],
    ['리뷰: 저장 쪽수 1이면 2쪽에 있는 대상은 failed', { target: { type: 'REVIEW', id: 12, pages: 1 }, list: list([[1], [12]]) }, 'failed'],
    ['리뷰: 쪽이 비어 있어도 failed(대상 없음)', { list: list([[], []]) }, 'failed'],
    ['리뷰: 받은 쪽이 0개이면 failed(다음 쪽 없음)', { list: list([]) }, 'failed'],
    ['리뷰: 받은 쪽이 0개이고 다음 쪽이 있으면 pending', { list: list([], true) }, 'pending'],
    // 내 리뷰
    ['리뷰: 내 리뷰가 다른 리뷰면 대상에 영향 없음', { myReview: { status: 'success', id: 1 } }, 'open'],
    ['리뷰: 대상이 내 리뷰면 범위 밖이어도 failed', { myReview: { status: 'success', id: 12 }, list: list([[1], [2]]) }, 'failed'],
    ['리뷰: 대상이 내 리뷰이고 다음 쪽이 남았으면 먼저 pending(받는 중에는 판정하지 않는다)', { myReview: { status: 'success', id: 12 }, list: list([[12]], true) }, 'pending'],
  ])('%s → %s', (_label, over, expected) => {
    expect(reportRestoreOutcome(input(over))).toBe(expected)
  })
})
