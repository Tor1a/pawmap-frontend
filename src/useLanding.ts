import { useState } from 'react'
import { usePlaceDetail } from './features/place/usePlaceDetail'
import { useMyReview } from './features/review/useReviews'
import type { ReviewFormValues } from './features/review/reviewValues'
import { LANDING } from './features/submission/copy'
import type { NoticeTone } from './shared/ui/NoticeBand'

/**
 * 제보 결과 착지(설계 v1 2.4절, v2 2.4절·4절).
 * new = 새 장소 등록(S-11), linked = 기존 장소에 연결(S-13), picked = 근처 장소를 고름(S-12).
 * editing은 "입력한 내용으로 내 리뷰 고치기"를 누른 뒤다(띠는 닫히고 수정 폼이 열린다).
 */
export type Landing = null | {
  placeId: number
  kind: 'new' | 'linked' | 'picked'
  draft?: ReviewFormValues
  editing?: boolean
}

/** 착지 상태. AppLayout이 들고, 다음 행동(다른 장소 선택·상세 닫기·검색·필터·진입점)에서 clear를 부른다. */
export function useLanding() {
  const [landing, setLanding] = useState<Landing>(null)
  return {
    landing,
    land: (next: NonNullable<Landing>) => setLanding(next),
    clear: () => setLanding(null),
    /** 고치기 버튼: 띠를 닫고 입력값으로 채운 수정 폼을 연다 */
    edit: () => setLanding((l) => (l ? { ...l, editing: true } : l)),
  }
}

export type LandingBand = {
  tone: NoticeTone
  lines: string[]
  /** 띠 안 [입력한 내용으로 내 리뷰 고치기]를 보일지 */
  fixButton: boolean
}

/**
 * 이 장소 상세 위에 어떤 띠를 보일지, ReviewSection에 무엇을 넘길지 고른다.
 * 내 리뷰는 ReviewSection과 같은 쿼리(useMyReview)로 읽어 요청이 늘지 않는다.
 * - 내 리뷰가 있는지는 확인된 뒤(data가 null 또는 Review)에만 판단한다. 숨김(hidden) 리뷰도 "있음"이다(v2 4절).
 * - 상세를 불러오지 못하면 기존 오류를 쓰고 띠는 그대로 두되 고치기 버튼은 뺀다(P-S-23). 불러오는 중에도 뺀다(디자인 ⑨).
 */
export function useLandingView(landing: Landing, placeId: number) {
  const here = landing !== null && landing.placeId === placeId ? landing : null
  const myReview = useMyReview(placeId).data
  // 고치기 버튼은 상세를 불러온 뒤에만 보인다(디자인 ⑨). 불러오는 중에 누르면 띠가 사라진 채 수정 폼이 늦게 열리고,
  // 그 뒤 상세가 실패하면 띠까지 잃는다.
  const detailLoaded = usePlaceDetail(placeId).isSuccess

  let band: LandingBand | null = null
  if (here && !here.editing) {
    if (here.kind === 'new') {
      band = { tone: 'success', lines: [LANDING.created], fixButton: false }
    } else if (here.kind === 'linked') {
      // A안: 둘째 줄은 내 리뷰가 없다고 확인되면 뺀다. 버튼은 내 리뷰가 있다고 확인된 뒤에만.
      band = {
        tone: 'success',
        lines: myReview === null ? [LANDING.linked] : [LANDING.linked, LANDING.linkedKept],
        fixButton: Boolean(myReview) && here.draft !== undefined && detailLoaded,
      }
    } else if (myReview) {
      band = { tone: 'info', lines: [LANDING.pickedHasReview], fixButton: false }
    }
  }

  return {
    band,
    /** 내 리뷰가 없다고 확인되면 쓰기 폼을 바로 연다(P-S-29, S-12, S-13 빈 데이터) */
    autoOpenWrite: here !== null,
    editDraft: here?.editing && here.draft ? { values: here.draft, notice: LANDING.draftNotice } : undefined,
  }
}
