import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import {
  getGetApiMembersMeQueryKey,
  postApiAuthLogout,
  refreshSession,
  useGetApiMembersMe,
  useSession,
  type MemberSummary,
} from '../../shared/api'

/**
 * 앱을 열 때 리프레시 쿠키로 로그인 상태를 복구한다. 쿼리 하나로 묶여 StrictMode에서 두 번 렌더링돼도 요청은 한 번이다.
 */
export function useRestoreSession(enabled = true) {
  const status = useSession((s) => s.status)
  useQuery({
    queryKey: ['auth', 'restore'],
    queryFn: refreshSession,
    enabled: enabled && status === 'unknown',
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
  })
}

/**
 * /api/members/me 쿼리 옵션. useCurrentMember와 useCurrentMemberCheck가 같은 값을 써야 한 쿼리로 묶여 요청이 늘지 않는다.
 * 한쪽만 바꾸지 않도록 한 곳에 둔다(#1R 지적 5).
 */
const ME_QUERY_OPTIONS = { staleTime: Infinity, retry: false } as const

/** 로그인한 회원 정보. 로그인 상태일 때만 /api/members/me 로 읽는다. */
export function useCurrentMember(): MemberSummary | undefined {
  const signedIn = useSession((s) => s.status === 'signedIn')
  const me = useGetApiMembersMe({
    query: { enabled: signedIn, ...ME_QUERY_OPTIONS, select: (res) => (res.status === 200 ? res.data : undefined) },
  })
  return signedIn ? me.data : undefined
}

/** 로그인 왕복 초안을 판단할 때의 현재 회원(설계안 1.5절 ③). */
export type MemberCheck = { status: 'waiting' } | { status: 'failed' } | { status: 'ready'; memberId: number }

/**
 * 로그인 왕복 초안 판단용 현재 회원. useCurrentMember와 같은 쿼리(같은 키·같은 옵션)를 보므로 요청이 늘지 않는다.
 * - 로그인 상태가 아니거나 응답을 기다리는 중이면 waiting이다.
 * - 다시 받기로 표시된 동안(R7 무효화 직후)도 waiting이다. 낡은 회원으로 판단하지 않는다(결재 C1-3과 같은 기준).
 * - 조회가 실패하면 failed다. 부르는 쪽은 판단을 보류하고 저장본을 둔다(설계 Q5).
 */
export function useCurrentMemberCheck(): MemberCheck {
  const signedIn = useSession((s) => s.status === 'signedIn')
  const me = useGetApiMembersMe({ query: { enabled: signedIn, ...ME_QUERY_OPTIONS } })
  if (!signedIn) return { status: 'waiting' }
  if (me.isError) return { status: 'failed' }
  if (me.data === undefined || me.isStale) return { status: 'waiting' }
  return me.data.status === 200 ? { status: 'ready', memberId: me.data.data.id } : { status: 'failed' }
}

/**
 * 회원 정보 캐시에 있는 회원 id. 로그인 왕복 초안의 작성 회원으로 쓴다(설계안 0·1.3절).
 * 401 자동 로그아웃은 세션만 바꾸므로 그 뒤에도 읽힌다. 직접 로그아웃하면 캐시를 지우므로 null이다(작성 회원 모름).
 * 다시 받기로 표시된 동안(페이지 안 재로그인 직후, 또는 다시 받기 실패)에는 낡은 회원일 수 있으므로 null이다(결재 C1-3).
 */
export function readCachedMemberId(queryClient: QueryClient): number | null {
  const state = queryClient.getQueryState(getGetApiMembersMeQueryKey())
  if (!state || state.isInvalidated) return null
  const res = state.data as { status: number; data?: MemberSummary } | undefined
  return res?.status === 200 && res.data ? res.data.id : null
}

/**
 * 페이지 안에서 세션이 다시 signedIn이 되면(이전이 signedIn이 아닐 때) 회원 정보를 다시 받게 한다(설계 R7, 결재 C1).
 * 다른 탭에서 다른 회원이 로그인한 뒤 이 탭이 다시 로그인되면 캐시가 이전 회원으로 남기 때문이다.
 * - 캐시가 있을 때만 건다. 첫 로그인·리프레시 복구에서는 캐시가 없어 요청이 늘지 않는다(C1-2).
 * - 무효화만 하고 요청은 관찰자(useCurrentMember)가 켜질 때 한 번 나간다. 그동안 readCachedMemberId는 null이다.
 * - 첫 요청이 아직 진행 중이면(캐시가 비어 있음) 그 요청을 취소하고 다시 받는다. 이전 세션의 늦은 응답으로
 *   대조하지 않기 위해서다(Codex 3 #1). 취소하면 결과가 비어 있는 상태로 돌아가므로 그동안 대조는 waiting이다.
 * - signedIn → signedIn(토큰만 갱신)은 잡지 않는다(C1-4, 기존부터 있던 한계).
 * 앱에 한 번만 마운트되는 곳에서 부른다. useCurrentMember 안에 두지 않는다(부르는 곳이 여럿이다).
 */
export function useRefreshMemberOnSignIn() {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      useSession.subscribe((state, prev) => {
        if (state.status !== 'signedIn' || prev.status === 'signedIn') return
        const queryKey = getGetApiMembersMeQueryKey()
        if (queryClient.getQueryState(queryKey)?.fetchStatus === 'fetching') {
          void queryClient
            .cancelQueries({ queryKey, exact: true })
            .then(() => queryClient.invalidateQueries({ queryKey, exact: true }))
          return
        }
        if (queryClient.getQueryData(queryKey) === undefined) return
        void queryClient.invalidateQueries({ queryKey, exact: true })
      }),
    [queryClient],
  )
}

/** 로그아웃. 서버 요청이 실패해도 이 기기에서는 로그아웃 상태로 만들고 회원 정보 캐시를 지운다. */
export function useLogout() {
  const signOut = useSession((s) => s.signOut)
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => postApiAuthLogout(),
    onSettled: () => {
      signOut()
      queryClient.removeQueries({ queryKey: getGetApiMembersMeQueryKey() })
    },
  })
}
