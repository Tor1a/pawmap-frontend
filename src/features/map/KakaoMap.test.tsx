import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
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
  error: undefined as Error | undefined,
  panTo: vi.fn(),
  setLevel: vi.fn(),
  mapProps: {} as Record<string, (map: unknown) => void>,
  // 크기 변화 처리(relayout)의 호출 순서를 기록한다.
  calls: [] as string[],
  /** 래퍼 Map이 렌더마다 받은 center prop */
  centerProps: [] as unknown[],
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
type FakeLatLng = { lat: number; lng: number; getLat?: () => number; getLng?: () => number }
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
    Point: class {
      readonly x: number
      readonly y: number
      constructor(x: number, y: number) {
        this.x = x
        this.y = y
      }
    },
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
  useKakaoLoader: () => [sdk.loading, sdk.error],
  // 실제 래퍼(Map.js)와 같은 순서: 지도는 한 번만 만들고, 같은 커밋에서 onCreate 레이아웃 effect → 중심 비교 레이아웃 effect.
  // 중심 effect는 돌 때마다 calls에 'centerEffect'를 남기고, 지도 중심과 center prop이 다르면 setCenter(center prop)로 되돌린다.
  Map: ({ children, onCreate, ...props }: { children: ReactNode; onCreate?: (map: unknown) => void; center: FakeLatLng; keyboardShortcuts?: boolean }) => {
    sdk.mapProps = props as unknown as typeof sdk.mapProps
    sdk.centerProps.push(props.center)
    type FakeMap = { getCenter: () => FakeLatLng; setCenter: (c: unknown) => void }
    // 실제처럼 지도는 첫 커밋의 레이아웃 effect에서 한 번 만들고, onCreate는 그다음 커밋에서 부른다.
    const [map, setMap] = useState<FakeMap>()
    useLayoutEffect(() => {
      setMap((sdk.createdMap ?? defaultMap()) as FakeMap)
    }, [])
    useLayoutEffect(() => {
      if (!map) return
      sdk.calls.push('onCreate')
      onCreate?.(map)
      sdk.calls.push('onCreate:done')
    }, [map, onCreate])
    useLayoutEffect(() => {
      if (!map) return
      sdk.calls.push('centerEffect')
      const now = map.getCenter()
      const lat = typeof now.getLat === 'function' ? now.getLat() : now.lat
      const lng = typeof now.getLng === 'function' ? now.getLng() : now.lng
      if (lat !== props.center.lat || lng !== props.center.lng) map.setCenter(new LatLng(props.center.lat, props.center.lng))
    }, [map, props.center.lat, props.center.lng])
    // 래퍼처럼 undefined면 설정을 건너뛴다(useKakaoMapsSetEffect).
    useLayoutEffect(() => {
      if (map && props.keyboardShortcuts !== undefined) (map as { setKeyboardShortcuts?: (v: boolean) => void }).setKeyboardShortcuts?.(props.keyboardShortcuts)
    }, [map, props.keyboardShortcuts])
    return <div data-testid="map">{map && children}</div>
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
  sdk.error = undefined
  sdk.panTo.mockClear()
  sdk.setLevel.mockClear()
  sdk.calls = []
  sdk.centerProps = []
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
      strokeColor: '#0E7A4F',
      strokeWeight: 2,
      strokeOpacity: 1,
      strokeStyle: 'solid',
      fillColor: '#0E7A4F',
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

// ---------------------------------------------------------------------------
// 지도 틀(PR-C0): viewport, 이동 처리기, 위쪽 기준 크기 대응, 가상 틀 조회, 초점, 잠금 막
// ---------------------------------------------------------------------------

// jsdom은 CSS를 읽지 않으므로 규칙은 파일 글자로 대조한다.
const mapCss = readFileSync(resolve(import.meta.dirname, 'map.css'), 'utf8')

/** 틀(.map-frame)의 크기. clientWidth·clientHeight 대역이 읽는다 */
const frameSize = { w: 360, h: 780 }

type StatefulMap = ReturnType<typeof statefulMap>
/**
 * 상태가 있는 지도 대역(M-A). setCenter가 getCenter 반환값을 바꾸고, relayout은 지금 틀 크기를 받아들인다.
 * 투영은 틀 가운데 = 지도 중심인 평면(레벨별 pxScale과 같은 비율)이다. panTo는 기록만 하고 지도를 옮기지 않는다
 * (애니메이션 중). 끝난 것으로 하려면 finishPan()을 부른다.
 */
function statefulMap(start: { lat: number; lng: number } = useMapStore.getState().focusCenter, opts: { keyboard?: boolean; syncIdle?: boolean; snapPx?: number } = {}) {
  let center = { ...start }
  let size = { ...frameSize }
  let keyboard = opts.keyboard ?? false
  let lastPan: LatLng | null = null
  const k = () => WCONG_PER_DEGREE / pxScale(sdk.level) // 1도당 px
  const toPoint = (p: LatLng) => ({ x: size.w / 2 + (p.lng - center.lng) * k(), y: size.h / 2 - (p.lat - center.lat) * k() })
  const fromPoint = (p: { x: number; y: number }) => new LatLng(center.lat - (p.y - size.h / 2) / k(), center.lng + (p.x - size.w / 2) / k())
  const map = {
    getLevel: () => sdk.level,
    setLevel: sdk.setLevel,
    getCenter: () => new LatLng(center.lat, center.lng),
    setCenter: (p: LatLng) => {
      sdk.calls.push(`setCenter:${JSON.stringify(p)}`)
      center = { lat: p.lat, lng: p.lng }
      // 실제 SDK는 setCenter 안에서 idle을 동기로 낸다(C0-1 첫날 실측).
      if (opts.syncIdle) sdk.mapProps.onIdle?.(map)
      // snapPx: 호출이 끝난 뒤 다시 읽으면 중심이 그만큼(화면 px, 북쪽) 어긋나 있다(C0-5 D-1, 축소 상태 실측 약 1px).
      if (opts.snapPx) center = { lat: center.lat + opts.snapPx / k(), lng: center.lng }
    },
    panTo: (p: LatLng) => {
      sdk.calls.push('panTo')
      sdk.panTo(p)
      lastPan = p
    },
    relayout: () => {
      sdk.calls.push('relayout')
      size = { ...frameSize }
    },
    getBounds: () => ({ getNorthEast: () => fromPoint({ x: size.w, y: 0 }), getSouthWest: () => fromPoint({ x: 0, y: size.h }) }),
    getProjection: () => ({
      containerPointFromCoords: (p: LatLng) => {
        sdk.calls.push('project')
        return toPoint(p)
      },
      coordsFromContainerPoint: (p: { x: number; y: number }) => {
        sdk.calls.push('unproject')
        return fromPoint(p)
      },
    }),
    getKeyboardShortcuts: () => keyboard,
    setKeyboardShortcuts: (v: boolean) => {
      keyboard = v
    },
    // 시험 도우미(SDK에 없음)
    /** 틀 안 화면점의 좌표(기록하지 않음) */
    at: (x: number, y: number) => fromPoint({ x, y }),
    /** 좌표의 틀 안 화면점(기록하지 않음) */
    pointOf: (p: { lat: number; lng: number }) => toPoint(new LatLng(p.lat, p.lng)),
    /** 진행 중인 panTo가 끝난 것으로 한다 */
    finishPan: () => {
      if (lastPan) center = { lat: lastPan.lat, lng: lastPan.lng }
    },
    /** 사용자가 끌어 옮긴 것처럼 중심을 화면 px만큼 옮긴다(기록하지 않음) */
    dragBy: (dx: number, dy: number) => {
      const c = fromPoint({ x: size.w / 2 + dx, y: size.h / 2 + dy })
      center = { lat: c.lat, lng: c.lng }
    },
    keyboard: () => keyboard,
  }
  sdk.createdMap = map as unknown as Record<string, unknown>
  return map
}

/** ResizeObserver 대역. resize()가 콜백을 부른다 */
function stubResizeObserver() {
  const ro = { resize: () => {} }
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        ro.resize = cb
      }
      observe() {}
      disconnect() {}
    },
  )
  return ro
}

/** 틀 크기를 바꾸고 ResizeObserver를 부른다 */
function resizeFrame(ro: { resize: () => void }, h: number, w = frameSize.w) {
  frameSize.h = h
  frameSize.w = w
  act(() => ro.resize())
}

