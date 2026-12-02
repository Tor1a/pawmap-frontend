/** 응답 시점을 테스트에서 정할 수 있는 navigator.geolocation 대역. */
export function stubGeolocation() {
  const original = Object.getOwnPropertyDescriptor(navigator, 'geolocation')
  let onSuccess: PositionCallback | undefined
  let onError: PositionErrorCallback | null | undefined

  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (success: PositionCallback, error?: PositionErrorCallback | null) => {
        onSuccess = success
        onError = error
      },
    },
  })

  return {
    succeed: (latitude: number, longitude: number) =>
      onSuccess?.({ coords: { latitude, longitude } } as GeolocationPosition),
    fail: () => onError?.({ code: 1, message: 'denied' } as GeolocationPositionError),
    restore: () => {
      if (original) Object.defineProperty(navigator, 'geolocation', original)
      else Reflect.deleteProperty(navigator, 'geolocation')
    },
  }
}
