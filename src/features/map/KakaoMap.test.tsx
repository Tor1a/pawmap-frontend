import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Place } from '../../shared/api'
import { KakaoMap } from './KakaoMap'
import { pxScale } from './clusterOptions'
import { SELECTED_MARKER_IMAGE, SUBMISSION_PIN_IMAGE } from './markerImages'
import { useMapStore } from './useMapStore'
import { PLACE_DEFAULTS } from '../../test/fixtures/places'
import { setViewportMatches } from '../../test/media'

// react-kakao-maps-sdk 대역. 실제 라이브러리와 같은 제약을 흉내 낸다.
// - Map: 생성 시 onCreate로 지도 객체를 넘긴다.
// - MapMarker: image가 undefined로 바뀌면 setImage를 생략한다 (마운트 시 이미지만 유지).
const sdk = vi.hoisted(() => ({
  loading: true,
  panTo: vi.fn(),
  setLevel: vi.fn(),
  mapProps: {} as Record<string, (map: unknown) => void>,
  // 크기 변화 처리(relayout)의 호출 순서를 기록한다.
  calls: [] as string[],
  circles: [] as Record<string, unknown>[],
  /** onCreate로 넘길 지도. 없으면 기본 지도 */
  createdMap: null as Record<string, unknown> | null,
  /** 기본 지도의 레벨과 보이는 범위(남서·북동 위경도) */
  level: 5,
  bounds: null as { sw: [number, number]; ne: [number, number] } | null,
}))

// 카카오 SDK 전역(kakao.maps) 대역. 묶기 층(useClusterLayer)이 쓰는 것만 둔다.
// WCONGNAMUL은 위경도 × 1,000,000으로 흉내 낸다(레벨 4면 1px = 5, 60px = 위경도 0.0003).
const WCONG_PER_DEGREE = 1_000_000
type Listener = { target: unknown; type: string; handler: () => void }
type FakeOverlay = { options: { content: HTMLElement; zIndex: number; clickable: boolean; position: FakeLatLng }; map: unknown }
type FakeMarker = { options: { title: string; zIndex: number }; map: unknown }
type FakeLatLng = { lat: number; lng: number }
const fake = {
  overlays: [] as FakeOverlay[],
  markers: [] as FakeMarker[],
  listeners: [] as Listener[],
  removed: [] as Listener[],
}

class Coords {
  readonly x: number
  readonly y: number
  constructor(x: number, y: number) {
    this.x = x
    this.y = y
  }
  getX() {
    return this.x
  }
  getY() {
    return this.y
  }
  toLatLng() {
    return new LatLng(this.y / WCONG_PER_DEGREE, this.x / WCONG_PER_DEGREE)
  }
}
class LatLng {
  readonly lat: number
  readonly lng: number
  constructor(lat: number, lng: number) {
    this.lat = lat
    this.lng = lng
  }
  getLat() {
    return this.lat
  }
  getLng() {
    return this.lng
  }
  toCoords() {
    return new Coords(this.lng * WCONG_PER_DEGREE, this.lat * WCONG_PER_DEGREE)
  }
}
const fakeKakao = {
  maps: {
    LatLng,
    Coords,
    Size: class {},
    Point: class {},
    MarkerImage: class {},
    CustomOverlay: class {
      map: unknown = null
      readonly options: FakeOverlay['options']
      constructor(options: FakeOverlay['options']) {
        this.options = options
        fake.overlays.push(this)
      }
      setMap(map: unknown) {
        this.map = map
      }
    },
    Marker: class {
      map: unknown = null
      readonly options: FakeMarker['options']
      constructor(options: FakeMarker['options']) {
        this.options = options
        fake.markers.push(this)
      }
      setMap(map: unknown) {
        this.map = map
      }
    },
    event: {
      addListener: (target: unknown, type: string, handler: () => void) => fake.listeners.push({ target, type, handler }),
      removeListener: (target: unknown, type: string, handler: () => void) => {
        const i = fake.listeners.findIndex((l) => l.target === target && l.type === type && l.handler === handler)
        if (i >= 0) fake.removed.push(...fake.listeners.splice(i, 1))
      },
    },
  },
}

/** 대상에 걸린 SDK 이벤트를 부른다(지도 zoom_changed·idle, 마커 click) */
function fire(target: unknown, type: string) {
  for (const l of fake.listeners.filter((l) => l.target === target && l.type === type)) act(() => l.handler())
}

