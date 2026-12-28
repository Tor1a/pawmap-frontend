import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useSession } from '../../shared/api'
import { failMock, problem, seedMockReviews, seedMockSubmittedPlace, type MockReview } from '../../shared/api/mocks/handlers'
import { LoginStartContext } from '../../shared/lib/loginStart'
import { PLACE_DEFAULTS } from '../../test/fixtures/places'
import { NOOP_LOGIN_OPTIONS } from '../../test/render'
import { server } from '../../test/server'
import { ReportControl, type ReportTarget } from './ReportControl'
import { ReportedTargetsProvider } from './ReportedTargets'
import { ReportScope } from './ReportScope'

const PLACE_ID = 900_500
const SUBMITTED = {
  id: PLACE_ID, name: '제보 카페', category: 'CAFE' as const, lat: 37.5665, lng: 126.978,
  allowedPets: ['DOG' as const], petDedicated: false, petPolicies: [], ...PLACE_DEFAULTS,
}
const PLACE_TARGET: ReportTarget = { type: 'PLACE', id: PLACE_ID, placeId: PLACE_ID, subject: '제보 카페' }
const reviewTarget = (id: number, subject: string): ReportTarget => ({ type: 'REVIEW', id, placeId: PLACE_ID, subject })

function review(id: number, nickname: string, memberId = 99): MockReview {
  return {
    id, nickname, pets: ['DOG'], sizes: ['SMALL'], visitedArea: 'INDOOR', revisit: true,
    createdAt: '2026-12-10T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z', hidden: false,
    placeId: PLACE_ID, memberId,
  }
}

/** 신고 버튼들을 App 수준 Provider와 상세 범위 Scope로 감싸 그린다. */
function renderControls(...targets: ReportTarget[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <LoginStartContext.Provider value={NOOP_LOGIN_OPTIONS}>
        <ReportedTargetsProvider>
          <ReportScope>
            {targets.map((t) =>
              t.type === 'PLACE' ? (
                <ReportControl key={t.id} target={t} />
              ) : (
                <article key={t.id} className="review" aria-label={`${t.subject}님의 리뷰`}>
                  <ReportControl target={t} />
                </article>
              ),
            )}
          </ReportScope>
        </ReportedTargetsProvider>
      </LoginStartContext.Provider>
    </QueryClientProvider>,
  )
}

/** POST /api/reports 요청 본문을 모은다. */
function recordReports() {
  const bodies: unknown[] = []
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'POST' && new URL(request.url).pathname === '/api/reports') bodies.push(request.clone().json())
  })
  return { count: () => bodies.length, bodies: () => Promise.all(bodies) }
}

/** 이후 신고 요청을 release()까지 붙잡아 둔다. 그다음 기본 핸들러가 응답한다. */
function holdReports() {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  server.use(
    http.post('*/api/reports', async () => {
      await released
    }),
  )
  return () => release()
}

const placeButton = () => screen.getByRole('button', { name: /^제보 카페 장소 신고/ })
const placeForm = () => screen.getByRole('form', { name: '장소 신고 입력' })
const submitButton = () => screen.getByRole('button', { name: /신고 보내기|보내는 중…/ })

async function openPlaceForm(user = userEvent.setup()) {
  await user.click(placeButton())
  return placeForm()
}

beforeEach(() => {
  seedMockSubmittedPlace(SUBMITTED, 99)
  useSession.getState().signIn('mock-access-token-1')
})

afterEach(() => {
  server.events.removeAllListeners()
})

