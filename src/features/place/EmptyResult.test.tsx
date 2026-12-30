import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { PLACE_DEFAULTS } from '../../test/fixtures/places'
import { emptyCause, type RelaxOption } from './appliedFilters'
import { EmptyResult } from './EmptyResult'
import { EMPTY_PLACE_FILTERS } from './usePlaceFilters'

type Props = Parameters<typeof EmptyResult>[0]
const LARGE: RelaxOption = { key: 'largeDogOk', label: '대형견 가능', count: 5 }
const CAFE: RelaxOption = { key: 'category', label: '카페', count: 2 }
const report = <button type="button">장소 제보</button>

function renderEmpty(props: Partial<Props>) {
  const handlers = { onRelax: vi.fn(), onResetFilters: vi.fn() }
  const view = render(<EmptyResult options={[]} {...handlers} {...props} />)
  return { ...view, ...handlers }
}
/** 빈 결과 안 버튼의 DOM 순서(접근 이름) */
const buttonOrder = (container: HTMLElement) =>
  [...container.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)

describe('EmptyResult S-3 원인 묶음(D5)', () => {
  it('묶음 머리 E-3, [끄기] 읽는 이름 "{조건} 끄기, {N}곳"·보이는 글 "‘{조건}’ 끄기", 누르면 그 키로 onRelax. 설명은 앞 문장만', async () => {
    const { onRelax } = renderEmpty({ options: [LARGE, CAFE] })
    const group = screen.getByRole('group', { name: '하나만 끄면 볼 수 있어요' })
    const button = within(group).getByRole('button', { name: '대형견 가능 끄기, 5곳' })
    expect(button.querySelector('.relax-button__label')).toHaveTextContent(/^‘대형견 가능’ 끄기$/)
    expect(button.querySelector('.relax-button__count')).toHaveTextContent('5곳')
    expect(within(group).getByRole('button', { name: '카페 끄기, 2곳' })).toBeInTheDocument()

    await userEvent.click(button)
    expect(onRelax).toHaveBeenCalledWith('largeDogOk')
    expect(screen.getByRole('heading', { name: '조건에 맞는 장소가 없어요.' })).toBeInTheDocument()
    expect(screen.getByText('지금 보는 지역에는 켠 필터를 모두 만족하는 곳이 없어요.')).toBeInTheDocument()
    expect(screen.queryByText(/필터를 줄이거나/)).not.toBeInTheDocument()
  })

  it('원인 묶음 + 상한이면 설명은 상한 문장의 앞 문장만이다', () => {
    renderEmpty({ options: [LARGE], clampedKm: 50 })
    expect(screen.getByText('지도 중심 50km 안에는 켠 필터를 모두 만족하는 곳이 없어요.')).toBeInTheDocument()
    expect(screen.queryByText(/필터를 줄이거나/)).not.toBeInTheDocument()
  })

  it('headResetUsable(필수 1): 원인 묶음 + 머리 [필터 초기화]를 쓸 수 있으면 안의 [필터 초기화]를 숨긴다', () => {
    renderEmpty({ options: [LARGE], headResetUsable: true })
    expect(screen.queryByRole('button', { name: '필터 초기화' })).not.toBeInTheDocument()
  })

  it.each([false, undefined])('headResetUsable(필수 2): 원인 묶음 + 머리 버튼을 쓸 수 없으면(%s) 안의 [필터 초기화]를 원인 묶음 바로 아래에 그린다', (headResetUsable) => {
    const { onResetFilters } = renderEmpty({ options: [LARGE], headResetUsable })
    const reset = screen.getByRole('button', { name: '필터 초기화' })
    expect(reset).toHaveClass('empty-result__primary')
    expect(reset.previousElementSibling).toBe(screen.getByRole('group', { name: '하나만 끄면 볼 수 있어요' }))
    reset.click()
    expect(onResetFilters).toHaveBeenCalledTimes(1)
  })

  it('버튼 순서: [끄기]들 → [필터 초기화](숨기지 않을 때) → [지도 넓게 보기] → [장소 제보]', () => {
    const { container, rerender } = renderEmpty({ options: [LARGE, CAFE], onWiden: vi.fn(), emptyAction: report })
    expect(buttonOrder(container)).toEqual(['대형견 가능 끄기, 5곳', '카페 끄기, 2곳', '필터 초기화', '지도 넓게 보기', '장소 제보'])
    rerender(
      <EmptyResult options={[LARGE, CAFE]} onRelax={vi.fn()} onResetFilters={vi.fn()} onWiden={vi.fn()} emptyAction={report} headResetUsable />,
    )
    expect(buttonOrder(container)).toEqual(['대형견 가능 끄기, 5곳', '카페 끄기, 2곳', '지도 넓게 보기', '장소 제보'])
    expect(screen.getByRole('button', { name: '지도 넓게 보기' })).toHaveClass('text-button')
  })
})

