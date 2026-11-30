import { act, render, screen } from '@testing-library/react'
import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { KakaoMap } from './KakaoMap'

// react-kakao-maps-sdk 대역. 실제 라이브러리와 같은 제약을 흉내 낸다.
// - Map: 생성 시 onCreate로 지도 객체를 넘긴다.
// - MapMarker: image가 undefined로 바뀌면 setImage를 생략한다 (마운트 시 이미지만 유지).
const sdk = vi.hoisted(() => ({
  loading: true,
  panTo: vi.fn(),
}))

vi.mock('react-kakao-maps-sdk', () => ({
  useKakaoLoader: () => [sdk.loading, undefined],
  Map: ({ children, onCreate }: { children: ReactNode; onCreate?: (map: unknown) => void }) => {
    useEffect(() => {
      onCreate?.({ panTo: sdk.panTo })
    }, [onCreate])
    return <div data-testid="map">{children}</div>
  },
  MapMarker: ({ title, image }: { title: string; image?: { src: string } }) => {
    const [src, setSrc] = useState(image?.src ?? 'default')
    useEffect(() => {
      if (image) setSrc(image.src)
    }, [image])
    return <div data-testid={`marker-${title}`} data-image={src} />
  },
}))

const PLACES: Place[] = [
  { id: 1, name: 'A', category: 'CAFE', lat: 37.1, lng: 127.1, allowedPets: ['DOG'] },
  { id: 2, name: 'B', category: 'PARK', lat: 37.2, lng: 127.2, allowedPets: ['CAT'] },
]

function renderMap(selectedPlaceId: number | null) {
  const ui = (id: number | null) => <KakaoMap places={PLACES} selectedPlaceId={id} onSelectPlace={vi.fn()} />
  const result = render(ui(selectedPlaceId))
  return { ...result, select: (id: number | null) => result.rerender(ui(id)) }
}

const isSelectedImage = (title: string) =>
  screen.getByTestId(`marker-${title}`).getAttribute('data-image') !== 'default'

beforeEach(() => {
  vi.stubEnv('VITE_KAKAO_MAP_APP_KEY', 'test-key')
  vi.stubGlobal('kakao', {
    maps: { LatLng: function (lat: number, lng: number) { return { lat, lng } } },
  })
  sdk.loading = false
  sdk.panTo.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('KakaoMap 마커 이미지', () => {
  it('A→B 선택 및 선택 해제 시 이전 마커가 기본 이미지로 돌아온다', () => {
    const { select } = renderMap(1)
    expect(isSelectedImage('A')).toBe(true)
    expect(isSelectedImage('B')).toBe(false)

    select(2)
    expect(isSelectedImage('A')).toBe(false)
    expect(isSelectedImage('B')).toBe(true)

    select(null)
    expect(isSelectedImage('A')).toBe(false)
    expect(isSelectedImage('B')).toBe(false)
  })
})

describe('KakaoMap 선택 장소로 이동', () => {
  it('선택한 장소로 지도를 이동한다', () => {
    const { select } = renderMap(null)
    select(2)
    expect(sdk.panTo).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 37.2, lng: 127.2 }))
  })

  it('SDK 로딩 중에 고른 장소로 지도 생성 후 이동한다', () => {
    sdk.loading = true
    const { select } = renderMap(null)
    expect(screen.queryByTestId('map')).not.toBeInTheDocument()

    select(1) // 지도가 아직 없을 때 선택
    expect(sdk.panTo).not.toHaveBeenCalled()

    sdk.loading = false
    act(() => select(1)) // SDK 로드 완료 → 지도 생성
    expect(sdk.panTo).toHaveBeenCalledTimes(1)
    expect(sdk.panTo).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 37.1, lng: 127.1 }))
  })
})
