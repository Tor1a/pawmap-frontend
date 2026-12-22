import { useImperativeHandle, useRef, type ReactNode, type Ref, type RefObject } from 'react'
import { ApiError, type Place } from '../../shared/api'
import { CloseIcon } from '../../shared/ui/CloseIcon'
import { kakaoMapRouteUrl, kakaoMapViewUrl, naverMapViewUrl } from './mapLinks'
import { USER_SUBMITTED_BADGE, USER_SUBMITTED_NOTICE } from './copy'
import { categoryLabel, DEDICATED_BADGE, MFDS_BADGE, PET_TYPE_LABEL } from './labels'
import './place.css'
import { PetPolicyList } from './PetPolicyList'
import { PetPolicySummary } from './PetPolicySummary'
import { isMfdsRegistered } from './placeFacts'
import { usePlaceDetail } from './usePlaceDetail'

type Props = {
  placeId: number
  onClose: () => void
  /** 장소 정보 아래에 붙일 영역(리뷰 등). 다른 기능을 직접 import하지 않도록 App이 넣어 준다 */
  children?: ReactNode
  /** 외부 지도 링크 줄 바로 아래에 붙일 줄(장소 신고 등). 불러온 장소를 받아 그린다 */
  afterLinks?: (place: Place) => ReactNode
  /** 장소가 없을 때(404) 기본 "장소를 찾을 수 없습니다." 대신 보일 것 */
  notFound?: ReactNode
  /** 위에 놓인 띠를 닫을 때 포커스를 상세 머리로 돌려주는 데 쓴다 */
  ref?: Ref<PlaceDetailHandle>
  /**
   * 상자 밖에 있는 닫기 버튼(모바일 시트 머리 줄의 [✕], C1-0 v3 F-1). 주면 자체 [상세 닫기]를 그리지 않고,
   * 이름이 없을 때(불러오는 중·오류) 포커스를 이 버튼으로 옮긴다. 없으면(데스크톱) 지금 그대로다.
   */
  externalCloseRef?: RefObject<HTMLButtonElement | null>
}

export type PlaceDetailHandle = {
  /** 상세 이름으로 포커스를 옮긴다. 이름이 없으면(불러오는 중·오류) 상자 맨 앞의 [상세 닫기]로 옮긴다 */
  focusHead: () => void
}

export function PlaceDetail({ placeId, onClose, children, afterLinks, notFound, ref, externalCloseRef }: Props) {
  const { data: place, isPending, error } = usePlaceDetail(placeId)
  const closeRef = useRef<HTMLButtonElement>(null)
  const nameRef = useRef<HTMLHeadingElement>(null)
  // 의존 목록에 externalCloseRef를 둔다. 데스크톱에서 연 상세가 다시 마운트되지 않은 채 모바일이 되면(C1-0 v3 F-1 [v3])
  // 첫 렌더의 undefined에 묶이지 않게 한다
  useImperativeHandle(
    ref,
    () => ({ focusHead: () => (nameRef.current ?? closeRef.current ?? externalCloseRef?.current)?.focus() }),
    [externalCloseRef],
  )

  return (
    <section className="place-detail" aria-label="장소 상세">
      {!externalCloseRef && (
        <button ref={closeRef} type="button" className="place-detail__close" onClick={onClose} aria-label="상세 닫기">
          <CloseIcon />
        </button>
      )}
      {isPending ? (
        <p role="status">상세 정보를 불러오는 중…</p>
      ) : notFound !== undefined && error instanceof ApiError && error.status === 404 ? (
        notFound
      ) : error ? (
        <p role="alert">
          {error instanceof ApiError && error.status === 404
            ? '장소를 찾을 수 없습니다.'
            : '상세 정보를 불러오지 못했습니다.'}
        </p>
      ) : place ? (
        <>
          <p className="place-detail__category">
            {categoryLabel(place.category)}
            {place.userSubmitted && <span className="user-badge">{USER_SUBMITTED_BADGE}</span>}
            {place.petDedicated && <span className="dedicated-badge">{DEDICATED_BADGE}</span>}
            {isMfdsRegistered(place) && <span className="mfds-badge">{MFDS_BADGE}</span>}
          </p>
          <h2 ref={nameRef} className="place-detail__name" tabIndex={-1}>
            {place.name}
          </h2>
          {/* 동반 근거 요약을 이름 바로 아래에 둔다(상세 첫 화면). 출처별 전체 근거는 아래 PetPolicyList. */}
          {/* 장소가 바뀌면 펼침 상태를 새로 시작한다. 같은 줄의 children(리뷰)도 장소 id를 key로 쓰므로 접두어를 붙인다. */}
          <PetPolicySummary key={`summary-${place.id}`} place={place} />
          {place.address && <p className="place-detail__address">{place.address}</p>}
          {place.userSubmitted && <p className="user-notice">{USER_SUBMITTED_NOTICE}</p>}
          <p className="place-detail__links">
            <a className="place-detail__link" href={kakaoMapViewUrl(place)} target="_blank" rel="noopener noreferrer">
              카카오맵에서 보기<span className="visually-hidden"> (새 탭)</span>
            </a>
            <a className="place-detail__link" href={kakaoMapRouteUrl(place)} target="_blank" rel="noopener noreferrer">
              길찾기<span className="visually-hidden"> (새 탭)</span>
            </a>
            <a className="place-detail__link" href={naverMapViewUrl(place)} target="_blank" rel="noopener noreferrer">
              네이버 지도에서 보기<span className="visually-hidden"> (새 탭)</span>
            </a>
          </p>
          {afterLinks?.(place)}
          <dl className="place-detail__meta">
            <dt>동반 가능</dt>
            <dd>{place.allowedPets.map((pet) => PET_TYPE_LABEL[pet]).join(', ')}</dd>
          </dl>
          <PetPolicyList policies={place.petPolicies} />
          {children}
        </>
      ) : (
        <p role="alert">장소를 찾을 수 없습니다.</p>
      )}
    </section>
  )
}
