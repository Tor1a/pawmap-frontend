// orval이 생성한 요청 함수(generated/pawmap.ts)가 사용하는 fetch 클라이언트.
// 생성 코드는 응답을 { data, status, headers } 형태로 기대한다.
// 2xx가 아니면 ApiError를 던져 TanStack Query의 error 상태로 처리한다.
//
// 로그인 상태면 Authorization: Bearer 를 붙인다. 401이면 리프레시 쿠키로 토큰을 한 번 갱신하고 다시 보낸다
// (인증 API(/api/auth/*) 자체는 제외). 그래도 401이면 로그아웃 상태로 만든다.
//
// 실제 백엔드 주소는 VITE_API_BASE_URL로 지정한다.
// 비워 두면 같은 origin으로 요청한다 (MSW 목업 또는 Vite dev proxy).
import { refreshSession, useSession } from './session'

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

const AUTH_PATH = '/api/auth/'

export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

function withToken(options: RequestInit | undefined, token: string | null): RequestInit | undefined {
  if (!token) return options
  const headers = new Headers(options?.headers)
  if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`)
  return { ...options, headers }
}

export async function customFetch<T>(url: string, options?: RequestInit): Promise<T> {
  let res = await fetch(`${BASE_URL}${url}`, withToken(options, useSession.getState().accessToken))
  if (res.status === 401 && !url.startsWith(AUTH_PATH) && (await refreshSession())) {
    const token = useSession.getState().accessToken
    res = await fetch(`${BASE_URL}${url}`, withToken(options, token))
    // 그사이 다른 요청이 세션을 바꿨다면(재로그인 등) 그 세션은 건드리지 않는다.
    if (res.status === 401 && useSession.getState().accessToken === token) useSession.getState().signOut()
  }
  if (!res.ok) {
    throw new ApiError(res.status, `${options?.method ?? 'GET'} ${url} 실패 (${res.status})`)
  }
  // 204나 본문 없는 201(신고 등)은 JSON이 없다.
  const text = res.status === 204 ? '' : await res.text()
  const body = text === '' ? undefined : JSON.parse(text)
  return { data: body, status: res.status, headers: res.headers } as T
}
