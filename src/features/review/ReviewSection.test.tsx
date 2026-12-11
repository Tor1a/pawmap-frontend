import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { useSession } from '../../shared/api'
import { MOCK_MEMBER, seedMockReviews, type MockReview } from '../../shared/api/mocks/handlers'
import { renderWithQuery } from '../../test/render'
import { server } from '../../test/server'
import { ReviewSection } from './ReviewSection'

const PLACE_ID = 1
const OTHER_MEMBER = 99

function review(id: number, overrides: Partial<MockReview> = {}): MockReview {
  return {
    id,
    nickname: `회원${id}`,
    pets: ['DOG'],
    sizes: ['MEDIUM'],
    visitedArea: 'OUTDOOR_ONLY',
    revisit: true,
    createdAt: '2026-12-10T03:00:00Z',
    updatedAt: '2026-12-10T03:00:00Z',
    hidden: false,
    placeId: PLACE_ID,
    memberId: OTHER_MEMBER,
    ...overrides,
  }
}

function mine(id: number, overrides: Partial<MockReview> = {}) {
  return review(id, { nickname: MOCK_MEMBER.nickname, memberId: MOCK_MEMBER.id, ...overrides })
}

function signIn() {
  useSession.getState().signIn('mock-token')
}

function renderSection() {
  return renderWithQuery(<ReviewSection placeId={PLACE_ID} />)
}