describe('EmptyResult S-3 후보 없음', () => {
  it('확정 S-3: [필터 초기화] 주 버튼과 두 문장 설명, 원인 묶음 없음(headResetUsable이어도 숨기지 않음)', () => {
    const { container } = renderEmpty({ options: [], headResetUsable: true, onWiden: vi.fn(), emptyAction: report })
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '필터 초기화' })).toHaveClass('empty-result__primary')
    expect(screen.getByText('지금 보는 지역에는 켠 필터를 모두 만족하는 곳이 없어요. 필터를 줄이거나 지도를 옮겨 보세요.')).toBeInTheDocument()
    expect(buttonOrder(container)).toEqual(['필터 초기화', '지도 넓게 보기', '장소 제보'])
    expect(container.querySelector('.empty-result')).not.toHaveClass('empty-result--compact')
  })

  it('후보 없음 + 상한이면 확정 상한 두 문장이다', () => {
    renderEmpty({ options: [], clampedKm: 50 })
    expect(screen.getByText('지도 중심 50km 안에는 켠 필터를 모두 만족하는 곳이 없어요. 필터를 줄이거나 지도를 옮겨 보세요.')).toBeInTheDocument()
  })
})

describe('EmptyResult S-2 지역 탓(D10)', () => {
  it('제목·설명 두 줄, [지도 넓게 보기]가 주 버튼, [필터 초기화]·[끄기] 없음, [장소 제보] 슬롯이 그 뒤', () => {
    const { container } = renderEmpty({ nearbyEmpty: true, options: [LARGE], onWiden: vi.fn(), emptyAction: report })
    expect(screen.getByRole('heading', { name: '이 근처에는 조건에 맞는 장소가 없어요.' })).toBeInTheDocument()
    expect(screen.getByText('지도를 옮겨 보세요.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '지도 넓게 보기' })).toHaveClass('empty-result__primary')
    expect(screen.queryByRole('button', { name: '필터 초기화' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    expect(buttonOrder(container)).toEqual(['지도 넓게 보기', '장소 제보'])
  })
})

describe('EmptyResult 공통', () => {
  it.each([
    ['S-2', { nearbyEmpty: true }],
    ['S-3 원인 묶음', { options: [LARGE] }],
    ['S-3 후보 없음', { options: [] }],
  ])('%s: onWiden이 없으면 [지도 넓게 보기]가 없다', (_, props) => {
    renderEmpty({ ...props, emptyAction: report })
    expect(screen.queryByRole('button', { name: '지도 넓게 보기' })).not.toBeInTheDocument()
  })

  it.each([
    ['S-2', { nearbyEmpty: true }],
    ['S-3 원인 묶음', { options: [LARGE] }],
    ['S-3 후보 없음', { options: [] }],
  ])('%s: role="status"·role="alert"가 없고, 넓히기 버튼에 data-widen이 있다', (_, props) => {
    renderEmpty({ ...props, onWiden: vi.fn() })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '지도 넓게 보기' })).toHaveAttribute('data-widen')
  })
})

describe('EmptyResult [끄기] 후보 수 경계(F-3, 설계 v2 8.6)', () => {
  const filters = { ...EMPTY_PLACE_FILTERS, largeDogOk: true, noExtraFee: true, dedicatedOnly: true }
  const place = (id: number, patch: Partial<Place>): Place => ({
    id, name: `장소 ${id}`, category: 'CAFE', lat: 37.5, lng: 127.0, allowedPets: ['DOG'],
    ...PLACE_DEFAULTS, sizeAllowance: 'LARGE_OK', extraFeeStatus: 'NONE', petDedicated: true, petPolicies: [], ...patch,
  })
  // 각각 조건 하나만 어긋나는 장소. NONE_FIT은 둘 이상 어긋나 어느 [끄기]로도 나오지 않는다
  const ONLY_SIZE = place(1, { sizeAllowance: 'UP_TO_SMALL' })
  const ONLY_FEE = place(2, { extraFeeStatus: 'CHARGED' })
  const ONLY_DEDICATED = place(3, { petDedicated: false })
  const NONE_FIT = place(4, { sizeAllowance: 'UNKNOWN', extraFeeStatus: 'UNKNOWN', petDedicated: false })

  it.each([
    { candidates: 0, all: [NONE_FIT], names: [] },
    { candidates: 1, all: [NONE_FIT, ONLY_SIZE], names: ['대형견 가능 끄기, 1곳'] },
    { candidates: 2, all: [ONLY_SIZE, ONLY_FEE], names: ['대형견 가능 끄기, 1곳', '추가 요금 없음 끄기, 1곳'] },
    { candidates: 3, all: [ONLY_SIZE, ONLY_FEE, ONLY_DEDICATED], names: ['대형견 가능 끄기, 1곳', '추가 요금 없음 끄기, 1곳'] },
  ])('후보 $candidates 개: [끄기]는 최대 2개, 후보가 없을 때만 머리 버튼이 있어도 안의 [필터 초기화]를 남긴다', ({ all, names }) => {
    const { container } = renderEmpty({ ...emptyCause(all, filters), headResetUsable: true })
    expect([...container.querySelectorAll('.relax-button')].map((b) => b.getAttribute('aria-label'))).toEqual(names)
    expect(screen.queryByRole('group') !== null).toBe(names.length > 0)
    expect(screen.queryByRole('button', { name: '필터 초기화' }) !== null).toBe(names.length === 0)
  })
})