/** 조회값(center·radius·radiusClamped)이 바뀐 횟수 = 조회 키가 바뀌어 요청이 나갈 수 있는 횟수 */
function countViews() {
  const views: unknown[] = []
  const unsubscribe = useMapStore.subscribe((s, prev) => {
    if (s.center !== prev.center || s.radius !== prev.radius || s.radiusClamped !== prev.radiusClamped) views.push(s.center)
  })
  return { views, unsubscribe }
}

const idle = (map: StatefulMap) => act(() => sdk.mapProps.onIdle(map))
const lastSetCenter = () => sdk.calls.filter((c) => c.startsWith('setCenter:')).at(-1)

describe('KakaoMap 지도 틀(PR-C0)', () => {
  let sizeSpies: { mockRestore: () => void }[] = []
  beforeEach(() => {
    frameSize.w = 360
    frameSize.h = 780
    sdk.level = 8
    const size = (key: 'w' | 'h') =>
      function (this: HTMLElement) {
        return this.classList?.contains('map-frame') ? frameSize[key] : 0
      }
    sizeSpies = [
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(size('w')),
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(size('h')),
    ]
  })
  afterEach(() => {
    for (const spy of sizeSpies) spy.mockRestore()
    vi.useRealTimers()
  })

  type CanvasProps = Partial<Parameters<typeof KakaoMap>[0]>
  function renderCanvas(props: CanvasProps = {}) {
    const onSelectPlace = vi.fn()
    const ui = (next: CanvasProps) => <KakaoMap places={[]} selectedPlaceId={null} onSelectPlace={onSelectPlace} {...props} {...next} />
    const result = render(ui({}))
    return { ...result, onSelectPlace, update: (next: CanvasProps) => result.rerender(ui({ ...next })) }
  }

  describe('③ 단계 변경 때 조회 키 불변(/api/places 0건)', () => {
    it('틀 높이를 780→273→636→100으로 바꾸고 idle이 와도 조회값이 한 번도 바뀌지 않는다', () => {
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ viewport: { anchor: 'top', queryHeight: 780 } })
      const { center, radius } = useMapStore.getState()
      const { views, unsubscribe } = countViews()
      for (const h of [273, 636, 100]) {
        resizeFrame(ro, h)
        idle(map)
      }
      unsubscribe()
      expect(views).toHaveLength(0)
      expect(useMapStore.getState().center).toBe(center)
      expect(useMapStore.getState().radius).toBe(radius)
    })

    it('건너뛰기가 풀린 뒤(400ms)의 idle도 키 비교로 바뀌지 않는다(주 장치는 키 비교)', () => {
      vi.useFakeTimers()
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ viewport: { anchor: 'top', queryHeight: 780 } })
      const { views, unsubscribe } = countViews()
      for (const h of [273, 636, 100]) {
        resizeFrame(ro, h)
        act(() => vi.advanceTimersByTime(400))
        idle(map)
      }
      unsubscribe()
      expect(views).toHaveLength(0)
    })

    it('대조: 사용자가 끌어 옮긴 뒤 idle이면 한 번 바뀐다', () => {
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ viewport: { anchor: 'top', queryHeight: 780 } })
      resizeFrame(ro, 273)
      const { views, unsubscribe } = countViews()
      act(() => sdk.mapProps.onDragStart(map))
      map.dragBy(0, 100)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })
  })

  describe('③-a 단계 변경과 panTo가 겹칠 때', () => {
    const AREA = { top: 72, bottom: 273 }
    // 내림(틀 636)에서 화면 y 500에 있는 장소를 누르면 시트가 중간(틀 273)으로 간다.
    // syncIdle: 실제 SDK처럼 setCenter 안에서 idle을 동기로 낸다(C0-3 지적 1).
    function setupPinTap(props: CanvasProps = {}, syncIdle = false) {
      const ro = stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap(undefined, { syncIdle })
      const view = renderCanvas({ viewport: { anchor: 'top', queryHeight: 780, focusArea: AREA }, centerPin: { label: '핀' }, ...props })
      // 첫 이동이 지도를 옮기므로 장소 자리는 그린 뒤에 정한다.
      const far = map.at(180, 500)
      const place = near(7, 'P', far.lat, far.lng)
      return { ro, map, place, ...view }
    }

    it.each([false, true])('panTo → 크기 변화 → idle이면 조회 1회이고, 크기 변화 처리 안(setCenter 바로 뒤)에서 panTo를 한 번 다시 건다(동기 idle %s)', (syncIdle) => {
      const { ro, map, update, place } = setupPinTap({}, syncIdle)
      const { views, unsubscribe } = countViews()
      update({ places: [place], selectedPlaceId: 7 })
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
      expect(screen.getByTestId('center-pin')).not.toHaveClass('center-pin--lifted')

      sdk.calls = []
      resizeFrame(ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(2)
      const setCenterAt = sdk.calls.findIndex((c) => c.startsWith('setCenter:'))
      expect(sdk.calls[setCenterAt - 1]).toBe('relayout')
      expect(sdk.calls.indexOf('panTo')).toBeGreaterThan(setCenterAt)

      map.finishPan()
      // 다시 건 panTo의 목표에서 장소는 새 초점 영역 가운데에 있다.
      expect(map.pointOf(place).y).toBeCloseTo(172.5, 6)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    it('ⓐ panTo → 끌기 시작 → 크기 변화이면 다시 걸지 않는다(사용자 끌기 우선)', () => {
      const { ro, map, update, place } = setupPinTap()
      update({ places: [place], selectedPlaceId: 7 })
      act(() => sdk.mapProps.onDragStart(map))
      resizeFrame(ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })

    it('ⓑ panTo → 선택 해제 → 크기 변화이면 다시 걸지 않는다', () => {
      const { ro, update, place } = setupPinTap()
      update({ places: [place], selectedPlaceId: 7 })
      update({ places: [place], selectedPlaceId: null })
      resizeFrame(ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })

    it('ⓒ panTo → idle → 크기 변화이면 다시 걸지 않는다', () => {
      const { ro, map, update, place } = setupPinTap()
      update({ places: [place], selectedPlaceId: 7 })
      map.finishPan()
      idle(map)
      resizeFrame(ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })

    it.each([false, true])('ⓓ 이미 초점 가운데인 장소(이동량 0)면 panTo도 표시도 없고, 뒤 크기 변화에서 건너뛰기가 켜진다(동기 idle %s)', (syncIdle) => {
      const ro = stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap(undefined, { syncIdle })
      const { update } = renderCanvas({ viewport: { anchor: 'top', queryHeight: 780, focusArea: AREA } })
      idle(map) // 첫 이동 뒤의 idle
      const spot = map.at(180, 172.5)
      const place = near(8, 'Q', spot.lat, spot.lng)
      update({ places: [place], selectedPlaceId: 8 })
      expect(sdk.panTo).not.toHaveBeenCalled()

      resizeFrame(ro, 273)
      // 건너뛰기가 켜졌으므로 그 사이 지도가 움직여도 idle은 조회값을 바꾸지 않는다.
      const { views, unsubscribe } = countViews()
      map.dragBy(0, 100)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(0)
    })

    it('ⓔ panTo 뒤 idle이 오지 않아도 1000ms 뒤 크기 변화에서는 다시 걸지 않는다', () => {
      vi.useFakeTimers()
      const { ro, update, place } = setupPinTap()
      update({ places: [place], selectedPlaceId: 7 })
      act(() => vi.advanceTimersByTime(1000))
      resizeFrame(ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })

    it('(C0-4 ②) A로 panTo 중 초점 영역 안의 B를 고르면 A의 목표를 지워, 크기 변화에서 A로 다시 걸지 않는다', () => {
      const { ro, map, update, place } = setupPinTap({ viewport: { anchor: 'top', queryHeight: 780, focusArea: AREA, panOnlyIfOutside: true } })
      const inside = map.at(180, 200)
      const placeB = near(9, 'B2', inside.lat, inside.lng)
      update({ places: [place, placeB], selectedPlaceId: 7 })
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
      update({ places: [place, placeB], selectedPlaceId: 9 })
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
      resizeFrame(ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })

    it.each([false, true])('L-A: 끌기로 켠 "이동 중"은 1000ms가 지나도 풀리지 않아, 끄는 도중 크기 변화가 끌기 뒤 idle을 삼키지 않는다(동기 idle %s)', (syncIdle) => {
      vi.useFakeTimers()
      const { ro, map } = setupPinTap({}, syncIdle)
      act(() => sdk.mapProps.onDragStart(map))
      act(() => vi.advanceTimersByTime(1500))
      resizeFrame(ro, 273)
      const { views, unsubscribe } = countViews()
      map.dragBy(0, 100)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    it('처리기 이동은 가운데 핀을 들지 않는다', () => {
      setupPinTap()
      act(() => useMapStore.getState().setCenter({ lat: 37.6, lng: 127.1 }))
      expect(screen.getByTestId('center-pin')).not.toHaveClass('center-pin--lifted')
    })
  })

  describe('③-b viewport 없음', () => {
    it('크기 변화 뒤 idle에서도 지금처럼 조회값을 다시 정하고(건너뛰기 없음) 가운데 핀을 내린다', () => {
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ centerPin: { label: '핀' } })
      act(() => sdk.mapProps.onDragStart(map))
      expect(screen.getByTestId('center-pin')).toHaveClass('center-pin--lifted')
      resizeFrame(ro, 400)
      const { views, unsubscribe } = countViews()
      map.dragBy(0, 100)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
      expect(screen.getByTestId('center-pin')).not.toHaveClass('center-pin--lifted')
    })

    it('크기만 바뀐 뒤 바로 온 idle도 조회값을 다시 계산한다(창 크기 변경은 지금처럼)', () => {
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas()
      const { views, unsubscribe } = countViews()
      resizeFrame(ro, 300)
      idle(map)
      unsubscribe()
      // 보이는 틀이 작아져 반경(키)이 바뀌었다.
      expect(views).toHaveLength(1)
    })
  })

  describe('④ 위쪽 기준 크기 대응', () => {
    it('바뀌기 전 투영 → relayout → setCenter 순서로 동기 처리하고 rAF를 쓰지 않으며, 위쪽 끝이 제자리다', () => {
      const raf = vi.spyOn(window, 'requestAnimationFrame')
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ viewport: { anchor: 'top' } })
      const topCenter = map.at(180, 0)
      sdk.calls = []
      resizeFrame(ro, 273)
      expect(sdk.calls.slice(0, 3)).toEqual(['unproject', 'relayout', expect.stringMatching(/^setCenter:/)])
      expect(raf).not.toHaveBeenCalled()
      const p = map.pointOf(topCenter)
      expect(p.x).toBeCloseTo(180, 6)
      expect(p.y).toBeCloseTo(0, 6)
      raf.mockRestore()
    })

    it('생성 직후 첫 알림(크기 같음)은 아무것도 하지 않는다', () => {
      const ro = stubResizeObserver()
      statefulMap()
      renderCanvas({ viewport: { anchor: 'top' } })
      sdk.calls = []
      act(() => ro.resize())
      expect(sdk.calls).toEqual([])
    })

    it('폭이 바뀌면(화면 회전) 이전 가로 가운데 경도가 새 가로 가운데에 오고 위쪽 끝 위도도 그대로다', () => {
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ viewport: { anchor: 'top' } })
      const topCenter = map.at(180, 0)
      resizeFrame(ro, 360, 780)
      const p = map.pointOf(topCenter)
      expect(p.x).toBeCloseTo(390, 6)
      expect(p.y).toBeCloseTo(0, 6)
    })
  })

  describe('⑤ 선택 핀 가림 없음', () => {
    const vp = (area = { top: 72, bottom: 273 }) => ({ anchor: 'top' as const, queryHeight: 780, focusArea: area, panOnlyIfOutside: true })

    it('영역 안 장소는 옮기지 않는다', () => {
      stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap()
      const { update } = renderCanvas({ viewport: vp() })
      const spot = map.at(100, 200)
      const place = near(5, 'S', spot.lat, spot.lng)
      update({ places: [place], selectedPlaceId: 5 })
      expect(sdk.panTo).not.toHaveBeenCalled()
    })

    it.each([636, 100])('틀 %i: y 90(검색 줄 아래 머리가 가림) 장소는 옮긴 뒤 영역 가운데(172.5)에 온다', (h) => {
      stubResizeObserver()
      frameSize.h = h
      const map = statefulMap()
      const { update } = renderCanvas({ viewport: vp() })
      const spot = map.at(100, 90)
      const place = near(5, 'S', spot.lat, spot.lng)
      update({ places: [place], selectedPlaceId: 5 })
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
      map.finishPan()
      // 가로는 틀 가운데로, 세로는 영역 가운데로 온다.
      const p = map.pointOf(place)
      expect(p.x).toBeCloseTo(180, 6)
      expect(p.y).toBeCloseTo(172.5, 6)
    })

    it('panOnlyIfOutside가 없으면 영역 안 장소도 영역 가운데로 옮긴다', () => {
      stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap()
      const { update } = renderCanvas({ viewport: { anchor: 'top', focusArea: { top: 72, bottom: 273 } } })
      const spot = map.at(100, 200)
      const place = near(5, 'S', spot.lat, spot.lng)
      update({ places: [place], selectedPlaceId: 5 })
      map.finishPan()
      expect(map.pointOf(place).y).toBeCloseTo(172.5, 6)
    })

    it('viewport가 없으면 지금처럼 장소 좌표로 panTo한다', () => {
      stubResizeObserver()
      const map = statefulMap()
      const spot = map.at(100, 90)
      const place = near(5, 'S', spot.lat, spot.lng)
      const { update } = renderCanvas({ places: [place] })
      update({ places: [place], selectedPlaceId: 5 })
      expect(sdk.panTo).toHaveBeenLastCalledWith(expect.objectContaining({ lat: spot.lat, lng: spot.lng }))
    })
  })

  // C2 데스크톱 viewport(D-2): focusArea 없이 { anchor: 'center', panOnlyIfOutside: true }. 틀 전체로 안인지 보고, 밖일 때만 develop과 같은 좌표로 옮긴다
  const DESKTOP = { anchor: 'center' as const, panOnlyIfOutside: true }

  describe('C2 ① focusArea 없음 + panOnlyIfOutside: 틀 안', () => {
    it('틀 안 장소는 옮기지 않고 조회값도 바뀌지 않는다', () => {
      stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap()
      const { update } = renderCanvas({ viewport: DESKTOP })
      const spot = map.at(100, 600)
      const place = near(5, 'S', spot.lat, spot.lng)
      const { views, unsubscribe } = countViews()
      update({ places: [place], selectedPlaceId: 5 })
      expect(sdk.panTo).not.toHaveBeenCalled()
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(0)
    })
  })

  describe('C2 ② focusArea 없음 + panOnlyIfOutside: 틀 밖', () => {
    it('장소 좌표로 panTo 1회이고(develop과 같은 좌표), 이동 뒤 idle에서 조회값을 다시 정하며 크기 변화에서 다시 걸지 않는다', () => {
      const ro = stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap()
      const { update } = renderCanvas({ viewport: DESKTOP })
      const spot = map.at(100, 900)
      const place = near(5, 'S', spot.lat, spot.lng)
      const { views, unsubscribe } = countViews()
      update({ places: [place], selectedPlaceId: 5 })
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
      expect(sdk.panTo).toHaveBeenLastCalledWith(expect.objectContaining({ lat: spot.lat, lng: spot.lng }))

      map.finishPan()
      idle(map)
      unsubscribe()
      // 이동 뒤 idle은 조회값을 다시 정한다(develop과 같음). 표시(startCodeMove·setPanTarget)를 부르지 않는 것은
      // 이 viewport(anchor center, queryHeight 없음)에서 동작 차이가 없어 테스트로 가르지 못한다. 분기 diff로 본다(분장 2.5-1)
      expect(views).toHaveLength(1)
      resizeFrame(ro, 500)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })
  })

  describe('C2 ③ focusArea 있음', () => {
    it('지금 경로 그대로: 영역 밖 장소는 영역 가운데로 옮긴다', () => {
      stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap()
      const { update } = renderCanvas({ viewport: { ...DESKTOP, anchor: 'top', queryHeight: 780, focusArea: { top: 72, bottom: 273 } } })
      const spot = map.at(100, 500)
      const place = near(5, 'S', spot.lat, spot.lng)
      update({ places: [place], selectedPlaceId: 5 })
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
      map.finishPan()
      const p = map.pointOf(place)
      expect(p.x).toBeCloseTo(180, 6)
      expect(p.y).toBeCloseTo(172.5, 6)
    })
  })

  describe('⑥ 이동 처리기', () => {
    it('handleCreate 안(onCreate 흐름)에서 등록되고 언마운트하면 해제된다', () => {
      const unsubscribe = useMapStore.subscribe((s, prev) => {
        if (s.mover !== prev.mover) sdk.calls.push(s.mover ? 'mover' : 'mover:null')
      })
      statefulMap()
      const { unmount } = renderCanvas()
      const at = sdk.calls.indexOf('mover')
      expect(sdk.calls.indexOf('onCreate')).toBeLessThan(at)
      expect(at).toBeLessThan(sdk.calls.indexOf('onCreate:done'))
      unmount()
      unsubscribe()
      expect(useMapStore.getState().mover).toBeNull()
    })

    it('지도 로딩이 실패하면 처리기를 해제하고, 이동 요청은 조회 중심만 바꾼다', () => {
      statefulMap()
      const { update } = renderCanvas()
      expect(useMapStore.getState().mover).not.toBeNull()
      sdk.error = new Error('load')
      update({})
      expect(useMapStore.getState().mover).toBeNull()
      act(() => useMapStore.getState().setCenter({ lat: 35.1, lng: 129 }))
      expect(useMapStore.getState().center).toEqual({ lat: 35.1, lng: 129 })
    })

    it('viewport가 없으면 setCenter 1회, 투영 0회이고 조회값은 보이는 틀 그대로다', () => {
      statefulMap()
      renderCanvas()
      sdk.calls = []
      act(() => useMapStore.getState().setCenter({ lat: 37.6, lng: 127.1 }))
      expect(sdk.calls.filter((c) => c.startsWith('setCenter:'))).toHaveLength(1)
      expect(sdk.calls.filter((c) => c === 'project' || c === 'unproject')).toEqual([])
      expect(useMapStore.getState().center).toEqual({ lat: 37.6, lng: 127.1 })
      expect(useMapStore.getState().focusCenter).toEqual({ lat: 37.6, lng: 127.1 })
    })

    it('viewport가 있으면 두 단계(target을 가운데로 → 초점 영역 가운데로) setCenter이고 보이는 중심 = target이다', () => {
      frameSize.h = 636
      const map = statefulMap()
      renderCanvas({ viewport: { anchor: 'top', queryHeight: 780, focusArea: { top: 72, bottom: 273 } } })
      sdk.calls = []
      const target = { lat: 37.6, lng: 127.1 }
      act(() => useMapStore.getState().setCenter(target))
      const moves = sdk.calls.filter((c) => c.startsWith('setCenter:'))
      expect(moves).toHaveLength(2)
      expect(moves[0]).toBe(`setCenter:${JSON.stringify(target)}`)
      expect(useMapStore.getState().focusCenter).toEqual(target)
      const p = map.pointOf(target)
      expect(p.x).toBeCloseTo(180, 6)
      expect(p.y).toBeCloseTo(172.5, 6)
      // 조회 중심은 가상 틀(높이 780) 가운데다.
      const q = useMapStore.getState().center
      const qp = map.pointOf(q)
      expect(qp.y).toBeCloseTo(390, 6)
    })

    it('스토어 center가 바뀌어도 래퍼 center prop은 처음 값 그대로다', () => {
      statefulMap()
      renderCanvas()
      act(() => useMapStore.getState().setCenter({ lat: 37.6, lng: 127.1 }))
      act(() => useMapStore.getState().focusLocation({ lat: 33.4889, lng: 126.5 }, '제주'))
      expect(new Set(sdk.centerProps.map((c) => JSON.stringify(c)))).toEqual(new Set([JSON.stringify(useMapStore.getInitialState().focusCenter)]))
    })

    it('(N-3) focusArea를 {72,273}에서 {72,600}으로 바꾼 뒤 setCenter(X)면 X가 새 영역 가운데(336)에 놓이고 onCreate는 한 번이다', () => {
      frameSize.h = 636
      const map = statefulMap()
      const { update } = renderCanvas({ viewport: { anchor: 'top', queryHeight: 780, focusArea: { top: 72, bottom: 273 } } })
      update({ viewport: { anchor: 'top', queryHeight: 780, focusArea: { top: 72, bottom: 600 } } })
      const X = { lat: 37.6, lng: 127.1 }
      act(() => useMapStore.getState().setCenter(X))
      expect(map.pointOf(X).y).toBeCloseTo(336, 6)
      expect(sdk.calls.filter((c) => c === 'onCreate')).toHaveLength(1)
    })
  })

  describe('⑥ SDK가 setCenter 안에서 idle을 동기로 낼 때(실측 동작)', () => {
    it.each([
      ['viewport 있음', { anchor: 'top' as const, queryHeight: 780, focusArea: { top: 72, bottom: 273 } }, 273],
      ['viewport 없음', undefined, 780],
    ])('%s: 지명 검색 1회에 조회값이 한 번만 바뀌고, 그 뒤 idle의 키와 같다(요청 1건)', (_, viewport, h) => {
      frameSize.h = h
      const map = statefulMap(undefined, { syncIdle: true })
      renderCanvas({ viewport })
      const { views, unsubscribe } = countViews()
      act(() => useMapStore.getState().focusLocation({ lat: 33.4996, lng: 126.5312 }, '제주'))
      expect(views).toHaveLength(1)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })
  })

  describe('C0-4 반영(동기 idle)', () => {
    it('③ 끄는 도중 이동 요청이 오면 처리기가 끝날 때 가운데 핀을 내린다(develop과 같음)', () => {
      const map = statefulMap(undefined, { syncIdle: true })
      renderCanvas({ centerPin: { label: '핀' } })
      act(() => sdk.mapProps.onDragStart(map))
      expect(screen.getByTestId('center-pin')).toHaveClass('center-pin--lifted')
      act(() => useMapStore.getState().setCenter({ lat: 37.6, lng: 127.1 }))
      expect(screen.getByTestId('center-pin')).not.toHaveClass('center-pin--lifted')
    })

    it('① 위쪽 기준에서 폭이 바뀌면(화면 회전) idle을 기다리지 않고 조회값을 한 번 다시 정한다', () => {
      const ro = stubResizeObserver()
      const map = statefulMap(undefined, { syncIdle: true })
      renderCanvas({ viewport: { anchor: 'top', queryHeight: 780 } })
      const { views, unsubscribe } = countViews()
      resizeFrame(ro, 360, 780)
      expect(views).toHaveLength(1)
      // 그 뒤 idle은 키가 같아 바꾸지 않는다.
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    it('① 폭이 그대로면(높이만 바뀜) 조회값을 바꾸지 않는다', () => {
      const ro = stubResizeObserver()
      statefulMap(undefined, { syncIdle: true })
      renderCanvas({ viewport: { anchor: 'top', queryHeight: 780 } })
      const { views, unsubscribe } = countViews()
      resizeFrame(ro, 273)
      unsubscribe()
      expect(views).toHaveLength(0)
    })
  })

  // viewport 없음: 첫 이동은 develop applyView처럼 지도에서 읽고(BUG-R1), 나머지 이동은 develop setCenter·focusLocation처럼
  // 후보 좌표 그대로다(C0-5 D-1). 대역은 setCenter 뒤 다시 읽으면 1px 어긋나는 지도(축소 상태 실측)다.
  describe('C0-5 D-1 viewport 없는 처리기는 후보 좌표 그대로(develop과 같음)', () => {
    it('setCenter 뒤 다시 읽은 중심이 1px 어긋나도 지명 검색의 조회 중심·보이는 중심은 후보 좌표와 정확히 같고, 키는 한 번만 바뀐다', () => {
      const map = statefulMap(undefined, { syncIdle: true, snapPx: 1 })
      renderCanvas()
      const target = { lat: 37.5759, lng: 126.9768 }
      const { views, unsubscribe } = countViews()
      act(() => useMapStore.getState().focusLocation(target, '광화문'))
      expect(useMapStore.getState().center).toEqual(target)
      expect(useMapStore.getState().focusCenter).toEqual(target)
      expect(views).toHaveLength(1)
      // 반경은 지금처럼 지도에서 정한다(보이는 틀 기준).
      expect(useMapStore.getState().radius).toBeGreaterThanOrEqual(3000)
      expect(map.getCenter().lat).not.toBe(target.lat)
      unsubscribe()
    })

    // 현재 위치(useCurrentLocation)·제보 재중심(useSubmissionAssembly onRecenter)도 이 경로(스토어 setCenter)로 처리기를 부른다.
    it('setCenter 경로도 1px 어긋나는 지도에서 조회 중심·보이는 중심이 후보 좌표와 정확히 같고, 키는 한 번만 바뀐다', () => {
      const map = statefulMap(undefined, { syncIdle: true, snapPx: 1 })
      renderCanvas()
      const target = { lat: 37.5547, lng: 126.9707 }
      const { views, unsubscribe } = countViews()
      act(() => useMapStore.getState().setCenter(target))
      expect(useMapStore.getState().center).toEqual(target)
      expect(useMapStore.getState().focusCenter).toEqual(target)
      expect(views).toHaveLength(1)
      expect(map.getCenter().lat).not.toBe(target.lat)
      unsubscribe()
    })

    it('ⓐ 첫 이동은 지도에서 읽은 중심을 쓰고(BUG-R1), 그 뒤 같은 화면의 idle에서 조회값이 바뀌지 않는다', () => {
      const { views, unsubscribe } = countViews()
      const map = statefulMap(undefined, { syncIdle: true, snapPx: 1 })
      renderCanvas()
      const read = { lat: map.getCenter().getLat(), lng: map.getCenter().getLng() }
      expect(read).not.toEqual(useMapStore.getInitialState().focusCenter)
      expect(useMapStore.getState().center).toEqual(read)
      expect(useMapStore.getState().focusCenter).toEqual(read)
      expect(views).toHaveLength(1)
      idle(map)
      expect(views).toHaveLength(1)
      unsubscribe()
    })

    it('ⓑ 첫 이동도 처리기를 지나 setCenter 안의 동기 idle을 건너뛰므로, 생성부터 첫 이동까지 조회값 변경이 정확히 1회다', () => {
      const { views, unsubscribe } = countViews()
      statefulMap(undefined, { syncIdle: true, snapPx: 1 })
      renderCanvas()
      expect(views).toHaveLength(1)
      unsubscribe()
    })

    it('ⓒ queryHeight 없이 focusArea만 있으면 조회 중심은 후보 좌표, 보이는 중심은 지도에서 읽은 영역 가운데다', () => {
      stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap(undefined, { syncIdle: true, snapPx: 1 })
      const area = { top: 72, bottom: 273 }
      renderCanvas({ viewport: { anchor: 'top', focusArea: area } })
      const target = { lat: 37.5759, lng: 126.9768 }
      const { views, unsubscribe } = countViews()
      act(() => useMapStore.getState().focusLocation(target, '광화문'))
      expect(useMapStore.getState().center).toEqual(target)
      const mid = map.at(frameSize.w / 2, (area.top + area.bottom) / 2)
      const { focusCenter } = useMapStore.getState()
      expect(focusCenter).not.toEqual(target)
      expect(focusCenter.lat).toBeCloseTo(mid.lat, 9)
      expect(focusCenter.lng).toBeCloseTo(mid.lng, 9)
      expect(views).toHaveLength(1)
      unsubscribe()
    })
  })

  describe('⑥-a 로딩 중 setCenter(X) → 로딩 끝', () => {
    const X = { lat: 35.1, lng: 129.04 }

    it('래퍼가 처음 받은 center가 X이고 첫 호출이 X로 한 번 불리며 조회값이 X 기준이다', () => {
      sdk.loading = true
      const { update } = renderCanvas()
      act(() => useMapStore.getState().setCenter(X))
      statefulMap()
      sdk.loading = false
      act(() => update({}))
      expect(sdk.centerProps[0]).toEqual(X)
      expect(sdk.calls.filter((c) => c.startsWith('setCenter:'))).toEqual([`setCenter:${JSON.stringify(X)}`])
      expect(useMapStore.getState().center).toEqual(X)
      expect(useMapStore.getState().center).not.toEqual(useMapStore.getInitialState().center)
    })

    it('(M-A) 초점 영역이 있을 때 생성 뒤 마지막 setCenter는 X를 영역 가운데(172.5)에 두는 중심이고, 래퍼 중심 effect 뒤에 일어나 되돌려지지 않는다', () => {
      sdk.loading = true
      frameSize.h = 273
      const { update } = renderCanvas({ viewport: { anchor: 'top', queryHeight: 780, focusArea: { top: 72, bottom: 273 } } })
      act(() => useMapStore.getState().setCenter(X))
      const map = statefulMap()
      sdk.loading = false
      act(() => update({}))
      // 첫 이동(두 단계: X → X를 영역 가운데에 두는 중심)은 모두 래퍼 중심 effect(onCreate와 같은 커밋) 뒤, 다음 커밋에서 일어난다.
      // 그래서 래퍼가 첫 center prop(X)으로 되돌리는 setCenter가 그 뒤에 없다.
      const moves = sdk.calls.flatMap((c, i) => (c.startsWith('setCenter:') ? [i] : []))
      expect(moves).toHaveLength(2)
      expect(sdk.calls[moves[0]]).toBe(`setCenter:${JSON.stringify(X)}`)
      for (const i of moves) {
        expect(i).toBeGreaterThan(sdk.calls.indexOf('centerEffect'))
        expect(i).toBeGreaterThan(sdk.calls.indexOf('onCreate:done'))
      }
      expect(lastSetCenter()).not.toBe(`setCenter:${JSON.stringify(X)}`)
      const p = map.pointOf(X)
      expect(p.x).toBeCloseTo(180, 6)
      expect(p.y).toBeCloseTo(172.5, 6)
    })
  })

  describe('⑥-b 보이는 중심(focusCenter) 갱신', () => {
    it('키가 같은 작은 끌기(약 5m) 뒤 idle은 조회값을 바꾸지 않지만 보이는 중심은 새 중심이다', () => {
      const map = statefulMap({ lat: 37.5, lng: 127 })
      renderCanvas()
      const { views, unsubscribe } = countViews()
      act(() => sdk.mapProps.onDragStart(map))
      map.dragBy(0, -0.5) // 레벨 8에서 0.5px ≈ 4.4m 북쪽
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(0)
      expect(useMapStore.getState().focusCenter).toEqual({ lat: map.getCenter().lat, lng: map.getCenter().lng })
      expect(useMapStore.getState().focusCenter.lat).toBeGreaterThan(37.5)
    })

    it('focusArea만 바뀌면 보이는 중심과 가운데 핀 y가 함께 바뀌고 조회값은 그대로다', () => {
      frameSize.h = 636
      const map = statefulMap()
      const { update } = renderCanvas({ centerPin: { label: '핀' }, viewport: { anchor: 'top', queryHeight: 780, focusArea: { top: 72, bottom: 600 } } })
      const { views, unsubscribe } = countViews()
      update({ centerPin: { label: '핀' }, viewport: { anchor: 'top', queryHeight: 780, focusArea: { top: 72, bottom: 273 } } })
      unsubscribe()
      expect(views).toHaveLength(0)
      expect(map.pointOf(useMapStore.getState().focusCenter).y).toBeCloseTo(172.5, 6)
      expect(screen.getByTestId('center-pin').style.getPropertyValue('--center-pin-y')).toBe('172.5px')
    })

    it('건너뛴 idle 뒤에도 보이는 중심은 새 값이다', () => {
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ viewport: { anchor: 'top', queryHeight: 780 } })
      resizeFrame(ro, 273)
      const { views, unsubscribe } = countViews()
      map.dragBy(0, 40)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(0)
      expect(useMapStore.getState().focusCenter).toEqual({ lat: map.getCenter().lat, lng: map.getCenter().lng })
    })
  })

  describe('⑧ 잠금 막(로고 보임)', () => {
    const locks = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('.map-lock'))

    it('lock이 있으면 투명한 막 세 장이 로고 링크 상자만 비우고, 누름은 onPointerDown으로 가며 키보드 조작을 끈다', () => {
      const onPointerDown = vi.fn()
      statefulMap()
      const { container, onSelectPlace } = renderCanvas({ places: PLACES, selectedPlaceId: 1, viewport: { anchor: 'top', lock: { onPointerDown } } })
      const shown = locks(container)
      expect(shown).toHaveLength(3)
      expect(shown.map((el) => [el.style.left, el.style.right, el.style.top, el.style.bottom, el.style.width, el.style.height])).toEqual([
        ['0px', '0px', '0px', '24px', '', ''],
        ['0px', '', '', '0px', '96px', '24px'],
        ['152px', '0px', '', '0px', '', '24px'],
      ])
      for (const el of shown) {
        expect(el).toHaveAttribute('aria-hidden', 'true')
        expect(el).not.toHaveAttribute('tabindex')
        expect(el.style.background).toBe('')
        expect(el.style.backgroundColor).toBe('')
        expect(el.style.backgroundImage).toBe('')
        expect(el.style.opacity).toBe('')
        expect(el.style.boxShadow).toBe('')
      }
      fireEvent.pointerDown(shown[0])
      fireEvent.click(shown[0])
      expect(onPointerDown).toHaveBeenCalledTimes(1)
      expect(onSelectPlace).not.toHaveBeenCalled()
      expect((sdk.mapProps as Record<string, unknown>).keyboardShortcuts).toBe(false)
      expect(container.querySelector('.map-frame')).toHaveClass('map-frame--locked')
    })

    it('map.css의 막 규칙은 touch-action: none이고 배경·불투명도·그림자가 없다', () => {
      const rule = /\.map-lock\s*\{([^}]*)\}/.exec(mapCss)?.[1] ?? ''
      expect(rule).toMatch(/touch-action:\s*none/)
      expect(rule).toMatch(/z-index:\s*3/)
      expect(rule).not.toMatch(/background|opacity|box-shadow|filter/)
      expect(/\.map-frame--locked\s*\{([^}]*)\}/.exec(mapCss)?.[1]).toMatch(/isolation:\s*isolate/)
    })

    it('lock이 없으면 막·클래스가 없고 키보드 설정을 넘기지 않는다(지금과 같음)', () => {
      statefulMap()
      const { container } = renderCanvas({ viewport: { anchor: 'top' } })
      expect(locks(container)).toHaveLength(0)
      expect(container.querySelector('.map-frame')).not.toHaveClass('map-frame--locked')
      expect((sdk.mapProps as Record<string, unknown>).keyboardShortcuts).toBeUndefined()
    })

    it('(D-1) 잠금 → 해제 뒤 키보드 설정이 잠금 전 값과 같다', () => {
      const map = statefulMap(undefined, { keyboard: true })
      const { update, container } = renderCanvas({ viewport: { anchor: 'top' } })
      expect(map.keyboard()).toBe(true)
      update({ viewport: { anchor: 'top', lock: {} } })
      expect(map.keyboard()).toBe(false)
      update({ viewport: { anchor: 'top' } })
      expect(map.keyboard()).toBe(true)
      expect(locks(container)).toHaveLength(0)
    })

    it('(QA BUG-1) 로고가 왼쪽 끝(x 10)에 있으면 잰 상자로 비운다: 셋째 막 left 54px, 둘째 막 폭 0', () => {
      const frames: FrameRequestCallback[] = []
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
      vi.stubGlobal('cancelAnimationFrame', () => {})
      // 틀 320×780(화면 왼쪽 위 0,0). 로고 링크는 x 10~42, 아래에서 9~19px(SDK가 330 미만에서 놓는 자리).
      const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top }) as DOMRect
      const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.classList.contains('map-frame')) return rect(0, 0, 320, 780)
        return this.tagName === 'A' ? rect(10, 761, 42, 771) : rect(0, 0, 0, 0)
      })
      statefulMap()
      const { container } = renderCanvas({ viewport: { anchor: 'top', lock: {} } })
      container.querySelector('.map-frame')!.insertAdjacentHTML('beforeend', '<a href="#"><img alt="Kakao 맵으로 이동(새창열림)"></a>')
      // 재기 전에는 고정값(96·152·24)이다.
      expect(locks(container)[2].style.left).toBe('152px')
      expect(frames).toHaveLength(1)
      act(() => frames.splice(0).forEach((cb) => cb(0)))
      const shown = locks(container)
      expect(shown).toHaveLength(3)
      expect(shown.map((el) => [el.style.left, el.style.right, el.style.top, el.style.bottom, el.style.width, el.style.height])).toEqual([
        ['0px', '0px', '0px', '24px', '', ''],
        ['0px', '', '', '0px', '0px', '24px'],
        ['54px', '0px', '', '0px', '', '24px'],
      ])
      spy.mockRestore()
    })
  })

  describe('③-a 보강(C0-2): 순서를 바꾼 겹침', () => {
    const AREA = { top: 72, bottom: 273 }
    function setup() {
      const ro = stubResizeObserver()
      frameSize.h = 636
      const map = statefulMap()
      const view = renderCanvas({ viewport: { anchor: 'top', queryHeight: 780, focusArea: AREA }, centerPin: { label: '핀' } })
      const far = map.at(180, 500)
      const place = near(7, 'P', far.lat, far.lng)
      return { ro, map, place, ...view }
    }

    it('크기 변화 → panTo → idle: panTo는 한 번뿐이고(다시 걸 것이 없음) 조회는 1회다', () => {
      const { ro, map, update, place } = setup()
      const { views, unsubscribe } = countViews()
      resizeFrame(ro, 273)
      update({ places: [place], selectedPlaceId: 7 })
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
      map.finishPan()
      expect(map.pointOf(place).y).toBeCloseTo(172.5, 6)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    it('크기 변화 → idle → panTo → idle: 앞 idle은 조회를 바꾸지 않고 뒤 idle에서만 1회다', () => {
      const { ro, map, update, place } = setup()
      const { views, unsubscribe } = countViews()
      resizeFrame(ro, 273)
      idle(map)
      expect(views).toHaveLength(0)
      update({ places: [place], selectedPlaceId: 7 })
      map.finishPan()
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })

    it('panTo → 크기 변화 → 크기 변화: 크기가 바뀔 때마다 한 번씩 다시 걸고, 마지막 목표에서 장소가 영역 가운데다', () => {
      const { ro, map, update, place } = setup()
      update({ places: [place], selectedPlaceId: 7 })
      resizeFrame(ro, 273)
      resizeFrame(ro, 100)
      expect(sdk.panTo).toHaveBeenCalledTimes(3)
      map.finishPan()
      expect(map.pointOf(place).y).toBeCloseTo(172.5, 6)
    })

    it('panTo → 크기 변화 → 끌기 시작 → 크기 변화: 첫 크기 변화에서만 다시 건다', () => {
      const { ro, map, update, place } = setup()
      update({ places: [place], selectedPlaceId: 7 })
      resizeFrame(ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(2)
      act(() => sdk.mapProps.onDragStart(map))
      resizeFrame(ro, 636)
      expect(sdk.panTo).toHaveBeenCalledTimes(2)
    })

    it('panTo → 크기 변화 → idle → 크기 변화: idle 뒤 크기 변화에서는 다시 걸지 않는다', () => {
      const { ro, map, update, place } = setup()
      update({ places: [place], selectedPlaceId: 7 })
      resizeFrame(ro, 273)
      map.finishPan()
      idle(map)
      resizeFrame(ro, 636)
      expect(sdk.panTo).toHaveBeenCalledTimes(2)
    })

    it('panTo → 크기 변화 → 선택 해제 → 크기 변화: 해제 뒤에는 다시 걸지 않는다', () => {
      const { ro, update, place } = setup()
      update({ places: [place], selectedPlaceId: 7 })
      resizeFrame(ro, 273)
      update({ places: [place], selectedPlaceId: null })
      resizeFrame(ro, 636)
      expect(sdk.panTo).toHaveBeenCalledTimes(2)
    })

    it('panTo → 크기 변화 → 처리기 호출(setCenter) → 크기 변화: 처리기가 panTarget을 지워 다시 걸지 않는다', () => {
      const { ro, update, place } = setup()
      update({ places: [place], selectedPlaceId: 7 })
      resizeFrame(ro, 273)
      act(() => useMapStore.getState().setCenter({ lat: 37.6, lng: 127.1 }))
      resizeFrame(ro, 636)
      expect(sdk.panTo).toHaveBeenCalledTimes(2)
    })

    it('panTo → 확대 시작 → 크기 변화: 다시 걸지 않는다', () => {
      const { ro, map, update, place } = setup()
      update({ places: [place], selectedPlaceId: 7 })
      act(() => sdk.mapProps.onZoomStart(map))
      resizeFrame(ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })

    it('다시 걸기 시간 제한 경계: 999ms 뒤 크기 변화는 다시 걸고 1000ms 뒤는 걸지 않는다', () => {
      vi.useFakeTimers()
      const first = setup()
      first.update({ places: [first.place], selectedPlaceId: 7 })
      act(() => vi.advanceTimersByTime(999))
      resizeFrame(first.ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(2)
      first.unmount()

      sdk.panTo.mockClear()
      useMapStore.setState(useMapStore.getInitialState())
      const second = setup()
      second.update({ places: [second.place], selectedPlaceId: 7 })
      act(() => vi.advanceTimersByTime(1000))
      resizeFrame(second.ro, 273)
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
    })

    it('건너뛰기 시간 경계: 크기 변화 399ms 뒤 idle은 조회를 건너뛰고 400ms 뒤 idle은 지도 변화를 반영한다', () => {
      vi.useFakeTimers()
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ viewport: { anchor: 'top', queryHeight: 780 } })
      resizeFrame(ro, 273)
      act(() => vi.advanceTimersByTime(399))
      map.dragBy(0, 100)
      const early = countViews()
      idle(map)
      early.unsubscribe()
      expect(early.views).toHaveLength(0)

      resizeFrame(ro, 636)
      act(() => vi.advanceTimersByTime(400))
      map.dragBy(0, 100)
      const late = countViews()
      idle(map)
      late.unsubscribe()
      expect(late.views).toHaveLength(1)
    })
  })

  describe('⑧ 보강(C0-2): 막 경계', () => {
    const locks = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('.map-lock'))
    const place = (el: HTMLElement) => [el.style.left, el.style.right, el.style.top, el.style.bottom, el.style.width, el.style.height]

    it('틀 크기가 바뀌어도(780→273→100→28) 막 세 장의 인라인 값은 그대로다(틀 변 기준)', () => {
      const ro = stubResizeObserver()
      statefulMap()
      const { container } = renderCanvas({ viewport: { anchor: 'top', lock: {} } })
      const before = locks(container).map(place)
      for (const h of [273, 100, 28]) {
        resizeFrame(ro, h)
        expect(locks(container).map(place)).toEqual(before)
      }
    })

    it('세 장 모두 누르면 onPointerDown이 한 번씩 불린다', () => {
      const onPointerDown = vi.fn()
      statefulMap()
      const { container } = renderCanvas({ viewport: { anchor: 'top', lock: { onPointerDown } } })
      for (const el of locks(container)) fireEvent.pointerDown(el)
      expect(onPointerDown).toHaveBeenCalledTimes(3)
    })

    it('onPointerDown 없이 잠가도 누를 때 오류가 나지 않고 장소 선택도 없다', () => {
      statefulMap()
      const { container, onSelectPlace } = renderCanvas({ places: PLACES, selectedPlaceId: 1, viewport: { anchor: 'top', lock: {} } })
      for (const el of locks(container)) {
        fireEvent.pointerDown(el)
        fireEvent.click(el)
      }
      expect(onSelectPlace).not.toHaveBeenCalled()
    })

    it('다시 렌더해 onPointerDown을 바꾸면 새 함수만 불린다', () => {
      const first = vi.fn()
      const next = vi.fn()
      statefulMap()
      const { container, update } = renderCanvas({ viewport: { anchor: 'top', lock: { onPointerDown: first } } })
      update({ viewport: { anchor: 'top', lock: { onPointerDown: next } } })
      fireEvent.pointerDown(locks(container)[1])
      expect(first).not.toHaveBeenCalled()
      expect(next).toHaveBeenCalledTimes(1)
    })

    it('잠금을 풀면 막 세 장과 잠금 클래스가 모두 사라지고, 다시 잠그면 같은 값으로 돌아온다', () => {
      statefulMap()
      const { container, update } = renderCanvas({ viewport: { anchor: 'top', lock: {} } })
      const first = locks(container).map(place)
      update({ viewport: { anchor: 'top' } })
      expect(locks(container)).toHaveLength(0)
      expect(container.querySelector('.map-frame')).not.toHaveClass('map-frame--locked')
      update({ viewport: { anchor: 'top', lock: {} } })
      expect(locks(container).map(place)).toEqual(first)
      expect(container.querySelector('.map-frame')).toHaveClass('map-frame--locked')
    })

    it('막 세 장은 모두 지도 틀(.map-frame)의 직접 자식이다', () => {
      statefulMap()
      const { container } = renderCanvas({ viewport: { anchor: 'top', lock: {} }, centerPin: { label: '핀' } })
      const frame = container.querySelector('.map-frame')!
      for (const el of locks(container)) expect(el.parentElement).toBe(frame)
    })

    it('막 세 장의 인라인 스타일에 pointer-events: none이 없다(누름을 받아야 한다)', () => {
      statefulMap()
      const { container } = renderCanvas({ viewport: { anchor: 'top', lock: {} } })
      for (const el of locks(container)) expect(el.style.pointerEvents).toBe('')
      expect(/\.map-lock\s*\{([^}]*)\}/.exec(mapCss)?.[1]).not.toMatch(/pointer-events/)
    })
  })

  // C1 예외 effect(PR-C 설계 v3 4.4 "화면 회전", 결재 D-1): queryHeight만 바뀌면 조회 키를 한 번 비교한다.
  describe('C1 queryHeight 변화 때 조회 키 비교', () => {
    const vp = (queryHeight?: number) => (queryHeight === undefined ? undefined : { anchor: 'top' as const, queryHeight, focusArea: { top: 0, bottom: frameSize.h } })

    it('queryHeight만 바뀌어 키가 달라지면 조회값을 한 번 다시 정하고, 그 뒤 idle은 키가 같아 바꾸지 않는다', () => {
      const map = statefulMap(undefined, { syncIdle: true })
      const { update } = renderCanvas({ viewport: vp(780) })
      const { views, unsubscribe } = countViews()
      update({ viewport: vp(640) })
      expect(views).toHaveLength(1)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
      expect(sdk.calls.filter((c) => c === 'panTo' || c === 'relayout')).toHaveLength(0)
    })

    it('queryHeight가 바뀌어도 키가 같으면 조회값을 바꾸지 않는다', () => {
      statefulMap(undefined, { syncIdle: true })
      const { update } = renderCanvas({ viewport: vp(780) })
      const { views, unsubscribe } = countViews()
      update({ viewport: vp(781) })
      unsubscribe()
      expect(views).toHaveLength(0)
    })

    it('이동 중이면 건너뛰고 다음 idle의 키 비교에서 한 번 정한다', () => {
      const map = statefulMap(undefined, { syncIdle: true })
      const { update } = renderCanvas({ viewport: vp(780) })
      const { views, unsubscribe } = countViews()
      act(() => sdk.mapProps.onDragStart(map))
      update({ viewport: vp(640) })
      expect(views).toHaveLength(0)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    it('숫자 → 없음(모바일 → 데스크톱)이면 조회값을 바꾸지 않는다', () => {
      statefulMap(undefined, { syncIdle: true })
      const { update } = renderCanvas({ viewport: vp(780) })
      const { views, unsubscribe } = countViews()
      update({ viewport: undefined })
      unsubscribe()
      expect(views).toHaveLength(0)
    })

    it('없음 → 숫자(데스크톱 → 모바일)는 비교해 다르면 한 번 정한다', () => {
      statefulMap(undefined, { syncIdle: true })
      const { update } = renderCanvas()
      const { views, unsubscribe } = countViews()
      update({ viewport: vp(500) })
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    // D-1a(C1-X 4): 이동 중이라 건너뛴 높이 변화는 이동이 끝난 뒤(idle 또는 코드 이동 타임아웃) 한 번 비교한다
    function startCodeMove(queryHeight = 780) {
      vi.useFakeTimers()
      const map = statefulMap()
      const view = renderCanvas({ viewport: vp(queryHeight) })
      const far = map.at(180, 700)
      const place = near(7, 'P', far.lat, far.lng)
      view.update({ viewport: vp(queryHeight), places: [place], selectedPlaceId: 7 })
      expect(sdk.panTo).toHaveBeenCalledTimes(1)
      return { map, place, ...view }
    }

    it('T1 코드 이동 중 높이가 바뀌고 idle 없이 타임아웃이 지나면, 그때 새 높이로 한 번 정한다', () => {
      const { place, update } = startCodeMove()
      const { views, unsubscribe } = countViews()
      const callsBefore = sdk.calls.length
      update({ viewport: vp(640), places: [place], selectedPlaceId: 7 })
      act(() => vi.advanceTimersByTime(999))
      expect(views).toHaveLength(0)
      act(() => vi.advanceTimersByTime(1))
      expect(views).toHaveLength(1)
      act(() => vi.advanceTimersByTime(5000))
      unsubscribe()
      expect(views).toHaveLength(1)
      // 지도는 움직이지 않는다(조회값만 읽음)
      expect(sdk.calls.slice(callsBefore).filter((c) => c === 'panTo' || c === 'relayout' || c.startsWith('setCenter:'))).toEqual([])
    })

    it('T2 코드 이동 중 높이가 바뀌고 타임아웃 전에 idle이 오면 idle에서 한 번만 정하고, 타이머가 지나도 더 바꾸지 않는다', () => {
      const { map, place, update } = startCodeMove()
      const { views, unsubscribe } = countViews()
      update({ viewport: vp(640), places: [place], selectedPlaceId: 7 })
      act(() => vi.advanceTimersByTime(300))
      idle(map)
      expect(views).toHaveLength(1)
      act(() => vi.advanceTimersByTime(5000))
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    it('T3 건너뛴 높이 변화의 키가 같으면 타임아웃 뒤에도 조회값을 바꾸지 않는다', () => {
      const { place, update } = startCodeMove()
      const { views, unsubscribe } = countViews()
      update({ viewport: vp(781), places: [place], selectedPlaceId: 7 })
      act(() => vi.advanceTimersByTime(5000))
      unsubscribe()
      expect(views).toHaveLength(0)
    })

    it('T4 건너뛴 뒤 타임아웃 전에 언마운트하면 타이머가 지나도 조회값을 바꾸지 않고 오류도 없다', () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { place, update, unmount } = startCodeMove()
      const { views, unsubscribe } = countViews()
      update({ viewport: vp(640), places: [place], selectedPlaceId: 7 })
      unmount()
      act(() => vi.advanceTimersByTime(5000))
      unsubscribe()
      expect(views).toHaveLength(0)
      expect(error).not.toHaveBeenCalled()
      error.mockRestore()
    })

    it('T5 사용자 끌기 중 높이가 바뀌면 시간이 지나도 바꾸지 않고 idle에서 반영한다', () => {
      vi.useFakeTimers()
      const map = statefulMap()
      const { update } = renderCanvas({ viewport: vp(780) })
      const { views, unsubscribe } = countViews()
      act(() => sdk.mapProps.onDragStart(map))
      update({ viewport: vp(640) })
      act(() => vi.advanceTimersByTime(5000))
      expect(views).toHaveLength(0)
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    it('viewport가 없으면(데스크톱) 다시 그려도 아무 일이 없다', () => {
      statefulMap(undefined, { syncIdle: true })
      const { update } = renderCanvas()
      const { views, unsubscribe } = countViews()
      update({})
      update({ places: [] })
      unsubscribe()
      expect(views).toHaveLength(0)
    })
  })

  // [지도 넓게 보기](D-1c 1.3절 T6·T7). 스토어 zoomOut() → useMapZoomer 처리기 → setLevel. 조회값은 기존 zoom_start → idle 경로가 정한다
  describe('지도 넓히기(zoomOut)', () => {
    const vp = { anchor: 'top' as const, queryHeight: 780 }
    // setLevel 대역이 지도 레벨을 바꾸게 한다(보이는 범위가 레벨을 따라 넓어진다)
    beforeEach(() => {
      sdk.setLevel.mockImplementation((level: number) => {
        sdk.level = level
      })
    })
    afterEach(() => sdk.setLevel.mockReset())

    it('T6: zoomOut() → zoom_start → idle이면 한 단계 넓히고 조회값이 한 번 바뀐다', () => {
      const map = statefulMap()
      renderCanvas({ viewport: vp })
      const before = useMapStore.getState().radius
      const { views, unsubscribe } = countViews()

      act(() => useMapStore.getState().zoomOut())
      expect(sdk.setLevel).toHaveBeenCalledTimes(1)
      expect(sdk.setLevel).toHaveBeenCalledWith(9, expect.objectContaining({ animate: true }))
      expect(views).toHaveLength(0)

      act(() => sdk.mapProps.onZoomStart(map))
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
      expect(useMapStore.getState().radius).toBeGreaterThan(before)
      expect(useMapStore.getState().explored).toBe(true)
    })

    it('T7: 틀 크기가 바뀐 직후(resizing 켜짐)에도 zoomOut() → zoom_start → idle이면 조회값이 바뀐다. zoom_start가 없으면 바뀌지 않는다(⑪ b 대조)', () => {
      const ro = stubResizeObserver()
      const map = statefulMap()
      renderCanvas({ viewport: vp })
      resizeFrame(ro, 273)

      // 대조: zoom_start 없이 온 idle은 resizing 건너뛰기에 걸려 조회값이 그대로다(⑪ b 장면)
      const skipped = countViews()
      act(() => useMapStore.getState().zoomOut())
      idle(map)
      skipped.unsubscribe()
      expect(skipped.views).toHaveLength(0)

      const { views, unsubscribe } = countViews()
      act(() => useMapStore.getState().zoomOut())
      act(() => sdk.mapProps.onZoomStart(map))
      idle(map)
      unsubscribe()
      expect(views).toHaveLength(1)
    })

    it('X5(F-X R-1): 많이 확대한 상태에서 zoomOut() → zoom_start → idle이어도 조회 키가 같으면 center·radius 참조는 그대로이고 focusCenter만 새 객체다', () => {
      sdk.level = 1
      const map = statefulMap()
      renderCanvas({ viewport: vp })
      idle(map)
      const before = useMapStore.getState()
      expect(before.radius).toBe(3000)
      const { views, unsubscribe } = countViews()

      act(() => useMapStore.getState().zoomOut())
      act(() => sdk.mapProps.onZoomStart(map))
      idle(map)
      unsubscribe()

      const after = useMapStore.getState()
      expect(sdk.setLevel).toHaveBeenCalledWith(2, expect.anything())
      expect(views).toHaveLength(0)
      expect(after.center).toBe(before.center)
      expect(after.radius).toBe(before.radius)
      expect(after.focusCenter).not.toBe(before.focusCenter)
    })
  })

  describe('⑨ 가운데 핀 위치', () => {
    it('focusArea가 있으면 핀 끝 y가 영역 가운데, 없으면 지금처럼 50%(인라인 값 없음)다', () => {
      statefulMap()
      const { update } = renderCanvas({ centerPin: { label: '핀' }, viewport: { anchor: 'top', focusArea: { top: 72, bottom: 273 } } })
      expect(screen.getByTestId('center-pin').style.getPropertyValue('--center-pin-y')).toBe('172.5px')
      expect(document.querySelector<HTMLElement>('.center-pin__shadow')!.style.getPropertyValue('--center-pin-y')).toBe('172.5px')
      update({ centerPin: { label: '핀' }, viewport: undefined })
      expect(screen.getByTestId('center-pin').style.getPropertyValue('--center-pin-y')).toBe('')
      expect(mapCss).toMatch(/\.center-pin\s*\{[^}]*top:\s*var\(--center-pin-y,\s*50%\)/)
    })
  })
})

describe('KakaoMap 지도 오류 문구', () => {
  it('SDK를 불러오지 못하면 "지도를 불러오지 못했어요."를 alert로 보인다(문구 PR 말투 통일, D-1d)', () => {
    sdk.error = new Error('load')
    renderMap(null)
    expect(screen.getByRole('alert')).toHaveTextContent('지도를 불러오지 못했어요.')
  })
})
