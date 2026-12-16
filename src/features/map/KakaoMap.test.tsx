import { act, render, screen } from '@testing-library/react'
import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { KakaoMap } from './KakaoMap'
import { SELECTED_MARKER_IMAGE } from './markerImages'
import { useMapStore } from './useMapStore'
import { PLACE_DEFAULTS } from '../../test/fixtures/places'

// react-kakao-maps-sdk 대역. 실제 라이브러리와 같은 제약을 흉내 낸다.
// - Map: 생성 시 onCreate로 지도 객체를 넘긴다.
// - MapMarker: image가 undefined로 바뀌면 setImage를 생략한다 (마운트 시 이미지만 유지).
const sdk = vi.hoisted(() => ({
  loading: true,
  panTo: vi.fn(),
  mapProps: {} as Record<string, (map: unknown) => void>,
  circles: [] as Record<string, unknown>[],
  /** onCreate로 넘길 지도. 없으면 panTo만 있는 지도 */
  createdMap: null as Record<string, unknown> | null,
}))

// 기본 지도: 지금 저장된 중심을 보이고 범위가 아주 좁다(반경은 최소값). 생성 시 setView가 상태를 바꾸지 않는다.
function defaultMap() {
  const { lat, lng } = useMapStore.getState().center
  const point = { getLat: () => lat, getLng: () => lng }
  return { panTo: sdk.panTo, getCenter: () => point, getBounds: () => ({ getNorthEast: () => point }) }
}

