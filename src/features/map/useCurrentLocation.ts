import { useEffect, useState } from 'react'
import { useMapStore } from './useMapStore'

export type LocationStatus = 'pending' | 'granted' | 'fallback'

/**
 * 첫 렌더 시 브라우저 현재 위치로 지도 중심을 옮긴다.
 * 위치를 쓸 수 없으면(미지원·거부·시간 초과) 기본 좌표(서울시청)를 유지한다.
 */
export function useCurrentLocation(): LocationStatus {
  const setCenter = useMapStore((s) => s.setCenter)
  const [status, setStatus] = useState<LocationStatus>(() =>
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'pending' : 'fallback',
  )

  useEffect(() => {
    if (status !== 'pending') return
    let cancelled = false
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (cancelled) return
        setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setStatus('granted')
      },
      () => {
        if (!cancelled) setStatus('fallback')
      },
      { timeout: 8000, maximumAge: 60_000 },
    )
    return () => {
      cancelled = true
    }
    // 마운트 시 한 번만 요청한다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return status
}
