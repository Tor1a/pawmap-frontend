import { act, render, screen } from '@testing-library/react'
import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { KakaoMap } from './KakaoMap'
import { SELECTED_MARKER_IMAGE, SUBMISSION_PIN_IMAGE } from './markerImages'
import { useMapStore } from './useMapStore'
import { PLACE_DEFAULTS } from '../../test/fixtures/places'

// react-kakao-maps-sdk 대역. 실제 라이브러리와 같은 제약을 흉내 낸다.
// - Map: 생성 시 onCreate로 지도 객체를 넘긴다.
// - MapMarker: image가 undefined로 바뀌면 setImage를 생략한다 (마운트 시 이미지만 유지).
const sdk = vi.hoisted(() => ({
  loading: true,
  panTo: vi.fn(),
  mapProps: {} as Record<string, (map: unknown) => void>,
  // 크기 변화 처리(relayout)의 호출 순서를 기록한다.
  calls: [] as string[],
  circles: [] as Record<string, unknown>[],
  /** onCreate로 넘길 지도. 없으면 panTo만 있는 지도 */
  createdMap: null as Record<string, unknown> | null,
}))

// 기본 지도: 지금 저장된 중심을 보이고 범위가 아주 좁다(반경은 최소값). 생성 시 setView가 상태를 바꾸지 않는다.
function defaultMap() {
  const { lat, lng } = useMapStore.getState().center
  const point = { getLat: () => lat, getLng: () => lng }
  return {
    panTo: sdk.panTo,
    getCenter: () => point,
    getBounds: () => ({ getNorthEast: () => point }),
    relayout: () => sdk.calls.push('relayout'),
    setCenter: (c: unknown) => sdk.calls.push(`setCenter:${JSON.stringify(c)}`),
  }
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
  CustomOverlayMap: ({ children }: { children: ReactNode }) => <div data-testid="overlay">{children}</div>,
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
  sdk.calls = []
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

describe('KakaoMap 목록에 없는 장소로 이동', () => {
  it('선택한 장소가 목록에 없으면 selectedPosition으로 이동한다', () => {
    const ui = (id: number | null, position?: { lat: number; lng: number }) => (
      <KakaoMap places={PLACES} selectedPlaceId={id} onSelectPlace={vi.fn()} selectedPosition={position} />
    )
    const { rerender } = render(ui(null))
    // 상세를 아직 못 불러와 좌표를 모를 때는 옮기지 않는다.
    rerender(ui(99))
    expect(sdk.panTo).not.toHaveBeenCalled()

    rerender(ui(99, { lat: 37.9, lng: 127.9 }))
    expect(sdk.panTo).toHaveBeenCalledTimes(1)
    expect(sdk.panTo).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 37.9, lng: 127.9 }))

    // 같은 선택에서 좌표가 다시 들어와도 한 번만 옮긴다(사용자가 옮긴 지도를 되돌리지 않음).
    rerender(ui(99, { lat: 37.9, lng: 127.9 }))
    expect(sdk.panTo).toHaveBeenCalledTimes(1)
  })

  it('목록에 있는 장소는 selectedPosition보다 목록 좌표를 쓴다', () => {
    render(<KakaoMap places={PLACES} selectedPlaceId={1} onSelectPlace={vi.fn()} selectedPosition={{ lat: 30, lng: 120 }} />)
    expect(sdk.panTo).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 37.1, lng: 127.1 }))
  })
})

describe('KakaoMap 지도 상태(mapStatus)', () => {
  it('앱 키가 없으면 error다', () => {
    vi.stubEnv('VITE_KAKAO_MAP_APP_KEY', '')
    renderMap(null)
    expect(useMapStore.getState().mapStatus).toBe('error')
  })

  it('SDK를 불러오는 동안 loading, 다 불러오면 ready다', () => {
    sdk.loading = true
    const { select } = renderMap(null)
    expect(useMapStore.getState().mapStatus).toBe('loading')

    sdk.loading = false
    act(() => select(null))
    expect(useMapStore.getState().mapStatus).toBe('ready')
  })
})

describe('KakaoMap 크기 변화', () => {
  it('지도 영역 크기가 바뀌면 중심을 읽고 relayout한 뒤 그 중심으로 되돌린다', () => {
    let resize = () => {}
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          resize = cb
        }
        observe() {}
        disconnect() {}
      },
    )
    // 지도 생성 때 보이는 범위를 한 번 읽으므로(BUG-R1) 크기 변화 전 기록은 지운다.
    const point = { lat: 37.3, lng: 127.3, getLat: () => 37.3, getLng: () => 127.3 }
    sdk.createdMap = {
      ...defaultMap(),
      getCenter: () => {
        sdk.calls.push('getCenter')
        return point
      },
      getBounds: () => ({ getNorthEast: () => point }),
    }
    renderMap(null)
    sdk.calls = []
    act(() => resize())
    expect(sdk.calls).toEqual(['getCenter', 'relayout', `setCenter:${JSON.stringify({ lat: 37.3, lng: 127.3 })}`])
  })
})

describe('KakaoMap 제보 핀', () => {
  it('centerPin이 있으면 가운데 고정 핀과 꼬리표를 그리고, 지도를 움직이는 동안 들어 올린다', () => {
    const point = { getLat: () => 37.5, getLng: () => 127 }
    const map = { getCenter: () => point, getBounds: () => ({ getNorthEast: () => point }) }
    render(<KakaoMap places={PLACES} selectedPlaceId={null} onSelectPlace={vi.fn()} centerPin={{ label: '제보 위치' }} />)
    const pin = screen.getByTestId('center-pin')
    expect(pin).toHaveTextContent('제보 위치')
    expect(pin).toHaveAttribute('aria-hidden', 'true')
    expect(pin).not.toHaveClass('center-pin--lifted')

    act(() => sdk.mapProps.onDragStart(map))
    expect(screen.getByTestId('center-pin')).toHaveClass('center-pin--lifted')
    act(() => sdk.mapProps.onIdle(map))
    expect(screen.getByTestId('center-pin')).not.toHaveClass('center-pin--lifted')
  })

  it('pinned가 있으면 그 좌표에 제보 핀 마커와 꼬리표를 그린다', () => {
    const { rerender } = render(<KakaoMap places={PLACES} selectedPlaceId={null} onSelectPlace={vi.fn()} />)
    expect(screen.queryByTestId('marker-제보 위치')).not.toBeInTheDocument()
    expect(screen.queryByTestId('center-pin')).not.toBeInTheDocument()

    rerender(
      <KakaoMap places={PLACES} selectedPlaceId={null} onSelectPlace={vi.fn()} pinned={{ position: { lat: 37.4, lng: 127.4 }, label: '제보 위치' }} />,
    )
    expect(screen.getByTestId('marker-제보 위치')).toHaveAttribute('data-image', SUBMISSION_PIN_IMAGE.src)
    expect(screen.getByTestId('overlay')).toHaveTextContent('제보 위치')
    expect(screen.queryByTestId('center-pin')).not.toBeInTheDocument()
  })
})
