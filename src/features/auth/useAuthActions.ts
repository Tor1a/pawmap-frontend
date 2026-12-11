import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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

/** 로그인한 회원 정보. 로그인 상태일 때만 /api/members/me 로 읽는다. */
export function useCurrentMember(): MemberSummary | undefined {
  const signedIn = useSession((s) => s.status === 'signedIn')
  const me = useGetApiMembersMe({
    query: { enabled: signedIn, staleTime: Infinity, retry: false, select: (res) => (res.status === 200 ? res.data : undefined) },
  })
  return signedIn ? me.data : undefined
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
