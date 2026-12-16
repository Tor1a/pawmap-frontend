import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { kcisa, kto, mfds, PLACE_DEFAULTS, TEST_PLACES } from '../../test/fixtures/places'
import { visibleText } from '../../test/text'
import { PetPolicySummary } from './PetPolicySummary'

const byId = (id: number) => TEST_PLACES.find((p) => p.id === id)!

const BASE: Place = {
  id: 900, name: '테스트 장소', category: 'CAFE', lat: 37.5, lng: 127.0,
  allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, petPolicies: [],
}

function renderSummary(place: Place) {
  render(<PetPolicySummary place={place} />)
  return screen.getByRole('region', { name: '동반 조건 요약' })
}

/** 정의 목록을 [항목 이름, 값] 쌍으로 읽는다. 값 앞 기호(✓·※)는 화면 읽기 도구에 숨긴 글자라 뺀다. */
function rows(summary: HTMLElement) {
  return within(summary)
    .getAllByRole('term')
    .map((dt) => [dt.textContent, visibleText(dt.nextElementSibling)])
}

describe('PetPolicySummary', () => {
  it('조건 있음이면 크기를 정한 근거의 조건 원문을 보여준다(AC-2-2)', () => {
    const summary = renderSummary(byId(14))
    expect(rows(summary)).toContainEqual(['크기', '조건 있음 · 원문 “테스트 대형견은 테라스만”'])
    expect(rows(summary)).toContainEqual(['크기 조건', '테스트 대형견은 외부 공간만 이용할 수 있어요.'])
  })

  it('크기와 요금을 정한 근거가 다르면 조건과 출처를 각각 두 줄로 보여준다', () => {
    const summary = renderSummary(byId(14))
    expect(rows(summary)).toEqual([
      ['크기', '조건 있음 · 원문 “테스트 대형견은 테라스만”'],
      ['크기 조건', '테스트 대형견은 외부 공간만 이용할 수 있어요.'],
      ['요금', '추가 요금 없음 · 원문 “테스트 없음”'],
      ['요금 조건', '테스트 주말에는 예약한 손님만 받아요.'],
    ])
    expect(within(summary).getByText('크기 출처: 테스트 출처 KTO')).toBeInTheDocument()
    expect(within(summary).getByText('2026-02-11 기준')).toBeInTheDocument()
    expect(within(summary).getByText('요금 출처: 테스트 출처 KCISA')).toBeInTheDocument()
    expect(within(summary).getByText('2026-10-05 기준')).toBeInTheDocument()
    expect(within(summary).queryByText(/^출처:/)).not.toBeInTheDocument()
  })

  it('요금 원문이 "없음"이어도 요금을 정한 근거의 조건 원문(예치금)을 함께 보여준다', () => {
    const summary = renderSummary(byId(24))
    expect(rows(summary)).toEqual([
      ['크기', '대형 가능 · 원문 “테스트 대형견 가능”'],
      ['요금', '추가 요금 있음 · 원문 “테스트 없음”'],
      ['조건', '테스트 목줄, 입마개, 환경예치금 50,000원'],
    ])
  })

  it('크기와 요금을 정한 근거가 같으면 조건 원문과 출처를 한 번만 보여준다', () => {
    const summary = renderSummary(byId(24))
    expect(within(summary).getAllByText('테스트 목줄, 입마개, 환경예치금 50,000원')).toHaveLength(1)
    expect(within(summary).getByText('출처: 테스트 출처 KTO')).toBeInTheDocument()
    expect(within(summary).getByText('2026-10-12 기준')).toBeInTheDocument()
  })

  // 결정 7-1: 항목 원문이 없어도 조건 원문이 있으면 "정보가 없어요"를 붙이지 않는다.
  it('고른 근거에 항목 원문은 없고 조건 원문만 있으면 값만 보인다', () => {
    const place: Place = {
      ...BASE, sizeAllowance: 'UP_TO_SMALL', extraFeeStatus: 'CHARGED',
      petPolicies: [kto({ scope: 'PARTIAL', allowedPets: ['DOG'], conditions: '테스트 소형견만, 1마리 1만원', verifiedOn: '2026-01-01', decidesSize: true, decidesExtraFee: true })],
    }
    const summary = renderSummary(place)
    expect(rows(summary)).toEqual([
      ['크기', '소형까지'],
      ['요금', '추가 요금 있음'],
      ['조건', '테스트 소형견만, 1마리 1만원'],
    ])
  })

  it('고른 근거에 항목 원문도 조건 원문도 없을 때만 정보가 없다고 밝힌다', () => {
    const summary = renderSummary(byId(10))
    expect(rows(summary)).toEqual([
      ['크기', '중형까지 · 원문 “테스트 중형견 이하”'],
      ['요금', '요금 확인 안 됨 · 출처에 요금 정보가 없어요'],
    ])
    // 요금 값을 정한 근거가 없어 크기를 정한 근거를 따르므로 출처는 한 줄이다.
    expect(within(summary).getByText('출처: 테스트 출처 KTO')).toBeInTheDocument()
  })

  it('값이 확인 안 됨이어도 원문이 있는 근거를 골라 원문을 그대로 보인다', () => {
    const place: Place = {
      ...BASE,
      petPolicies: [
        kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-05-01' }),
        kcisa({ scope: 'PARTIAL', allowedPets: ['DOG'], sizeLimit: '테스트 입마개 착용 시 대형견도 가능', extraFee: '테스트 문의', verifiedOn: '2026-04-01' }),
      ],
    }
    const summary = renderSummary(place)
    expect(rows(summary)).toEqual([
      ['크기', '확인 안 됨 · 원문 “테스트 입마개 착용 시 대형견도 가능”'],
      ['요금', '요금 확인 안 됨 · 원문 “테스트 문의”'],
    ])
    expect(within(summary).getByText('출처: 테스트 출처 KCISA')).toBeInTheDocument()
  })

  it('크기·요금이 모두 확인 안 됨이면 첫 근거의 조건과 출처를 보인다', () => {
    const summary = renderSummary(byId(2))
    expect(rows(summary)).toEqual([
      ['크기', '확인 안 됨'],
      ['요금', '요금 확인 안 됨'],
      ['조건', '테스트 목줄을 착용하고 배변 봉투를 지참해 주세요.'],
    ])
    expect(within(summary).getByText('출처: 테스트 출처 KTO')).toBeInTheDocument()
  })

  it('근거가 하나도 없으면 값만 보이고 출처 줄이 없다', () => {
    const summary = renderSummary(BASE)
    expect(rows(summary)).toEqual([
      ['크기', '확인 안 됨'],
      ['요금', '요금 확인 안 됨'],
    ])
    expect(within(summary).queryByText(/출처/)).not.toBeInTheDocument()
  })

  it('값 앞 기호는 화면 읽기 도구에 숨긴다', () => {
    const summary = renderSummary(byId(14))
    const symbols = [...summary.querySelectorAll('[aria-hidden="true"]')].map((n) => n.textContent)
    expect(symbols).toEqual(['※', '✓'])
  })

  it('크기 기준(kg)은 출처 줄 뒤, 요약 맨 끝에 있다', () => {
    const summary = renderSummary(byId(1))
    const scale = within(summary).getByText('크기 기준: 소형 10kg 이하 · 중형 11~24kg · 대형 25kg 이상')
    const source = within(summary).getByText('출처: 테스트 출처 KTO')
    expect(source.compareDocumentPosition(scale) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(summary.lastElementChild).toBe(scale)
  })

  it('식약처 근거가 있을 때만 식약처 안내를 보여준다(AC-4-1·4-2)', () => {
    const { unmount } = render(<PetPolicySummary place={byId(3)} />)
    const note = screen.getByRole('note')
    expect(note).toHaveTextContent('식약처 등록 업소 안내')
    expect(note).toHaveTextContent('예방접종을 하지 않은 반려동물은 출입이 제한돼요.')
    unmount()

    render(<PetPolicySummary place={{ ...BASE, petPolicies: [kcisa({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-01-01' })] }} />)
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
    expect(screen.queryByText(/식약처/)).not.toBeInTheDocument()
  })

  it('식약처 근거가 첫 근거가 아니어도 안내를 보여준다', () => {
    render(
      <PetPolicySummary
        place={{
          ...BASE,
          petPolicies: [
            kto({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-05-01' }),
            mfds({ scope: 'UNKNOWN', allowedPets: ['DOG'], verifiedOn: '2026-01-01' }),
          ],
        }}
      />,
    )
    expect(screen.getByRole('note')).toHaveTextContent('식약처 등록 업소 안내')
  })
})

describe('PetPolicySummary 접기', () => {
  // jsdom은 글자를 그리지 않으므로 요소 높이를 꾸민다. 줄 높이는 20px(계산값이 없으면 기본값).
  let heightOf: (el: HTMLElement) => number = () => 0
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return heightOf(this)
  })
  afterEach(() => {
    heightOf = () => 0
  })

  const LONG = '테스트 '.repeat(80).trim()
  const singleCondition = (conditions: string): Place => ({
    ...BASE, sizeAllowance: 'UP_TO_SMALL',
    petPolicies: [kto({ scope: 'PARTIAL', allowedPets: ['DOG'], sizeLimit: '테스트 소형견', conditions, verifiedOn: '2026-01-01', decidesSize: true })],
  })
  const lines = (n: number) => n * 20
  const isCondition = (el: HTMLElement) => el.classList.contains('pet-summary__conditions')
  const isSize = (el: HTMLElement) => el.dataset.fold === 'size'

  it('조건 줄이 4줄이면 접지 않고 버튼도 없다', () => {
    heightOf = (el) => (isCondition(el) ? lines(4) : lines(1))
    renderSummary(singleCondition(LONG))
    expect(screen.queryByRole('button', { name: '조건 전체 보기' })).not.toBeInTheDocument()
  })

  it('조건 줄이 5줄이면 3줄로 접고, 버튼 하나로 펼치고 접으며 포커스는 버튼에 남는다', async () => {
    heightOf = (el) => (isCondition(el) ? lines(5) : lines(1))
    const user = userEvent.setup()
    const summary = renderSummary(singleCondition(LONG))
    const condition = summary.querySelector('.pet-summary__conditions') as HTMLElement

    const button = within(summary).getByRole('button', { name: '조건 전체 보기' })
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button.getAttribute('aria-controls')).toBe(condition.id)
    expect(condition).toHaveClass('is-folded')
    expect(condition.style.getPropertyValue('--fold-lines')).toBe('3')
    // 접혀도 원문 전체가 DOM에 있다.
    expect(condition.textContent).toBe(LONG)

    await user.click(button)
    expect(button).toHaveAccessibleName('조건 접기')
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(condition).not.toHaveClass('is-folded')
    expect(button).toHaveFocus()

    await user.click(button)
    expect(button).toHaveAccessibleName('조건 전체 보기')
    expect(condition).toHaveClass('is-folded')
    expect(button).toHaveFocus()
  })

  it('조건 줄이 둘이면 합 4줄 이상일 때 각 1줄로 접고 aria-controls에 둘 다 넣는다', () => {
    heightOf = (el) => (isCondition(el) ? lines(2) : lines(1))
    const summary = renderSummary(byId(14))
    const conditions = [...summary.querySelectorAll<HTMLElement>('.pet-summary__conditions')]
    expect(conditions).toHaveLength(2)
    const button = within(summary).getByRole('button', { name: '조건 전체 보기' })
    expect(button.getAttribute('aria-controls')?.split(' ')).toEqual(conditions.map((c) => c.id))
    for (const c of conditions) expect(c.style.getPropertyValue('--fold-lines')).toBe('1')
  })

  it('조건 줄 둘의 합이 3줄이면 접지 않는다', () => {
    heightOf = (el) => (isCondition(el) ? (el.textContent?.includes('외부') ? lines(2) : lines(1)) : lines(1))
    renderSummary(byId(14))
    expect(screen.queryByRole('button', { name: '조건 전체 보기' })).not.toBeInTheDocument()
  })

  it('크기 줄이 4줄이면 3줄로 접고 같은 버튼이 펼친다. 3줄이면 접지 않는다', async () => {
    heightOf = (el) => (isSize(el) ? lines(3) : lines(1))
    const { unmount } = render(<PetPolicySummary place={singleCondition('테스트 짧은 조건')} />)
    expect(screen.queryByRole('button', { name: '조건 전체 보기' })).not.toBeInTheDocument()
    unmount()

    heightOf = (el) => (isSize(el) ? lines(4) : lines(1))
    const summary = renderSummary(singleCondition('테스트 짧은 조건'))
    const size = summary.querySelector<HTMLElement>('[data-fold="size"]')!
    const button = within(summary).getByRole('button', { name: '조건 전체 보기' })
    expect(button.getAttribute('aria-controls')).toBe(size.id)
    expect(size).toHaveClass('is-folded')
    await userEvent.click(button)
    expect(size).not.toHaveClass('is-folded')
  })

  it('요약 상자 폭이 바뀌면 다시 잰다', () => {
    let notify = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          notify = cb
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    try {
      heightOf = () => lines(1)
      renderSummary(singleCondition(LONG))
      expect(screen.queryByRole('button', { name: '조건 전체 보기' })).not.toBeInTheDocument()

      heightOf = (el) => (isCondition(el) ? lines(6) : lines(1))
      act(() => notify())
      expect(screen.getByRole('button', { name: '조건 전체 보기' })).toBeInTheDocument()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
