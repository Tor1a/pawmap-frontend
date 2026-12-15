import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, useSession } from '../../shared/api'
import type { LatLng } from '../../shared/lib/geo'
import {
  IDLE,
  nearbyView,
  snapshotOf,
  transition,
  type Draft,
  type Exit,
  type Flow,
  type FlowAction,
  type NearbyView,
  type SubmissionSnapshot,
} from './submissionFlow'
import { nearbyQueryKey, useNearbyPlaces } from './useNearbyPlaces'
import { useSubmitPlace } from './useSubmitPlace'

/** 전송 실패를 화면 종류로 나눈다. 401은 fetcher가 갱신·재시도까지 한 결과다. */
function submitFailure(error: unknown): 'bad' | 'network' | 'lost' {
  if (error instanceof ApiError && error.status === 400) return 'bad'
  if (error instanceof ApiError && error.status === 401) return 'lost'
  return 'network'
}

type Options = {
  /** "이 위치로 정하기" 순간의 지도 중심 */
  readCenter: () => LatLng
  /** 흐름이 시작될 때(P-C-09: 선택 장소 해제) */
  onStart: () => void
  /** 흐름이 끝나고 갈 곳으로 갈 때(목록 또는 장소 상세) */
  onExit: (exit: Exit) => void
  /** "위치 바꾸기"·"지도에서 보기": 마지막으로 근처 확인을 거친 위치로 지도를 되돌린다 */
  onRecenter: (point: LatLng) => void
}

/**
 * 장소 제보 흐름 상태(submissionFlow.ts의 전이)와 근처 조회를 묶는다.
 * 세션은 누르는 순간의 값을 읽어 전이에 넘기고, 응답 대기 중 로그아웃은 세션 구독으로 알린다.
 */
export function useSubmissionFlow({ readCenter, onStart, onExit, onRecenter }: Options) {
  const queryClient = useQueryClient()
  const session = useSession((s) => s.status)
  const [flow, setFlow] = useState<Flow>(IDLE)
  // 같은 이벤트 안에서 이어 부른 전이도 최신 상태에서 계산하도록 렌더와 별도로 들고 있는다.
  const flowRef = useRef<Flow>(IDLE)

  const send = useCallback((action: FlowAction) => {
    const next = transition(flowRef.current, action)
    flowRef.current = next.flow
    setFlow(next.flow)
    return next
  }, [])

  const point = flow.step === 'nearby' ? flow.point : null
  const attempt = flow.step === 'idle' ? 0 : flow.attempt
  const nearby = useNearbyPlaces(point, attempt, session === 'signedIn')
  const view: NearbyView | null = flow.step === 'nearby' ? nearbyView(flow.discarded, nearby, session) : null

  const submitPlace = useSubmitPlace()
  // 같은 틱의 연속 클릭도 한 건만 보내도록 렌더와 별도로 전송 중인지 들고 있다.
  const submittingRef = useRef(false)
  const submitting = submitPlace.isPending

  // 근처 확인 응답을 기다리는 중에 로그아웃되면 그 결과를 버린다(v2 2.2). 401이면 fetcher가 먼저 로그아웃시키지만 401 화면이 이긴다.
  useEffect(
    () =>
      useSession.subscribe((state, prev) => {
        // 결과를 버린 뒤 같은 탭에서 다시 로그인되면 같은 좌표로 다시 확인한다(dev-lead 결재 9.1).
        if (state.status === 'signedIn' && prev.status !== 'signedIn') {
          send({ type: 'sessionRegained' })
          return
        }
        if (prev.status !== 'signedIn' || state.status !== 'signedOut') return
        const current = flowRef.current
        const nearbyPending =
          current.step === 'nearby' &&
          queryClient.getQueryState(nearbyQueryKey(current.point, current.attempt))?.status === 'pending'
        send({ type: 'sessionLost', nearbyPending })
      }),
    [queryClient, send],
  )

  const readSession = () => useSession.getState().status

  const run = (action: FlowAction) => {
    const next = send(action)
    if (next.exit) onExit(next.exit)
  }

  return {
    flow,
    session,
    nearbyView: view,
    nearbyPlaces: nearby.data ?? [],
    /** 진입점. 로그인 상태면 위치 고르기를 열고, 비로그인이면 S-02 띠를 보인다 */
    start: () => {
      const next = send({ type: 'start', session: readSession() })
      if (next.flow.step === 'pick') onStart()
    },
    clearSignInNotice: () => send({ type: 'clearSignInNotice' }),
    /**
     * 로그인 왕복 뒤 판단을 통과한 초안으로 흐름을 되살린다(S-16). 흐름이 idle일 때만 받는다.
     * 시작과 같이 선택 장소를 해제한다(P-C-09). 지도 중심은 조립 쪽이 옮긴다.
     */
    restore: (snapshot: SubmissionSnapshot) => {
      if (flowRef.current.step !== 'idle') return
      send({ type: 'restore', ...snapshot })
      onStart()
    },
    /** 로그인하러 떠날 때 저장할 스냅숏. 제보 중이 아니면 null(설계안 1.4절) */
    snapshot: () => snapshotOf(flowRef.current, readCenter()),
    /** 복원 띠(W-33) ✕ */
    closeRestoredBand: () => send({ type: 'closeRestoredBand' }),
    confirmPoint: () => send({ type: 'confirmPoint', center: readCenter(), session: readSession() }),
    retry: () => send({ type: 'retry' }),
    enterForm: () => {
      if (view) send({ type: 'enterForm', session: readSession(), view })
    },
    pickNearby: (placeId: number) => run({ type: 'pickNearby', placeId }),
    // 전송 중에는 위치 바꾸기·지도에서 보기·그만두기·마커를 받지 않는다(서버가 이미 처리했을 수 있음, S-10).
    changePoint: () => {
      if (submittingRef.current) return
      const before = flowRef.current
      const next = send({ type: 'changePoint' })
      if (next.flow.step === 'pick' && (before.step === 'nearby' || before.step === 'form')) onRecenter(before.point)
    },
    /** 입력 단계의 "지도에서 보기": 지도를 확인 위치로 옮긴다 */
    showOnMap: () => {
      if (submittingRef.current) return
      const current = flowRef.current
      if (current.step === 'form') onRecenter(current.point)
    },
    requestExit: (exit: Exit) => {
      if (!submittingRef.current) run({ type: 'requestExit', exit })
    },
    edit: (patch: Partial<Draft>) => send({ type: 'edit', patch }),
    submitting,
    /** [제보 등록]: 검사 → (비로그인이면 띠) → 전송. 연속 클릭은 첫 요청만 보낸다 */
    submit: () => {
      if (submittingRef.current) return
      const next = send({ type: 'submit', session: readSession() })
      if (!next.request) return
      submittingRef.current = true
      submitPlace.mutate(next.request, {
        onSuccess: (result) => run({ type: 'submitSucceeded', result }),
        onError: (error) => send({ type: 'submitFailed', failure: submitFailure(error) }),
        onSettled: () => {
          submittingRef.current = false
        },
      })
    },
    closeSubmitBand: () => send({ type: 'closeSubmitBand' }),
    discard: () => run({ type: 'discard' }),
    keep: () => send({ type: 'keep' }),
  }
}

export type SubmissionFlowApi = ReturnType<typeof useSubmissionFlow>
