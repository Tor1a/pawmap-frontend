import type { ReactNode, Ref } from 'react'
import { BackIcon } from './shared/ui/BackIcon'
import { CloseIcon } from './shared/ui/CloseIcon'
import type { LocationStatus } from './features/map/useCurrentLocation'
import { useMapStore } from './features/map/useMapStore'
import { AppliedFilterTail } from './features/place/AppliedFilterTail'
import { PetTypeFilter } from './features/place/PetTypeFilter'
import { PlaceFilterBar } from './features/place/PlaceFilterBar'
import type { PlaceFilters, PlaceFilterToggle } from './features/place/usePlaceFilters'
import type { PetType } from './shared/api'
import { locationHint, RADIUS_CLAMPED_HINT } from './SidebarHeader'
import type { SheetMode } from './useSheetLayout'

type Props = {
  mode: SheetMode
  locationStatus: LocationStatus
  /** [내 위치] 성공 뒤 결과 줄 {위치}를 "현재 위치 주변"으로(PR-C 설계 v3 5절) */
  located: boolean
  /** 결과 줄의 장소 수. 아직 모르면(불러오는 중·오류) 수 없이 {위치}만 */
  count: number | undefined
  filterBar: {
    filters: PlaceFilters
    activeCount: number
    onSetPetType: (next: PetType | undefined) => void
    onToggleCategory: (category: NonNullable<PlaceFilters['category']>) => void
    onToggle: (key: PlaceFilterToggle) => void
    onReset: () => void
    firstCategoryRef?: Ref<HTMLButtonElement>
  }
  /** 제보 중에는 필터를 막는다(P-C-07) */
  filterDisabled: boolean
  /** 결과 줄 아래 [내 위치] 실패 안내(S-5b). R-01 다음에 놓인다 */
  locateNotice?: ReactNode
  /** 상세 머리 줄 [← 목록으로]·[✕]. 둘 다 상세를 닫는다(명세 3.1) */
  onCloseDetail: () => void
  /** 상세 머리 줄 [✕]. 이름이 없는 상세의 포커스 대체 자리라 조립 화면이 ref를 단다(C1-0 v3 F-1) */
  detailCloseRef?: Ref<HTMLButtonElement>
  /** 결과 줄. 제보를 연 버튼이 사라졌을 때의 포커스 대체 자리다(C1b 설계 v2 2.8절) */
  resultRef?: Ref<HTMLParagraphElement>
  /**
   * 반경 상한 안내(R-01)를 role 없이 그린다(글은 그대로 보임). [지도 넓게 보기]를 기다리는 동안 안내가 나타나면 참이다.
   * 넓힌 뒤 알림(W) 하나만 읽히게 한다(디자인팀장 결정 (다)). 기본은 지금처럼 status
   */
  clampHintQuiet?: boolean
}

/**
 * 모바일 시트 머리(C1-0 v3 R-7, C1b). 화면 종류에 따라 둘 중 하나를 그리거나 비운다.
 * - 목록: 필터 2줄 + 결과 줄 + R-01 + S-5b. 브랜드·로그인은 떠 있는 줄과 메뉴 서랍, 제보 진입점은 목록 끝·빈 결과·메뉴가 맡는다(C1b)
 * - 상세: 머리 줄 [← 목록으로] … [✕ 상세 닫기]. 상세 본문(.place-detail)의 감싸개가 아니다(성능 선택자, C1-0 v3 6절)
 * - 제보 중(위치 고르기·근처 확인·양식): 비운다. 위치 고르기는 아래 막대가 머리 구실을 하고(F-2), S-04~는 단계 이름부터 시작한다(디자인팀장 D-e)
 * 데스크톱은 SidebarHeader를 쓴다.
 */
export function SheetHead({
  mode,
  locationStatus,
  located,
  count,
  filterBar,
  filterDisabled,
  locateNotice,
  onCloseDetail,
  detailCloseRef,
  resultRef,
  clampHintQuiet = false,
}: Props) {
  const searchLabel = useMapStore((s) => s.searchLabel)
  const explored = useMapStore((s) => s.explored)
  const radiusClamped = useMapStore((s) => s.radiusClamped)

  if (mode === 'detail') {
    return (
      <div className="sheet-head sheet-head--detail">
        <button type="button" className="sheet-head__back" onClick={onCloseDetail}>
          <BackIcon />
          목록으로
        </button>
        <button ref={detailCloseRef} type="button" className="sheet-head__close" aria-label="상세 닫기" onClick={onCloseDetail}>
          <CloseIcon />
        </button>
      </div>
    )
  }

  if (mode !== 'list') return null

  const hint = locationHint({ locationStatus, explored, searchLabel, located })
  // 위치를 확인하는 동안은 줄 전체가 그 안내다(명세 2.3)
  // 곳 수 갈래에서만 켠 필터 꼬리(D4)를 붙인다. 위치 확인 중·찾는 중·오류·지도 이동 중에는 꼬리가 없다
  const result =
    locationStatus === 'pending' && !located && !searchLabel ? (
      hint
    ) : count === undefined ? (
      hint
    ) : (
      <>
        <span className="sheet-head__count">{`${hint} · ${count}곳`}</span>
        <AppliedFilterTail filters={filterBar.filters} />
      </>
    )

  return (
    <div className="sheet-head">
      <PlaceFilterBar
        filters={filterBar.filters}
        activeCount={filterBar.activeCount}
        onToggleCategory={filterBar.onToggleCategory}
        onToggle={filterBar.onToggle}
        onReset={filterBar.onReset}
        firstCategoryRef={filterBar.firstCategoryRef}
        disabled={filterDisabled}
      >
        <PetTypeFilter value={filterBar.filters.petType} onChange={filterBar.onSetPetType} disabled={filterDisabled} />
      </PlaceFilterBar>
      <p ref={resultRef} className="sheet-head__result" tabIndex={-1}>
        {result}
      </p>
      {radiusClamped && (
        <p className="sheet-head__hint" role={clampHintQuiet ? undefined : 'status'}>
          {RADIUS_CLAMPED_HINT}
        </p>
      )}
      {locateNotice}
    </div>
  )
}