describe('ReportControl — 진입(R-00, R-01)', () => {
  it('보이는 글자와 대상이 든 접근 가능한 이름을 가진다', () => {
    renderControls(PLACE_TARGET, reviewTarget(7, '보리아빠'))
    expect(placeButton()).toHaveTextContent('장소 신고')
    expect(placeButton()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: '보리아빠님의 리뷰 신고' })).toHaveTextContent('신고')
  })

  it('비로그인이면 입력을 열지 않고 버튼 아래 로그인 안내를 보이며 요청을 보내지 않는다 (AC-F-R-3-1·2)', async () => {
    useSession.getState().signOut()
    const reports = recordReports()
    renderControls(PLACE_TARGET, reviewTarget(7, '보리아빠'))

    await userEvent.click(placeButton())
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent("신고하려면 로그인해 주세요.")
    expect(screen.getByRole('status').parentElement).toHaveClass('report-row')

    await userEvent.click(screen.getByRole('button', { name: '보리아빠님의 리뷰 신고' }))
    const reviewBox = screen.getByRole('article', { name: '보리아빠님의 리뷰' })
    expect(within(reviewBox).getByRole('status')).toHaveTextContent("신고하려면 로그인해 주세요.")
    expect(reports.count()).toBe(0)
  })

  it('비로그인 안내(제공자 줄 펼침)를 띄운 뒤 같은 상세에서 세션이 돌아오면 안내와 [로그인]·제공자 줄을 거둔다 (추가 리뷰 2)', async () => {
    useSession.getState().signOut()
    const user = userEvent.setup()
    const reports = recordReports()
    renderControls(PLACE_TARGET, reviewTarget(7, '보리아빠'))

    await user.click(placeButton())
    const row = placeButton().parentElement as HTMLElement
    await user.click(within(row).getByRole('button', { name: '로그인' }))
    expect(within(row).getByRole('group', { name: '로그인 방법' })).toBeInTheDocument()

    act(() => useSession.getState().signIn('mock-access-token-1'))
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: '로그인 방법' })).not.toBeInTheDocument()

    // 리뷰 신고 안내도 같다. 다시 누르면 안내 없이 입력이 열린다.
    act(() => useSession.getState().signOut())
    const reviewBox = screen.getByRole('article', { name: '보리아빠님의 리뷰' })
    await user.click(within(reviewBox).getByRole('button', { name: '보리아빠님의 리뷰 신고' }))
    expect(within(reviewBox).getByRole('button', { name: '로그인' })).toBeInTheDocument()
    act(() => useSession.getState().signIn('mock-access-token-1'))
    expect(within(reviewBox).queryByRole('status')).not.toBeInTheDocument()
    expect(within(reviewBox).queryByRole('button', { name: '로그인' })).not.toBeInTheDocument()
    await user.click(within(reviewBox).getByRole('button', { name: '보리아빠님의 리뷰 신고' }))
    expect(within(reviewBox).getByRole('form', { name: '리뷰 신고 입력' })).toBeInTheDocument()
    expect(reports.count()).toBe(0)
  })

  it('세션 확인 중에는 신고 버튼이 비활성이고 aria-busy다', () => {
    useSession.setState({ accessToken: null, status: 'unknown' })
    renderControls(PLACE_TARGET)
    expect(placeButton()).toBeDisabled()
    expect(placeButton()).toHaveAttribute('aria-busy', 'true')
  })
})

