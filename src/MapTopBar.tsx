import type { Ref } from 'react'
import { LocationSearch } from './features/location-search/LocationSearch'
import type { LocationCandidate } from './shared/api'

type Props = {
  onSelectLocation: (candidate: LocationCandidate) => void
  /** 제보 근처 확인·양식 동안 검색을 막는다(P-C-07) */
  searchDisabled: boolean
  disabledPlaceholder?: string
  /**
   * 줄 전체 상자. 위·아래 여백까지 포함한 이 상자의 아래끝이 지도의 가린 위쪽 띠(coverTop)다
   * (명세 6절: 안전 영역 + 여백×2 + 검색 줄 높이). useSheetLayout이 잰다.
   */
  ref?: Ref<HTMLDivElement>
  /** 메뉴 서랍이 열려 있는지(C1b 설계 v2 2.5절 "연 버튼") */
  menuOpen: boolean
  /** 서랍 대화상자 id. 열렸을 때만 aria-controls로 단다 */
  menuId: string
  onOpenMenu: () => void
  /** 서랍을 닫은 뒤 포커스를 돌려받는 메뉴 버튼 */
  menuButtonRef?: Ref<HTMLButtonElement>
}

/**
 * 모바일 지도 위에 떠 있는 줄: [로고 마크 + 지명 검색][메뉴](명세 8.1, PR-C 설계 v3 3.2, C1b).
 * 메뉴 버튼은 제보 중에도 보인다(B-9). 데스크톱은 쓰지 않는다(검색은 목록 칸 머리에 있다).
 */
export function MapTopBar({ onSelectLocation, searchDisabled, disabledPlaceholder, ref, menuOpen, menuId, onOpenMenu, menuButtonRef }: Props) {
  return (
    <div ref={ref} className="map-top-bar">
      {/* 모바일 문서 제목. 시트 머리 임시 줄이 없어져 여기로 옮겼다(C1b 설계 v2 2.2절) */}
      <h1 className="visually-hidden">멍냥지도</h1>
      <div className="map-top-bar__search" role="search">
        <svg className="map-top-bar__mark" viewBox="0 0 24 24" aria-hidden="true">
          <ellipse cx="12" cy="15.5" rx="5" ry="4.2" />
          <circle cx="6.4" cy="10.2" r="2.1" />
          <circle cx="10" cy="7" r="2.1" />
          <circle cx="14" cy="7" r="2.1" />
          <circle cx="17.6" cy="10.2" r="2.1" />
        </svg>
        <LocationSearch onSelect={onSelectLocation} disabled={searchDisabled} disabledPlaceholder={disabledPlaceholder} />
      </div>
      <button
        ref={menuButtonRef}
        type="button"
        className="map-top-bar__menu"
        aria-label="메뉴"
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        onClick={onOpenMenu}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>
    </div>
  )
}
