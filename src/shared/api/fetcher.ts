// orval이 생성한 요청 함수(generated/pawmap.ts)가 사용하는 fetch 클라이언트.
// 생성 코드는 응답을 { data, status, headers } 형태로 기대한다.
// 2xx가 아니면 ApiError를 던져 TanStack Query의 error 상태로 처리한다.
//
// 실제 백엔드 주소는 VITE_API_BASE_URL로 지정한다.
// 비워 두면 같은 origin으로 요청한다 (MSW 목업 또는 Vite dev proxy).
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function customFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${url}`, options)
  if (!res.ok) {
    throw new ApiError(res.status, `${options?.method ?? 'GET'} ${url} 실패 (${res.status})`)
  }
  const body = res.status === 204 ? undefined : await res.json()
  return { data: body, status: res.status, headers: res.headers } as T
}
