import { create } from 'zustand'
import type { LoginResponse } from './generated/pawmap'

// 로그인 세션. 요청마다 토큰을 동기적으로 붙이는 fetcher가 써야 하므로 shared의 Zustand에 둔다.
// 액세스 토큰은 메모리에만 둔다(새로고침하면 리프레시 쿠키로 다시 받는다). localStorage에 저장하지 않는다.
// 회원 정보(닉네임 등)는 서버 상태라 여기 두지 않고 /api/members/me 쿼리로 읽는다.

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

/** unknown: 아직 리프레시 쿠키로 복구해 보지 않음 */
export type SessionStatus = 'unknown' | 'signedIn' | 'signedOut'

interface SessionState {
  accessToken: string | null
  status: SessionStatus
  signIn: (accessToken: string) => void
  signOut: () => void
}

export const useSession = create<SessionState>((set) => ({
  accessToken: null,
  status: 'unknown',
  signIn: (accessToken) => set({ accessToken, status: 'signedIn' }),
  signOut: () => set({ accessToken: null, status: 'signedOut' }),
}))

let refreshing: Promise<boolean> | null = null

const REFRESH_LOCK = 'pawmap.auth.refresh'

/**
 * 리프레시 쿠키로 새 액세스 토큰을 받는다. 진행 중인 갱신이 있으면 그 결과를 같이 기다린다(single-flight).
 * 백엔드는 이미 쓴 리프레시 토큰이 다시 오면 그 회원의 토큰을 모두 폐기하므로, 동시에 두 번 보내면 안 된다.
 * 리프레시 쿠키는 같은 출처의 탭들이 공유하므로, 탭 사이에서도 Web Lock으로 한 번에 하나씩 보낸다
 * (먼저 갱신한 탭이 쿠키를 바꿔 두므로 다음 탭은 새 쿠키로 보낸다).
 * @returns 갱신에 성공했는지. 실패하면 로그아웃 상태가 된다.
 */
export function refreshSession(): Promise<boolean> {
  refreshing ??= withRefreshLock(requestRefresh).finally(() => {
    refreshing = null
  })
  return refreshing
}

function withRefreshLock(fn: () => Promise<boolean>): Promise<boolean> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks ? locks.request(REFRESH_LOCK, fn) : fn()
}

async function requestRefresh(): Promise<boolean> {
  try {
    const res = await fetch(`${BASE_URL}/api/auth/refresh`, { method: 'POST' })
    if (res.ok) {
      useSession.getState().signIn(((await res.json()) as LoginResponse).accessToken)
      return true
    }
  } catch {
    // 네트워크 오류: 복구하지 못한 것으로 본다
  }
  useSession.getState().signOut()
  return false
}