describe('ReportControl — 입력(R-02, R-03)', () => {
  it('장소 입력은 숨김 규칙 알림(숫자 없음)과 장소 사유 4종, 메모 글자 수를 보인다 (AC-F-R-4-1·3)', async () => {
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm()

    expect(placeButton()).toHaveAttribute('aria-expanded', 'true')
    expect(within(form).getByText('신고가 쌓이면 이 장소는 지도에서 보이지 않게 돼요.')).toBeInTheDocument()
    expect(form.textContent).not.toMatch(/\d+\s*명/)
    const reasons = within(within(form).getByRole('group', { name: '신고 사유' })).getAllByRole('radio')
    expect(reasons.map((r) => r.parentElement?.textContent)).toEqual(['없는 곳', '동반 불가', '중복', '기타'])
    expect(within(form).getByRole('textbox', { name: /메모 \(선택\)/ })).toBeInTheDocument()
    expect(within(form).getByText('0/200')).toBeInTheDocument()
  })

  it('리뷰 입력은 리뷰 사유 4종을 리뷰 상자 안 버튼 줄 아래에 보인다 (AC-F-R-4-2)', async () => {
    renderControls(reviewTarget(7, '보리아빠'))
    await userEvent.click(screen.getByRole('button', { name: '보리아빠님의 리뷰 신고' }))

    const form = screen.getByRole('form', { name: '리뷰 신고 입력' })
    expect(form.closest('article')).toHaveAttribute('aria-label', '보리아빠님의 리뷰')
    expect(within(form).getByText('신고가 쌓이면 이 리뷰는 다른 사람에게 보이지 않게 돼요.')).toBeInTheDocument()
    const labels = within(form).getAllByRole('radio').map((r) => r.parentElement?.textContent)
    expect(labels).toEqual(['욕설·비방', '광고', '관계없는 내용', '기타'])
  })

  it('"기타"를 고르면 메모를 권하는 도움말을 보인다', async () => {
    const user = userEvent.setup()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    expect(within(form).queryByText('어떤 문제인지 메모로 알려 주시면 확인에 도움이 돼요.')).not.toBeInTheDocument()
    await user.click(within(form).getByRole('radio', { name: '기타' }))
    expect(within(form).getByText('어떤 문제인지 메모로 알려 주시면 확인에 도움이 돼요.')).toBeInTheDocument()
  })

  it('사유 없이 보내면 요청 없이 사유 오류를 보이고 첫 사유로 포커스한다 (AC-F-R-5-1)', async () => {
    const user = userEvent.setup()
    const reports = recordReports()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)

    await user.type(within(form).getByRole('textbox', { name: /메모/ }), '문을 닫았어요')
    await user.click(submitButton())

    expect(within(form).getByText('신고 사유를 골라 주세요.').parentElement).toHaveTextContent('확인 필요: 신고 사유를 골라 주세요.')
    expect(within(form).getByRole('radio', { name: '없는 곳' })).toHaveFocus()
    const group = within(form).getByRole('group', { name: '신고 사유' })
    expect(group).toHaveAccessibleDescription('확인 필요: 신고 사유를 골라 주세요.')
    expect(within(form).getByRole('textbox', { name: /메모/ })).toHaveValue('문을 닫았어요')
    expect(reports.count()).toBe(0)
  })

  it('메모가 정리 후 200자를 넘으면 요청 없이 메모 오류를 보이고 입력을 남긴다 (AC-F-R-5-2·3)', async () => {
    const user = userEvent.setup()
    const reports = recordReports()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)

    await user.click(within(form).getByRole('radio', { name: '중복' }))
    const memo = within(form).getByRole('textbox', { name: /메모/ })
    await user.click(memo)
    await user.paste('가'.repeat(201))
    await user.click(submitButton())

    expect(memo).toHaveAttribute('aria-invalid', 'true')
    expect(memo).toHaveAccessibleDescription('확인 필요: 메모는 200자까지 쓸 수 있어요.')
    expect(memo).toHaveFocus()
    expect(within(form).getByRole('radio', { name: '중복' })).toBeChecked()
    expect(memo).toHaveValue('가'.repeat(201))
    expect(reports.count()).toBe(0)
  })

  it('둘 다 틀리면 두 오류를 함께 보인다 (R-03)', async () => {
    const user = userEvent.setup()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('textbox', { name: /메모/ }))
    await user.paste('가'.repeat(201))
    await user.click(submitButton())

    expect(within(form).getByText('신고 사유를 골라 주세요.')).toBeInTheDocument()
    expect(within(form).getByText('메모는 200자까지 쓸 수 있어요.')).toBeInTheDocument()
  })

  it('닫으면 요청 없이 닫히고, 다시 열면 빈 입력이다 (AC-F-R-11-1·2)', async () => {
    const user = userEvent.setup()
    const reports = recordReports()
    renderControls(PLACE_TARGET)
    let form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '없는 곳' }))
    await user.type(within(form).getByRole('textbox', { name: /메모/ }), '폐업')

    await user.click(within(form).getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(reports.count()).toBe(0)

    form = await openPlaceForm(user)
    expect(within(form).getByRole('radio', { name: '없는 곳' })).not.toBeChecked()
    expect(within(form).getByRole('textbox', { name: /메모/ })).toHaveValue('')
  })

  it('다른 신고 버튼을 누르면 앞 입력은 버리고 그것만 연다 (동시에 하나)', async () => {
    const user = userEvent.setup()
    renderControls(PLACE_TARGET, reviewTarget(7, '보리아빠'))
    await openPlaceForm(user)
    await user.click(screen.getByRole('button', { name: '보리아빠님의 리뷰 신고' }))

    expect(screen.queryByRole('form', { name: '장소 신고 입력' })).not.toBeInTheDocument()
    expect(screen.getByRole('form', { name: '리뷰 신고 입력' })).toBeInTheDocument()
    expect(placeButton()).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('ReportControl — 전송과 결과(R-04, R-05, R-08)', () => {
  it('전송 중에는 "보내는 중…"이고 보내기·닫기·신고 버튼이 비활성이며, 여러 번 눌러도 요청은 1건이다 (AC-F-R-6-1·2)', async () => {
    const user = userEvent.setup()
    const reports = recordReports()
    const release = holdReports()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '없는 곳' }))

    await user.dblClick(submitButton())
    await user.click(submitButton())

    expect(submitButton()).toHaveTextContent('보내는 중…')
    expect(submitButton()).toBeDisabled()
    expect(submitButton()).toHaveAttribute('aria-busy', 'true')
    expect(within(form).getByRole('button', { name: '닫기' })).toBeDisabled()
    expect(placeButton()).toBeDisabled()
    expect(within(form).getByRole('radio', { name: '없는 곳' })).toBeChecked()
    expect(reports.count()).toBe(1)

    act(() => release())
    expect(await screen.findByText('신고가 접수됐어요.')).toBeInTheDocument()
    expect(reports.count()).toBe(1)
  })

  it('201이면 입력을 닫고 "신고가 접수됐어요." 띠로 포커스하며, 정리한 메모를 보낸다 (AC-F-R-7-1, AC-F-R-4-4)', async () => {
    const user = userEvent.setup()
    const reports = recordReports()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '없는 곳' }))
    await user.type(within(form).getByRole('textbox', { name: /메모/ }), '  문을   닫았어요 ')
    await user.click(submitButton())

    const band = await screen.findByRole('status')
    expect(band).toHaveTextContent('완료')
    expect(band).toHaveTextContent('신고가 접수됐어요.')
    expect(band).toHaveFocus()
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(await reports.bodies()).toEqual([{ targetType: 'PLACE', targetId: PLACE_ID, reason: 'NOT_EXIST', memo: '문을 닫았어요' }])
  })

  it('접수된 대상은 "✓ 신고함"이 되고 눌러도 입력이 열리지 않고 요청이 없다. 다른 리뷰 버튼은 그대로다 (AC-F-R-9-1)', async () => {
    seedMockReviews([review(7, '보리아빠'), review(8, '콩이누나')])
    const user = userEvent.setup()
    const reports = recordReports()
    renderControls(reviewTarget(7, '보리아빠'), reviewTarget(8, '콩이누나'))

    await user.click(screen.getByRole('button', { name: '보리아빠님의 리뷰 신고' }))
    await user.click(screen.getByRole('radio', { name: '광고' }))
    await user.click(submitButton())

    const done = await screen.findByRole('button', { name: '보리아빠님의 리뷰 신고함' })
    expect(done).toHaveTextContent('✓ 신고함')
    expect(done).toHaveAttribute('aria-disabled', 'true')
    expect(done).not.toBeDisabled()
    expect(done).toHaveClass('review-button--done', 'review-button--touch')

    await user.click(done)
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(reports.count()).toBe(1)
    expect(screen.getByRole('button', { name: '콩이누나님의 리뷰 신고' })).toHaveTextContent('신고')
  })

  it('띠를 ✕로 닫으면 신고 버튼으로 포커스를 돌려준다', async () => {
    const user = userEvent.setup()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '중복' }))
    await user.click(submitButton())

    await user.click(await screen.findByRole('button', { name: '안내 닫기' }))
    expect(screen.queryByText('신고가 접수됐어요.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '제보 카페 장소 신고함' })).toHaveFocus()
  })
})