// 기본 지도: 지금 저장된 중심을 보이고 범위가 아주 좁다(반경은 최소값). 생성 시 setView가 상태를 바꾸지 않는다.
// 묶기 층을 보는 테스트는 sdk.level·sdk.bounds로 레벨과 보이는 범위를 정한다.
function defaultMap() {
  const { lat, lng } = useMapStore.getState().center
  const point = new LatLng(lat, lng)
  return {
    panTo: sdk.panTo,
    setLevel: sdk.setLevel,
    getLevel: () => sdk.level,
    getCenter: () => point,
    getBounds: () =>
      sdk.bounds
        ? { getSouthWest: () => new LatLng(...sdk.bounds!.sw), getNorthEast: () => new LatLng(...sdk.bounds!.ne) }
        : { getSouthWest: () => point, getNorthEast: () => point },
    relayout: () => sdk.calls.push('relayout'),
    setCenter: (c: unknown) => sdk.calls.push(`setCenter:${JSON.stringify(c)}`),
    // 개발 모드 투영 대조(C1)가 쓴다. 투영 상수와 같은 값을 돌려준다.
    getProjection: () => ({
      containerPointFromCoords: (p: LatLng) => {
        const scale = pxScale(sdk.level)
        return { x: p.toCoords().getX() / scale, y: -p.toCoords().getY() / scale }
      },
    }),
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
  MapMarker: ({ title, image, zIndex }: { title: string; image?: { src: string }; zIndex?: number }) => {
    const [src, setSrc] = useState(image?.src ?? 'default')
    useEffect(() => {
      if (image) setSrc(image.src)
    }, [image])
    return <div data-testid={`marker-${title}`} data-image={src} data-z-index={zIndex} />
  },
  CustomOverlayMap: ({ children, zIndex }: { children: ReactNode; zIndex?: number }) => (
    <div data-testid="overlay" data-z-index={zIndex}>
      {children}
    </div>
  ),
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

beforeEach(() => {
  useMapStore.setState(useMapStore.getInitialState(), true)
  vi.stubEnv('VITE_KAKAO_MAP_APP_KEY', 'test-key')
  vi.stubGlobal('kakao', fakeKakao)
  sdk.loading = false
  sdk.panTo.mockClear()
  sdk.setLevel.mockClear()
  sdk.calls = []
  sdk.circles = []
  sdk.createdMap = null
  sdk.level = 5
  sdk.bounds = null
  fake.overlays = []
  fake.markers = []
  fake.listeners = []
  fake.removed = []
})

afterEach(() => {
  // 언마운트 정리가 kakao 전역을 쓰므로 전역을 되돌리기 전에 언마운트한다.
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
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
    getCenter: () => new LatLng(37.5, 127),
    // 중심에서 북동쪽 모서리까지 약 4.6km
    getBounds: () => ({ getNorthEast: () => new LatLng(37.53, 127.04), getSouthWest: () => new LatLng(37.47, 126.96) }),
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
    sdk.createdMap = { ...defaultMap(), ...map }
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
    const point = new LatLng(37.3, 127.3)
    sdk.createdMap = {
      ...defaultMap(),
      getCenter: () => {
        sdk.calls.push('getCenter')
        return point
      },
      getBounds: () => ({ getNorthEast: () => point, getSouthWest: () => point }),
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

// 묶기 층(useClusterLayer). 레벨 4에서 1px = 위경도 0.000005, 60px = 0.0003.
// A·B는 20px 떨어져 묶이고, C는 멀리 떨어져 낱개다. 보이는 범위는 셋을 모두 넣는다.
const near = (id: number, name: string, lat: number, lng: number): Place => ({
  id,
  name,
  category: 'CAFE',
  lat,
  lng,
  allowedPets: ['DOG'],
  petDedicated: false,
  ...PLACE_DEFAULTS,
  petPolicies: [],
})
const CLUSTER_PLACES: Place[] = [near(1, 'A', 37.5, 127), near(2, 'B', 37.5, 127.0001), near(3, 'C', 37.5, 127.01)]

type ClusterProps = Partial<Parameters<typeof KakaoMap>[0]>
function renderClusters(props: ClusterProps = {}) {
  sdk.level = 4
  sdk.bounds = { sw: [37.49, 126.99], ne: [37.51, 127.02] }
  const onSelectPlace = vi.fn()
  const ui = (next: ClusterProps) => (
    <KakaoMap places={CLUSTER_PLACES} selectedPlaceId={null} onSelectPlace={onSelectPlace} {...props} {...next} />
  )
  const result = render(ui({}))
  return { ...result, onSelectPlace, update: (next: ClusterProps) => result.rerender(ui(next)) }
}

const theMap = () => fake.listeners.find((l) => l.type === 'idle')!.target
const shownOverlays = () => fake.overlays.filter((o) => o.map !== null)
const shownMarkers = () => fake.markers.filter((m) => m.map !== null).map((m) => m.options.title)
const frameAttrs = (container: HTMLElement) => {
  const frame = container.querySelector('.map-frame')!
  return [frame.getAttribute('data-cluster-count'), frame.getAttribute('data-clustered-places')]
}

describe('KakaoMap 묶음 동그라미', () => {
  it('가까운 장소는 동그라미(zIndex 0, 누름은 DIV가 받음)로, 먼 장소는 낱개 핀(zIndex 1)으로 그리고 데이터 속성을 적는다', () => {
    const { container } = renderClusters()
    const [overlay] = shownOverlays()
    expect(shownOverlays()).toHaveLength(1)
    expect(overlay.options).toMatchObject({ zIndex: 0, clickable: false })
    const el = overlay.options.content
    expect(el).toHaveTextContent('2')
    expect(el).toHaveClass('cluster-marker', 'cluster-marker--s')
    expect(el).toHaveAttribute('aria-hidden', 'true')
    expect(el).toHaveAttribute('title', '장소 2곳 · 눌러서 확대')
    expect(el).not.toHaveAttribute('tabindex')
    expect(overlay.options.position.lat).toBeCloseTo(37.5, 10)
    expect(overlay.options.position.lng).toBeCloseTo(127.00005, 10)

    expect(shownMarkers()).toEqual(['C'])
    expect(fake.markers[0].options.zIndex).toBe(1)
    expect(frameAttrs(container)).toEqual(['1', '2'])
  })

  it('AC-5-1~5-3: 동그라미를 누르면 그 자리를 고정한 채 한 단계 확대만 하고 장소는 고르지 않는다', async () => {
    const { onSelectPlace } = renderClusters()
    const [overlay] = shownOverlays()
    await userEvent.click(overlay.options.content)
    expect(sdk.setLevel).toHaveBeenCalledTimes(1)
    expect(sdk.setLevel).toHaveBeenCalledWith(3, { anchor: overlay.options.position, animate: true })
    expect(onSelectPlace).not.toHaveBeenCalled()
    expect(sdk.panTo).not.toHaveBeenCalled()
  })

  it('P-12 감속: 감속 모드(prefers-reduced-motion: reduce)에서는 animate: false로 확대한다', async () => {
    setViewportMatches((query) => query === '(prefers-reduced-motion: reduce)')
    renderClusters()
    const [overlay] = shownOverlays()
    await userEvent.click(overlay.options.content)
    expect(sdk.setLevel).toHaveBeenCalledTimes(1)
    expect(sdk.setLevel).toHaveBeenCalledWith(3, { anchor: overlay.options.position, animate: false })
  })

  it('P-12 감속: 누르는 때 설정을 읽는다(처음엔 평소, 켠 뒤엔 animate: false)', async () => {
    renderClusters()
    const [overlay] = shownOverlays()
    await userEvent.click(overlay.options.content)
    expect(sdk.setLevel).toHaveBeenLastCalledWith(3, { anchor: overlay.options.position, animate: true })
    setViewportMatches((query) => query === '(prefers-reduced-motion: reduce)')
    await userEvent.click(overlay.options.content)
    expect(sdk.setLevel).toHaveBeenLastCalledWith(3, { anchor: overlay.options.position, animate: false })
  })

  it('낱개 핀을 누르면 최신 onSelectPlace로 장소를 고른다(리스너를 다시 걸지 않음)', () => {
    const { update } = renderClusters()
    const listenersBefore = fake.listeners.length
    const latest = vi.fn()
    update({ onSelectPlace: latest })
    expect(fake.listeners).toHaveLength(listenersBefore)
    fire(fake.markers[0], 'click')
    expect(latest).toHaveBeenCalledWith(3)
  })

  it('AC-6-1·6-2·6-4: 제보 중에는 눌러도 확대하지 않고, 다시 묶지 않은 채 모양·제목만 바뀐다. 풀면 다시 확대한다', async () => {
    const { update } = renderClusters()
    const [overlay] = shownOverlays()
    const created = fake.overlays.length

    update({ clustersInert: true })
    expect(fake.overlays).toHaveLength(created)
    expect(overlay.map).not.toBeNull()
    const el = overlay.options.content
    expect(el).toHaveClass('cluster-marker--inert')
    expect(el).toHaveAttribute('title', '장소 2곳')
    await userEvent.click(el)
    expect(sdk.setLevel).not.toHaveBeenCalled()

    update({ clustersInert: false })
    expect(fake.overlays).toHaveLength(created)
    expect(el).not.toHaveClass('cluster-marker--inert')
    expect(el).toHaveAttribute('title', '장소 2곳 · 눌러서 확대')
    await userEvent.click(el)
    expect(sdk.setLevel).toHaveBeenCalledTimes(1)
  })

  it('보완 5: 제보 중인 채 다시 묶여도(확대·이동) 새 동그라미는 제보 중 클래스·제목으로 만들어진다', async () => {
    renderClusters({ clustersInert: true })
    const created = fake.overlays.length
    sdk.level = 5
    fire(theMap(), 'zoom_changed')
    sdk.bounds = { sw: [37.48, 126.98], ne: [37.52, 127.03] }
    fire(theMap(), 'idle')
    expect(fake.overlays.length).toBe(created + 2)
    const [overlay] = shownOverlays()
    expect(shownOverlays()).toHaveLength(1)
    expect(overlay).toBe(fake.overlays.at(-1))
    expect(overlay.options.content).toHaveClass('cluster-marker--inert')
    expect(overlay.options.content).toHaveAttribute('title', '장소 2곳')
    await userEvent.click(overlay.options.content)
    expect(sdk.setLevel).not.toHaveBeenCalled()
  })

  it('AC-3-1: 선택 장소는 묶음·낱개에서 빠져 선택 핀(zIndex 3)으로 따로 그리고, 남은 1곳은 낱개로 돌아간다', () => {
    const { container, update } = renderClusters()
    update({ selectedPlaceId: 1 })
    expect(shownOverlays()).toHaveLength(0)
    expect(shownMarkers().sort()).toEqual(['B', 'C'])
    expect(screen.getByTestId('marker-A')).toHaveAttribute('data-image', SELECTED_MARKER_IMAGE.src)
    expect(screen.getByTestId('marker-A')).toHaveAttribute('data-z-index', '3')
    expect(frameAttrs(container)).toEqual(['0', '0'])

    // 낱개였던 C를 고르면 C 낱개 핀은 떼고 선택 핀으로 그린다. 선택이 풀리면 다시 묶인다(AC-3-4).
    update({ selectedPlaceId: 3 })
    expect(shownMarkers()).toEqual([])
    expect(screen.getByTestId('marker-C')).toHaveAttribute('data-z-index', '3')
    expect(screen.queryByTestId('marker-A')).not.toBeInTheDocument()
    expect(frameAttrs(container)).toEqual(['1', '2'])

    update({ selectedPlaceId: null })
    expect(shownMarkers()).toEqual(['C'])
    expect(shownOverlays()).toHaveLength(1)
  })

  it('AC-3-5: 제보 핀과 꼬리표는 zIndex 4로 동그라미·선택 핀보다 위에 그린다', () => {
    renderClusters({ pinned: { position: { lat: 37.5, lng: 127 }, label: '제보 위치' } })
    expect(screen.getByTestId('marker-제보 위치')).toHaveAttribute('data-z-index', '4')
    expect(screen.getByTestId('overlay')).toHaveAttribute('data-z-index', '4')
  })

  it.each([
    ['1곳', [CLUSTER_PLACES[0]], ['A']],
    ['0곳', [], []],
  ])('AC-1-4·1-5: %s이면 동그라미 없이 속성 0/0', (_, places, markers) => {
    const { container } = renderClusters({ places })
    expect(shownOverlays()).toHaveLength(0)
    expect(shownMarkers()).toEqual(markers)
    expect(frameAttrs(container)).toEqual(['0', '0'])
  })

  it('레벨 3에서는 묶지 않고 범위 안 장소를 모두 낱개로 그리며 속성은 0/0이다', () => {
    const { container } = renderClusters()
    sdk.level = 3
    fire(theMap(), 'zoom_changed')
    expect(shownOverlays()).toHaveLength(0)
    expect(shownMarkers().sort()).toEqual(['A', 'B', 'C'])
    expect(frameAttrs(container)).toEqual(['0', '0'])
  })

  it('화면 밖 장소는 붙이지 않는다(바로 밖도, 레벨 3 이하도)', () => {
    const far = near(9, 'Z', 37.5, 127.5)
    // 화면 동쪽 끝(127.02)에서 레벨 4 기준 20px, 레벨 3 기준 40px 바깥. 예전 60px 여백이면 붙던 곳이다.
    const justOutside = near(8, 'Y', 37.5, 127.0201)
    const { container } = renderClusters({ places: [...CLUSTER_PLACES, far, justOutside] })
    expect(shownMarkers()).not.toContain('Z')
    expect(shownMarkers()).not.toContain('Y')
    expect(frameAttrs(container)).toEqual(['1', '2'])
    sdk.level = 3
    fire(theMap(), 'zoom_changed')
    expect(shownMarkers()).not.toContain('Z')
    expect(shownMarkers()).not.toContain('Y')
    expect(shownMarkers().sort()).toEqual(['A', 'B', 'C'])
  })
})

describe('KakaoMap 묶기 층 SDK 객체 수명(C4)', () => {
  it('같은 places로 다시 렌더하거나 같은 레벨·범위로 idle이 오면 다시 묶지 않는다', () => {
    const { update } = renderClusters()
    const created = fake.overlays.length
    update({ places: CLUSTER_PLACES })
    update({ rangeCircle: { center: { lat: 37.5, lng: 127 }, radius: 1000 } })
    fire(theMap(), 'idle')
    expect(fake.overlays).toHaveLength(created)
    expect(fake.markers).toHaveLength(1)
  })

  it('places에서 빠진 장소의 마커는 떼고 클릭 리스너를 푼다. 좌표가 바뀐 장소는 마커를 다시 만든다', () => {
    const { update } = renderClusters()
    const markerC = fake.markers[0]
    update({ places: CLUSTER_PLACES.slice(0, 2) })
    expect(markerC.map).toBeNull()
    expect(fake.removed).toContainEqual(expect.objectContaining({ target: markerC, type: 'click' }))
    expect(shownMarkers()).toEqual([])

    update({ places: [...CLUSTER_PLACES.slice(0, 2), { ...CLUSTER_PLACES[2], lat: 37.501 }] })
    const newC = fake.markers.at(-1)!
    expect(newC).not.toBe(markerC)
    expect(newC.map).not.toBeNull()
  })

  it('C4: 같은 id에 이름만 바뀐 장소는 마커를 다시 만들고 title이 새 이름이다', () => {
    const { update } = renderClusters()
    const markerC = fake.markers.find((m) => m.options.title === 'C')!
    const count = fake.markers.length
    update({ places: [CLUSTER_PLACES[0], CLUSTER_PLACES[1], { ...CLUSTER_PLACES[2], name: 'C2' }] })
    expect(markerC.map).toBeNull()
    expect(fake.markers).toHaveLength(count + 1)
    const renamed = fake.markers.at(-1)!
    expect(renamed.options.title).toBe('C2')
    expect(renamed.map).not.toBeNull()
    expect(shownMarkers()).toEqual(['C2'])
  })

  it('낱개가 묶음에 들어가면 마커는 떼기만 하고 다시 낱개가 되면 같은 마커를 붙인다', () => {
    renderClusters()
    sdk.level = 3
    fire(theMap(), 'zoom_changed')
    const markerA = fake.markers.find((m) => m.options.title === 'A')!
    expect(markerA.map).not.toBeNull()
    sdk.level = 4
    fire(theMap(), 'zoom_changed')
    expect(markerA.map).toBeNull()
    sdk.level = 3
    fire(theMap(), 'zoom_changed')
    expect(fake.markers.filter((m) => m.options.title === 'A')).toEqual([markerA])
    expect(markerA.map).not.toBeNull()
  })

  it('언마운트하면 동그라미·마커를 모두 떼고 지도 이벤트 2개와 마커 클릭 리스너를 푼다', () => {
    const { unmount } = renderClusters()
    sdk.level = 3
    fire(theMap(), 'zoom_changed')
    sdk.level = 4
    fire(theMap(), 'zoom_changed')
    const map = theMap()
    expect(fake.markers.length).toBeGreaterThan(0)
    unmount()
    expect(fake.overlays.every((o) => o.map === null)).toBe(true)
    expect(fake.markers.every((m) => m.map === null)).toBe(true)
    expect(fake.listeners).toEqual([])
    expect(fake.removed.filter((l) => l.target === map).map((l) => l.type).sort()).toEqual(['idle', 'zoom_changed'])
    expect(fake.removed.filter((l) => l.type === 'click')).toHaveLength(fake.markers.length)
  })
})
