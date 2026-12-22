import { act, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { createRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { server } from '../../test/server'
import { renderWithQuery } from '../../test/render'
import { PlaceDetail, type PlaceDetailHandle } from './PlaceDetail'
import { PLACE_DEFAULTS, TEST_PLACES } from '../../test/fixtures/places'

const BASE: Place = {
  id: 500,
  name: '테스트 장소',
  category: 'CULTURE',
  lat: 37.5,
  lng: 127.0,
  allowedPets: ['DOG', 'CAT'],
  petDedicated: false, ...PLACE_DEFAULTS,
  petPolicies: [],
}

function respondWith(place: Place) {
  server.use(http.get('*/api/places/:id', () => HttpResponse.json(place)))
}

describe('PlaceDetail', () => {
  it('[상세 닫기]는 글자 ✕ 대신 읽히지 않는 닫기 그림을 그리고 누르면 닫는다', async () => {
    respondWith(BASE)
    const onClose = vi.fn()
    renderWithQuery(<PlaceDetail placeId={500} onClose={onClose} />)

    const close = screen.getByRole('button', { name: '상세 닫기' })
    expect(close).not.toHaveTextContent('✕')
    expect(close.querySelector('svg[aria-hidden="true"]')).toBeInTheDocument()
    await userEvent.click(close)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('부모가 장소 id를 key로 준 children(리뷰)과 요약의 key가 겹치지 않는다', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const place = TEST_PLACES[0]
    renderWithQuery(
      <PlaceDetail placeId={place.id} onClose={vi.fn()}>
        <p key={place.id}>리뷰 자리</p>
      </PlaceDetail>,
    )
    await screen.findByRole('heading', { name: place.name })
    expect(error.mock.calls.filter((args) => String(args[0]).includes('same key'))).toEqual([])
    error.mockRestore()
  })

  it('카카오 장소 ID가 없으면 카카오맵·네이버 지도는 이름과 주소 앞부분으로 검색하고, 길찾기는 이름과 좌표로 새 탭에서 연다', async () => {
    respondWith({ ...BASE, name: '카페, 숲길', address: '경기도 양평군 옥천면 상곡길 35-4' })
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    const query = encodeURIComponent('카페, 숲길 경기도 양평군')
    const view = await screen.findByRole('link', { name: /카카오맵에서 보기/ })
    expect(view).toHaveAttribute('href', `https://map.kakao.com/?q=${query}`)
    expect(view).toHaveAttribute('target', '_blank')
    expect(view).toHaveAttribute('rel', 'noopener noreferrer')

    const naver = screen.getByRole('link', { name: /네이버 지도에서 보기/ })
    expect(naver).toHaveAttribute('href', `https://map.naver.com/p/search/${query}`)
    expect(naver).toHaveAttribute('target', '_blank')
    expect(naver).toHaveAttribute('rel', 'noopener noreferrer')
    expect(naver).toHaveTextContent('(새 탭)')

    // 이름의 쉼표가 좌표 구분자로 읽히지 않도록 인코딩한다.
    expect(screen.getByRole('link', { name: /길찾기/ })).toHaveAttribute(
      'href',
      'https://map.kakao.com/link/to/%EC%B9%B4%ED%8E%98%2C%20%EC%88%B2%EA%B8%B8,37.5,127',
    )
  })

  it('카카오 장소 ID가 있으면 카카오 장소 상세와 그 장소로 가는 길찾기를 연다', async () => {
    respondWith({ ...BASE, name: '브릭야드', kakaoPlaceId: '1843265871' })
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    const view = await screen.findByRole('link', { name: /카카오맵에서 보기/ })
    expect(view).toHaveAttribute('href', 'https://place.map.kakao.com/1843265871')
    expect(view).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('link', { name: /길찾기/ })).toHaveAttribute(
      'href',
      'https://map.kakao.com/link/to/1843265871',
    )
  })

  it('없는 장소(404)는 안내 문구를 보여준다', async () => {
    renderWithQuery(<PlaceDetail placeId={999} onClose={vi.fn()} />)
    expect(await screen.findByText('장소를 찾을 수 없습니다.')).toBeInTheDocument()
  })

  it('동반 근거를 출처·기준일과 함께 받은 순서대로 보여준다', async () => {
    respondWith({
      ...BASE,
      petPolicies: [
        {
          source: 'KTO',
          sourceName: '출처 가',
          scope: 'PARTIAL',
          allowedPets: ['DOG'],
          sizeLimit: '10kg 이하',
          conditions: '목줄 착용',
          extraFee: '1마리 1만원',
          verifiedOn: '2026-10-01',
          decidesSize: false,
          decidesExtraFee: false,
        },
        { source: 'KCISA', sourceName: '출처 나', scope: 'UNKNOWN', allowedPets: ['CAT'], verifiedOn: '2025-03-02', decidesSize: false, decidesExtraFee: false },
      ],
    })
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    const evidence = await screen.findByRole('region', { name: '출처별 동반 근거' })
    const items = within(evidence).getAllByRole('listitem')
    expect(items).toHaveLength(2)

    expect(within(items[0]).getByText('출처: 출처 가')).toBeInTheDocument()
    expect(within(items[0]).getByText('2026-10-01 기준')).toBeInTheDocument()
    expect(within(items[0]).getByText('일부 구역')).toBeInTheDocument()
    expect(within(items[0]).getByText('강아지')).toBeInTheDocument()
    expect(within(items[0]).getByText('10kg 이하')).toBeInTheDocument()
    expect(within(items[0]).getByText('목줄 착용')).toBeInTheDocument()
    expect(within(items[0]).getByText('1마리 1만원')).toBeInTheDocument()

    expect(within(items[1]).getByText('출처: 출처 나')).toBeInTheDocument()
    expect(within(items[1]).getByText('알 수 없음')).toBeInTheDocument()
    // 생략된 선택 필드는 항목 자체를 보여주지 않는다.
    expect(within(items[1]).queryByText('크기 제한')).not.toBeInTheDocument()
    expect(within(items[1]).queryByText('조건')).not.toBeInTheDocument()
    expect(within(items[1]).queryByText('추가 요금')).not.toBeInTheDocument()
  })

  it('동반 근거가 없으면 없다고 안내한다', async () => {
    respondWith(BASE)
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    const evidence = await screen.findByRole('region', { name: '출처별 동반 근거' })
    expect(within(evidence).getByText('출처가 확인된 동반 근거가 없습니다.')).toBeInTheDocument()
  })

  it('반려동물 전용 장소는 전용 표시를 한다', async () => {
    respondWith({ ...BASE, petDedicated: true })
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)
    expect(await screen.findByText('반려동물 전용')).toBeInTheDocument()
  })

  it('장소를 불러온 뒤에 넘겨받은 영역(리뷰 등)을 함께 보여 준다', async () => {
    respondWith(BASE)
    renderWithQuery(
      <PlaceDetail placeId={500} onClose={vi.fn()}>
        <p>리뷰 영역</p>
      </PlaceDetail>,
    )

    expect(await screen.findByText('리뷰 영역')).toBeInTheDocument()
  })

  it('회원 제보 장소는 머리에 "사용자 제보" 배지를, 이름·주소 아래 링크 위에 안내를 보인다 (AC-F-S-19-2, AC-F-S-20-1·3)', async () => {
    respondWith({ ...BASE, userSubmitted: true, petDedicated: true, address: '서울 마포구 성미산로 12' })
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    const badge = await screen.findByText('사용자 제보')
    expect(badge).toHaveClass('user-badge')
    expect(badge.parentElement?.textContent).toBe('문화시설사용자 제보반려동물 전용')

    const notice = screen.getByText('회원이 제보한 장소예요. 방문 전에 반려동물 동반이 되는지 확인해 주세요.')
    expect(notice).toHaveClass('user-notice')
    expect(notice.textContent).not.toContain('공공데이터')
    const address = screen.getByText('서울 마포구 성미산로 12')
    const links = screen.getByRole('link', { name: /카카오맵에서 보기/ }).parentElement as HTMLElement
    expect(address.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(notice.compareDocumentPosition(links) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('공공데이터 장소 상세에는 배지와 안내가 없다 (AC-F-S-19-3, AC-F-S-20-1)', async () => {
    respondWith(BASE)
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    expect(await screen.findByRole('heading', { name: '테스트 장소' })).toBeInTheDocument()
    expect(screen.queryByText('사용자 제보')).not.toBeInTheDocument()
    expect(screen.queryByText(/회원이 제보한 장소예요/)).not.toBeInTheDocument()
  })

  it('장소 이름 제목은 띠를 닫은 뒤 포커스를 받을 수 있다', async () => {
    respondWith(BASE)
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    expect(await screen.findByRole('heading', { name: '테스트 장소' })).toHaveAttribute('tabindex', '-1')
  })

  it('바깥 닫기 버튼(externalCloseRef)을 받으면 자기 [상세 닫기]를 그리지 않는다(모바일 시트 머리 줄, C1-0 v3 F-1)', async () => {
    respondWith(BASE)
    const externalCloseRef = createRef<HTMLButtonElement>()
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} externalCloseRef={externalCloseRef} />)

    await screen.findByRole('heading', { name: '테스트 장소' })
    expect(screen.queryByRole('button', { name: '상세 닫기' })).not.toBeInTheDocument()
    expect(document.querySelector('.place-detail__close')).not.toBeInTheDocument()
  })

  it('이름이 아직 없으면 focusHead는 바깥 닫기 버튼으로 포커스한다. 이름이 오면 이름 제목으로 간다', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.get('*/api/places/:id', async () => {
        await gate
        return HttpResponse.json(BASE)
      }),
    )
    const externalCloseRef = createRef<HTMLButtonElement>()
    const ref = createRef<PlaceDetailHandle>()
    renderWithQuery(
      <>
        <button ref={externalCloseRef} type="button">
          바깥 닫기
        </button>
        <PlaceDetail ref={ref} placeId={500} onClose={vi.fn()} externalCloseRef={externalCloseRef} />
      </>,
    )

    act(() => ref.current?.focusHead())
    expect(screen.getByRole('button', { name: '바깥 닫기' })).toHaveFocus()

    release()
    const heading = await screen.findByRole('heading', { name: '테스트 장소' })
    act(() => ref.current?.focusHead())
    expect(heading).toHaveFocus()
  })

  it('afterLinks로 넘긴 줄을 외부 지도 링크 줄 바로 아래에 그린다', async () => {
    respondWith({ ...BASE, userSubmitted: true })
    renderWithQuery(
      <PlaceDetail placeId={500} onClose={vi.fn()} afterLinks={(place) => <p data-testid="after-links">{`${place.name} 아래 줄`}</p>}>
        <p>리뷰 영역</p>
      </PlaceDetail>,
    )

    const row = await screen.findByTestId('after-links')
    expect(row).toHaveTextContent('테스트 장소 아래 줄')
    expect(row.previousElementSibling).toHaveClass('place-detail__links')
    expect(row.nextElementSibling).toHaveClass('place-detail__meta')
  })

  it('notFound를 넘기면 404일 때 기본 문구 대신 그것을 보인다', async () => {
    renderWithQuery(<PlaceDetail placeId={999} onClose={vi.fn()} notFound={<p role="status">대신 보일 안내</p>} />)

    expect(await screen.findByText('대신 보일 안내')).toHaveAttribute('role', 'status')
    expect(screen.queryByText('장소를 찾을 수 없습니다.')).not.toBeInTheDocument()
  })

  it('notFound는 404가 아닌 오류에는 쓰지 않는다', async () => {
    server.use(http.get('*/api/places/:id', () => new HttpResponse(null, { status: 500 })))
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} notFound={<p>대신 보일 안내</p>} />)

    expect(await screen.findByText('상세 정보를 불러오지 못했습니다.', {}, { timeout: 5000 })).toBeInTheDocument()
    expect(screen.queryByText('대신 보일 안내')).not.toBeInTheDocument()
  })

  it('이름 바로 아래에 동반 조건 요약을, 식약처 근거가 있으면 배지와 안내를 보여준다', async () => {
    respondWith(TEST_PLACES.find((p) => p.id === 3)!)
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)

    const heading = await screen.findByRole('heading', { name: '테스트 장소 03' })
    const summary = screen.getByRole('region', { name: '동반 조건 요약' })
    expect(heading.nextElementSibling).toBe(summary)
    expect(screen.getByText('식약처 등록 업소')).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('식약처 등록 업소 안내')
  })

  it('식약처 근거가 없으면 배지와 안내가 없다', async () => {
    respondWith(TEST_PLACES.find((p) => p.id === 1)!)
    renderWithQuery(<PlaceDetail placeId={500} onClose={vi.fn()} />)
    await screen.findByRole('region', { name: '동반 조건 요약' })
    expect(screen.queryByText(/식약처/)).not.toBeInTheDocument()
    expect(screen.queryByRole('note')).not.toBeInTheDocument()
  })
})