vi.mock('react-kakao-maps-sdk', () => ({
  useKakaoLoader: () => [sdk.loading, undefined],
  Map: ({ children, onCreate, ...props }: { children: ReactNode; onCreate?: (map: unknown) => void }) => {
    sdk.mapProps = props as typeof sdk.mapProps
    useEffect(() => {
      onCreate?.(sdk.createdMap ?? defaultMap())
    }, [onCreate])
    return <div data-testid="map">{children}</div>
  },
  Circle: (props: Record<string, unknown>) => {
    sdk.circles.push(props)
    return <div data-testid="range-circle" />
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
  { id: 1, name: 'A', category: 'CAFE', lat: 37.1, lng: 127.1, allowedPets: ['DOG'], petDedicated: false, ...PLACE_DEFAULTS, petPolicies: [] },
  { id: 2, name: 'B', category: 'PARK', lat: 37.2, lng: 127.2, allowedPets: ['CAT'], petDedicated: false, ...PLACE_DEFAULTS, petPolicies: [] },
]

function renderMap(selectedPlaceId: number | null) {
  const ui = (id: number | null) => <KakaoMap places={PLACES} selectedPlaceId={id} onSelectPlace={vi.fn()} />
  const result = render(ui(selectedPlaceId))
  return { ...result, select: (id: number | null) => result.rerender(ui(id)) }
}

const isSelectedImage = (title: string) =>
  screen.getByTestId(`marker-${title}`).getAttribute('data-image') === SELECTED_MARKER_IMAGE.src

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
  vi.stubEnv('VITE_KAKAO_MAP_APP_KEY', 'test-key')
  vi.stubGlobal('kakao', {
    maps: { LatLng: function (lat: number, lng: number) { return { lat, lng } } },
  })
  sdk.loading = false
  sdk.panTo.mockClear()
  sdk.circles = []
  sdk.createdMap = null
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

describe('KakaoMap 사용자 탐색 감지', () => {
  const map = {
    getCenter: () => ({ getLat: () => 37.5, getLng: () => 127 }),
    // 중심에서 북동쪽 모서리까지 약 4.6km
    getBounds: () => ({ getNorthEast: () => ({ getLat: () => 37.53, getLng: () => 127.04 }) }),
  }

  it.each(['onDragStart', 'onZoomStart'])('%s가 발생하면 탐색한 것으로 표시한다', (event) => {
    renderMap(null)
    expect(useMapStore.getState().explored).toBe(false)
    act(() => sdk.mapProps[event]?.(map))
    expect(useMapStore.getState().explored).toBe(true)
  })

  it('드래그만 검색 라벨을 지우고 줌은 유지한다', () => {
    renderMap(null)
    useMapStore.getState().focusLocation({ lat: 37.5, lng: 127 }, '명동')
    act(() => sdk.mapProps.onZoomStart(map))
    expect(useMapStore.getState().searchLabel).toBe('명동')
    act(() => sdk.mapProps.onDragStart(map))
    expect(useMapStore.getState().searchLabel).toBeNull()
  })

  it('지도 생성 직후에도 발생하는 onIdle은 탐색으로 보지 않는다', () => {
    renderMap(null)
    act(() => sdk.mapProps.onIdle(map))
    expect(useMapStore.getState().center).toEqual({ lat: 37.5, lng: 127 })
    expect(useMapStore.getState().explored).toBe(false)
  })

  it('BUG-R1: 첫 onIdle이 오지 않아도 지도를 만들 때 보이는 범위로 반경을 한 번 정한다(탐색으로 보지 않음)', () => {
    sdk.createdMap = { panTo: sdk.panTo, ...map }
    const views: unknown[] = []
    const unsubscribe = useMapStore.subscribe((s, prev) => {
      if (s.radius !== prev.radius || s.center !== prev.center) views.push({ center: s.center, radius: s.radius })
    })
    renderMap(null)
    unsubscribe()
    expect(useMapStore.getState().center).toEqual({ lat: 37.5, lng: 127 })
    expect(useMapStore.getState().radius).toBe(5000)
    expect(useMapStore.getState().explored).toBe(false)
    expect(views).toHaveLength(1)

    // 그 뒤 같은 화면의 onIdle이 와도 중심·반경은 같다(같은 쿼리 키라 요청이 늘지 않는다).
    act(() => sdk.mapProps.onIdle(map))
    expect(useMapStore.getState().radius).toBe(5000)
  })

  it('onIdle에서 보이는 범위로 반경을 정해 중심과 함께 저장한다', () => {
    renderMap(null)
    act(() => sdk.mapProps.onIdle(map))
    expect(useMapStore.getState().center).toEqual({ lat: 37.5, lng: 127 })
    expect(useMapStore.getState().radius).toBe(5000)
    expect(useMapStore.getState().radiusClamped).toBe(false)
  })

  it('화면이 50km보다 넓으면 반경 50000과 상한 표시를 저장하고, 다시 좁히면 표시를 지운다', () => {
    renderMap(null)
    const wide = {
      getCenter: () => ({ getLat: () => 37.5, getLng: () => 127 }),
      // 북쪽으로 약 0.6도(약 67km)
      getBounds: () => ({ getNorthEast: () => ({ getLat: () => 38.1, getLng: () => 127 }) }),
    }
    act(() => sdk.mapProps.onIdle(wide))
    expect(useMapStore.getState().radius).toBe(50_000)
    expect(useMapStore.getState().radiusClamped).toBe(true)

    act(() => sdk.mapProps.onIdle(map))
    expect(useMapStore.getState().radius).toBe(5000)
    expect(useMapStore.getState().radiusClamped).toBe(false)
  })

  it('아주 가까운 화면(중심과 모서리가 같음)도 최소 반경 3000을 저장한다', () => {
    renderMap(null)
    const tiny = {
      getCenter: () => ({ getLat: () => 37.5, getLng: () => 127 }),
      getBounds: () => ({ getNorthEast: () => ({ getLat: () => 37.5, getLng: () => 127 }) }),
    }
    act(() => sdk.mapProps.onIdle(tiny))
    expect(useMapStore.getState().radius).toBe(3000)
  })
})

describe('KakaoMap 조회 범위 원', () => {
  it('rangeCircle이 없으면 원을 그리지 않는다', () => {
    renderMap(null)
    expect(screen.queryByTestId('range-circle')).not.toBeInTheDocument()
  })

  it('rangeCircle이 있으면 그 중심·반지름으로 숲색 테두리 원을 핀보다 아래에, 누를 수 없게 그린다', () => {
    render(
      <KakaoMap
        places={PLACES}
        selectedPlaceId={null}
        onSelectPlace={vi.fn()}
        rangeCircle={{ center: { lat: 33.46, lng: 126.31 }, radius: 50_000 }}
      />,
    )
    expect(screen.getByTestId('range-circle')).toBeInTheDocument()
    const props = sdk.circles.at(-1)!
    expect(props).toMatchObject({
      center: { lat: 33.46, lng: 126.31 },
      radius: 50_000,
      strokeColor: '#2e6a4c',
      strokeWeight: 2,
      strokeOpacity: 1,
      strokeStyle: 'solid',
      fillColor: '#2e6a4c',
      fillOpacity: 0.06,
    })
    expect(props.zIndex as number).toBeLessThan(0)
    expect(Object.keys(props).filter((key) => key.startsWith('on'))).toEqual([])
  })
})
