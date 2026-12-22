import { useCallback, useEffect, useRef, useState } from 'react'
import { useMapStore } from './useMapStore'

const POSITION_OPTIONS: PositionOptions = { timeout: 8000, maximumAge: 60_000 }
/** [내 위치]는 사용자가 "지금 위치"를 바라고 누르므로 캐시를 쓰지 않는다(fe-part-lead 결정 12-22). 시간 제한은 첫 진입과 같다 */
export const RELOCATE_OPTIONS: PositionOptions = { timeout: 8000, maximumAge: 0 }

const geolocationSupported = () => typeof navigator !== 'undefined' && 'geolocation' in navigator

/** skipped: 응답이 오기 전에 사용자가 지도를 탐색해서 현재 위치를 적용하지 않음 */
export type LocationStatus = 'pending' | 'granted' | 'fallback' | 'skipped'

/**
 * [내 위치](useRelocate)로 지도를 옮긴 횟수. 첫 진입 요청은 시작할 때 값을 기억했다가, 응답이 왔을 때 값이 바뀌었으면
 * (그 사이 사용자가 내 위치로 옮겼으면) 지도를 옮기지 않는다. 늦게 온 첫 응답이 캐시된 옛 좌표로 되돌리지 않게 한다(C1-X 5).
 */
let relocatedCount = 0

/**
 * 첫 렌더 시 브라우저 현재 위치로 지도 중심을 옮긴다.
 * 위치를 쓸 수 없으면(미지원·거부·시간 초과) 기본 좌표(서울시청)를 유지한다.
 * 응답을 기다리는 동안 사용자가 지도를 탐색했으면 보고 있던 위치를 유지한다.
 */
export function useCurrentLocation(): LocationStatus {
  const setCenter = useMapStore((s) => s.setCenter)
  const [status, setStatus] = useState<LocationStatus>(() => (geolocationSupported() ? 'pending' : 'fallback'))

  useEffect(() => {
    if (status !== 'pending') return
    let cancelled = false
    const relocatedAtStart = relocatedCount
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return
        // 위치 권한은 쓸 수 있다. 다만 더 최근의 [내 위치] 이동을 덮지 않는다
        if (relocatedCount !== relocatedAtStart) {
          setStatus('granted')
          return
        }
        if (useMapStore.getState().explored) {
          setStatus('skipped')
          return
        }
        setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setStatus('granted')
      },
      () => {
        if (!cancelled) setStatus(useMapStore.getState().explored ? 'skipped' : 'fallback')
      },
      POSITION_OPTIONS,
    )
    return () => {
      cancelled = true
    }
    // 마운트 시 한 번만 요청한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return status
}

/**
 * [내 위치] 버튼의 다시 요청(PR-C 설계 v3 3.2·5절). 성공하면 지도를 내 위치로 옮기고(처리기 이동, 명세 6절 대상 2) true.
 * - 실패(거부·시간 초과 등)해도 지도를 서울시청으로 옮기지 않고 false만 돌려준다(첫 진입과 다름).
 * - 첫 진입 상태(useCurrentLocation의 LocationStatus)는 성공·실패 모두 바꾸지 않는다.
 * - 찾는 중에 다시 부르면 새 요청을 만들지 않고 진행 중인 결과를 함께 받는다.
 * - onFound: 위치를 받아 지도를 옮기기 바로 앞에 부른다(조립 쪽이 이동 전에 표시를 맞춘다, C1-0 v3 9.1 (1)).
 *   진행 중인 요청에 합쳐진 호출의 onFound는 부르지 않는다.
 * - supported: 브라우저가 위치 기능을 지원하지 않으면 false(버튼을 그리지 않는다).
 */
export function useRelocate() {
  const setCenter = useMapStore((s) => s.setCenter)
  const [busy, setBusy] = useState(false)
  const pending = useRef<Promise<boolean> | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const relocate = useCallback(
    (onFound?: () => void): Promise<boolean> => {
      if (pending.current) return pending.current
      if (!geolocationSupported()) return Promise.resolve(false)
      setBusy(true)
      const request = new Promise<boolean>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            relocatedCount += 1
            if (mounted.current) {
              onFound?.()
              setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude })
            }
            resolve(true)
          },
          () => resolve(false),
          RELOCATE_OPTIONS,
        )
      }).finally(() => {
        pending.current = null
        if (mounted.current) setBusy(false)
      })
      pending.current = request
      return request
    },
    [setCenter],
  )

  return { supported: geolocationSupported(), busy, relocate }
}
