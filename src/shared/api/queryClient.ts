import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './fetcher'

const MAX_RETRIES = 3

/**
 * 4xx는 요청 자체가 잘못됐거나 대상이 없다는 뜻이라 다시 보내도 결과가 같다.
 * 재시도하면 오류 안내만 늦어지므로, 5xx와 네트워크 오류만 다시 시도한다.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
  return failureCount < MAX_RETRIES
}

/** 앱에서 쓰는 QueryClient. */
export function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } })
}