describe('ReviewSection', () => {
  it('signed out: shows summary and reviews with a login hint', async () => {
    seedMockReviews([review(1, { comment: '테라스만 가능해요' }), review(2, { pets: ['CAT'], sizes: [], revisit: false })])
    useSession.getState().signOut()
    renderSection()

    expect(await screen.findByRole('heading', { name: '반려동물 리뷰 (2)' })).toBeInTheDocument()
    expect(screen.getByText('강아지 1 · 고양이 1')).toBeInTheDocument()
    expect(screen.getByText('또 가고 싶어요 1/2')).toBeInTheDocument()
    expect(await screen.findByText('테라스만 가능해요')).toBeInTheDocument()
    expect(screen.getByText(/리뷰를 쓰려면 위의 '로그인'을 눌러 주세요/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '리뷰 쓰기' })).not.toBeInTheDocument()
  })

  it('shows an empty state', async () => {
    useSession.getState().signOut()
    renderSection()

    expect(await screen.findByText('아직 리뷰가 없어요.')).toBeInTheDocument()
  })

  it('writes a review and refreshes summary and my review', async () => {
    signIn()
    renderSection()

    await userEvent.click(await screen.findByRole('button', { name: '리뷰 쓰기' }))
    await userEvent.click(screen.getByRole('checkbox', { name: '강아지' }))
    await userEvent.click(screen.getByRole('checkbox', { name: '소형' }))
    await userEvent.click(screen.getByRole('radio', { name: '실내까지' }))
    await userEvent.click(screen.getByRole('radio', { name: '예' }))
    await userEvent.type(screen.getByRole('textbox', { name: /한 줄 후기/ }), '물그릇을 주셨어요')
    await userEvent.click(screen.getByRole('button', { name: '등록' }))

    const my = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(my).getByText('물그릇을 주셨어요')).toBeInTheDocument()
    expect(within(my).getByText('강아지·소형 · 실내까지 · 또 가고 싶어요')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '반려동물 리뷰 (1)' })).toBeInTheDocument()
  })

  it('size choices appear only with a dog', async () => {
    signIn()
    renderSection()

    await userEvent.click(await screen.findByRole('button', { name: '리뷰 쓰기' }))
    expect(screen.queryByRole('checkbox', { name: '소형' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: '강아지' }))
    expect(screen.getByRole('checkbox', { name: '소형' })).toBeInTheDocument()
  })

  it('blocks an incomplete form without calling the server', async () => {
    signIn()
    let posted = false
    server.events.on('request:start', ({ request }) => {
      if (request.method === 'POST') posted = true
    })
    renderSection()

    await userEvent.click(await screen.findByRole('button', { name: '리뷰 쓰기' }))
    await userEvent.click(screen.getByRole('button', { name: '등록' }))

    expect(screen.getByRole('alert')).toHaveTextContent('함께 간 반려동물을 골라 주세요.')
    expect(posted).toBe(false)
    server.events.removeAllListeners()
  })

  it('edits my review', async () => {
    seedMockReviews([mine(1, { comment: '처음 후기' })])
    signIn()
    renderSection()

    const my = await screen.findByRole('article', { name: '내 리뷰' })
    await userEvent.click(within(my).getByRole('button', { name: '수정' }))
    expect(screen.getByRole('radio', { name: '야외만' })).toBeChecked()
    await userEvent.click(screen.getByRole('radio', { name: '실내까지' }))
    await userEvent.clear(screen.getByRole('textbox', { name: /한 줄 후기/ }))
    await userEvent.click(screen.getByRole('button', { name: '수정 완료' }))

    const updated = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(updated).getByText('강아지·중형 · 실내까지 · 또 가고 싶어요')).toBeInTheDocument()
    expect(within(updated).queryByText('처음 후기')).not.toBeInTheDocument()
  })

  it('deletes my review after confirming in place', async () => {
    seedMockReviews([mine(1)])
    signIn()
    renderSection()

    const my = await screen.findByRole('article', { name: '내 리뷰' })
    await userEvent.click(within(my).getByRole('button', { name: '삭제' }))
    expect(screen.getByText('정말 삭제할까요?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '삭제하기' }))

    expect(await screen.findByRole('button', { name: '리뷰 쓰기' })).toBeInTheDocument()
    expect(await screen.findByText('아직 리뷰가 없어요.')).toBeInTheDocument()
  })

  it('shows a message when a review already exists (409)', async () => {
    signIn()
    server.use(
      http.post('*/api/places/:id/reviews', () => HttpResponse.json({ title: 'Conflict', status: 409 }, { status: 409 })),
    )
    renderSection()

    await userEvent.click(await screen.findByRole('button', { name: '리뷰 쓰기' }))
    await userEvent.click(screen.getByRole('checkbox', { name: '고양이' }))
    await userEvent.click(screen.getByRole('radio', { name: '일부 구역' }))
    await userEvent.click(screen.getByRole('radio', { name: '아니요' }))
    await userEvent.click(screen.getByRole('button', { name: '등록' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('이미 이 장소에 리뷰를 썼어요')
  })

  it('loads more reviews 10 at a time', async () => {
    seedMockReviews(Array.from({ length: 12 }, (_, i) => review(i + 1, { comment: `후기 ${i + 1}` })))
    useSession.getState().signOut()
    renderSection()

    expect(await screen.findByText('후기 12')).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(10)
    await userEvent.click(screen.getByRole('button', { name: '더 보기' }))

    expect(await screen.findByText('후기 1')).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(12)
    expect(screen.queryByRole('button', { name: '더 보기' })).not.toBeInTheDocument()
  })

  it('shows my review once, above the others', async () => {
    seedMockReviews([review(1, { comment: '남의 후기' }), mine(2, { comment: '내 후기' })])
    signIn()
    renderSection()

    const my = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(my).getByText('내 후기')).toBeInTheDocument()
    await screen.findByText('남의 후기')
    expect(screen.getAllByText('내 후기')).toHaveLength(1)
  })

  it('tells the author when their review is hidden', async () => {
    seedMockReviews([mine(1, { hidden: true })])
    signIn()
    renderSection()

    const my = await screen.findByRole('article', { name: '내 리뷰' })
    expect(within(my).getByText('신고가 쌓여 다른 사람에게 보이지 않아요.')).toBeInTheDocument()
  })

  it('after writing then deleting, shows the write button again (not an open form)', async () => {
    signIn()
    renderSection()

    await userEvent.click(await screen.findByRole('button', { name: '리뷰 쓰기' }))
    await userEvent.click(screen.getByRole('checkbox', { name: '고양이' }))
    await userEvent.click(screen.getByRole('radio', { name: '실내까지' }))
    await userEvent.click(screen.getByRole('radio', { name: '예' }))
    await userEvent.click(screen.getByRole('button', { name: '등록' }))
    const my = await screen.findByRole('article', { name: '내 리뷰' })
    await userEvent.click(within(my).getByRole('button', { name: '삭제' }))
    await userEvent.click(screen.getByRole('button', { name: '삭제하기' }))

    expect(await screen.findByRole('button', { name: '리뷰 쓰기' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '등록' })).not.toBeInTheDocument()
  })

  it('shows an error with retry when the review list fails', async () => {
    useSession.getState().signOut()
    let fail = true
    seedMockReviews([review(1, { comment: '다시 불러온 후기' })])
    server.use(
      http.get('*/api/places/:id/reviews', () => (fail ? HttpResponse.json({ title: 'x', status: 500 }, { status: 500 }) : undefined)),
    )
    renderSection()

    expect(await screen.findByText('리뷰 목록을 불러오지 못했어요.')).toBeInTheDocument()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByText('다시 불러온 후기')).toBeInTheDocument()
  })

  it('shows an error with retry when my review fails to load', async () => {
    signIn()
    let fail = true
    server.use(
      http.get('*/api/members/me/reviews', () => (fail ? HttpResponse.json({ title: 'x', status: 500 }, { status: 500 }) : undefined)),
    )
    renderSection()

    expect(await screen.findByText('내 리뷰를 불러오지 못했어요.')).toBeInTheDocument()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByRole('button', { name: '리뷰 쓰기' })).toBeInTheDocument()
  })
})