describe('ReportControl — 거절·실패(R-07)', () => {
  it.each([
    [403, 'PLACE', '내가 제보한 장소는 신고할 수 없어요.'],
    [409, 'PLACE', '이미 신고한 장소예요.'],
    [403, 'REVIEW', '내가 쓴 리뷰는 신고할 수 없어요.'],
    [409, 'REVIEW', '이미 신고한 리뷰예요.'],
  ] as const)('%s(%s): 보내기 위 오류 띠, 입력 유지, "신고함"으로 바꾸지 않음 (AC-F-R-10-1·2·6·7)', async (status, type, message) => {
    seedMockReviews([review(7, '보리아빠')])
    failMock('POST /api/reports', status)
    const user = userEvent.setup()
    renderControls(type === 'PLACE' ? PLACE_TARGET : reviewTarget(7, '보리아빠'))
    const button = type === 'PLACE' ? placeButton() : screen.getByRole('button', { name: '보리아빠님의 리뷰 신고' })

    await user.click(button)
    const form = screen.getByRole('form')
    await user.click(within(form).getAllByRole('radio')[1])
    await user.type(within(form).getByRole('textbox', { name: /메모/ }), '확인 부탁')
    await user.click(submitButton())

    const band = await within(form).findByRole('alert')
    expect(band).toHaveTextContent('문제')
    expect(band).toHaveTextContent(message)
    expect(band).toHaveFocus()
    expect(band.nextElementSibling).toHaveClass('review-form__actions')
    expect(screen.queryByText('신고가 접수됐어요.')).not.toBeInTheDocument()
    expect(within(form).getAllByRole('radio')[1]).toBeChecked()
    expect(within(form).getByRole('textbox', { name: /메모/ })).toHaveValue('확인 부탁')
    expect(submitButton()).toBeEnabled()
    expect(screen.queryByText('✓ 신고함')).not.toBeInTheDocument()
  })

  it.each([400, 'network'] as const)('%s: 다시 시도하라는 안내를 보이고 보내기를 다시 누를 수 있다 (AC-F-R-10-5)', async (failure) => {
    failMock('POST /api/reports', failure)
    const user = userEvent.setup()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '없는 곳' }))
    await user.click(submitButton())

    expect(await within(form).findByRole('alert')).toHaveTextContent('신고하지 못했어요. 잠시 후 다시 시도해 주세요.')
    expect(submitButton()).toBeEnabled()
    expect(within(form).getByRole('radio', { name: '없는 곳' })).toBeChecked()

    await user.click(submitButton())
    expect(await screen.findByText('신고가 접수됐어요.')).toBeInTheDocument()
  })

  it.each([400, 404] as const)('%s 뒤 입력을 다시 열면 지난 실패 띠 없이 빈 입력이다 (Codex 리뷰 2 #1 동작 보존, AC-F-R-11-2)', async (failure) => {
    failMock('POST /api/reports', failure)
    const user = userEvent.setup()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '없는 곳' }))
    await user.click(submitButton())
    // 400은 입력 안 띠, 404는 입력이 닫히고 버튼 아래 띠.
    await screen.findByRole('alert')
    if (failure === 400) await user.click(within(form).getByRole('button', { name: '닫기' }))
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument())

    const reopened = await openPlaceForm(user)
    expect(within(reopened).queryByRole('alert')).not.toBeInTheDocument()
    expect(within(reopened).queryByRole('status')).not.toBeInTheDocument()
    expect(within(reopened).getByRole('radio', { name: '없는 곳' })).not.toBeChecked()
  })

  it('전송 중 로그아웃했다가 다시 로그인된 뒤 400이 와도 실패 띠를 보인다 (검토 #21 m6f)', async () => {
    let release = () => {}
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.post('*/api/reports', async ({ request }) => {
        await released
        return problem(request, 400, 'reason이 올바르지 않습니다.')
      }),
    )
    const user = userEvent.setup()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '없는 곳' }))
    await user.click(submitButton())
    expect(submitButton()).toHaveTextContent('보내는 중…')

    act(() => useSession.getState().signOut())
    act(() => useSession.getState().signIn('mock-access-token-1'))
    act(() => release())

    expect(await within(form).findByRole('alert')).toHaveTextContent('신고하지 못했어요. 잠시 후 다시 시도해 주세요.')
    expect(submitButton()).toBeEnabled()
  })

  it('404: 입력을 닫고 이미 숨겨졌거나 없어진 대상이라는 띠를 보인다 (AC-F-R-10-3)', async () => {
    failMock('POST /api/reports', 404)
    const user = userEvent.setup()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '없는 곳' }))
    await user.click(submitButton())

    expect(await screen.findByRole('alert')).toHaveTextContent('이미 숨겨졌거나 없어진 장소예요.')
    expect(screen.queryByRole('form')).not.toBeInTheDocument()
    expect(placeButton()).toHaveTextContent('장소 신고')
  })

  it('401: C-10 띠, 입력 유지·보내기 활성. 비로그인으로 다시 누르면 요청 없이 C-02로 바뀌고, 다시 로그인하면 보낸다 (AC-F-R-10-4, R-07)', async () => {
    failMock('POST /api/reports', 401)
    const user = userEvent.setup()
    const reports = recordReports()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '동반 불가' }))
    await user.click(submitButton())

    expect(await within(form).findByRole('alert')).toHaveTextContent('로그인이 풀렸어요. 다시 로그인해 주세요.')
    expect(useSession.getState().status).toBe('signedOut')
    expect(submitButton()).toBeEnabled()
    expect(within(form).getByRole('radio', { name: '동반 불가' })).toBeChecked()
    expect(reports.count()).toBe(1)

    await user.click(submitButton())
    const info = within(form).getByRole('status')
    expect(info).toHaveTextContent("신고하려면 로그인해 주세요.")
    expect(info).toHaveFocus()
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument()
    expect(reports.count()).toBe(1)

    // 다시 로그인하면 지난 안내를 지우고, 누르면 보낸다.
    act(() => useSession.getState().signIn('mock-access-token-1'))
    expect(within(form).queryByRole('status')).not.toBeInTheDocument()
    // 지난 401 안내(alert)도 남지 않는다.
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument()
    // 보내지 않고 다시 로그아웃하면 지난 401이 아니라 C-02(status)가 보인다.
    act(() => useSession.getState().signOut())
    expect(within(form).getByRole('status')).toHaveTextContent("신고하려면 로그인해 주세요.")
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument()
    act(() => useSession.getState().signIn('mock-access-token-1'))
    await user.click(submitButton())
    expect(await screen.findByText('신고가 접수됐어요.')).toBeInTheDocument()
    expect(reports.count()).toBe(2)
  })

  it('입력이 열린 채 로그아웃되면 보내기는 활성이고 그 위에 C-02가 보이며, 누르면 요청 없이 그 띠로 포커스한다(닫았으면 다시 보인다) (R-02)', async () => {
    const user = userEvent.setup()
    const reports = recordReports()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)
    await user.click(within(form).getByRole('radio', { name: '없는 곳' }))

    act(() => useSession.getState().signOut())
    expect(submitButton()).toBeEnabled()
    const info = within(form).getByRole('status')
    expect(info).toHaveTextContent("신고하려면 로그인해 주세요.")
    expect(info.nextElementSibling).toHaveClass('review-form__actions')

    await user.click(within(info).getByRole('button', { name: '안내 닫기' }))
    expect(within(form).queryByRole('status')).not.toBeInTheDocument()

    await user.click(submitButton())
    await waitFor(() => expect(within(form).getByRole('status')).toHaveFocus())
    expect(reports.count()).toBe(0)
    expect(within(form).getByRole('radio', { name: '없는 곳' })).toBeChecked()
  })

  it('닫아 둔 안내 띠는 세션이 바뀌면 다시 보인다', async () => {
    const user = userEvent.setup()
    renderControls(PLACE_TARGET)
    const form = await openPlaceForm(user)

    act(() => useSession.getState().signOut())
    await user.click(within(within(form).getByRole('status')).getByRole('button', { name: '안내 닫기' }))
    expect(within(form).queryByRole('status')).not.toBeInTheDocument()

    act(() => useSession.getState().signIn('mock-access-token-1'))
    act(() => useSession.getState().signOut())
    expect(within(form).getByRole('status')).toHaveTextContent("신고하려면 로그인해 주세요.")
  })
})
