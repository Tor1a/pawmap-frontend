import type { ReactNode } from 'react'
import { ApiError } from '../../shared/api'
import { kakaoMapRouteUrl, kakaoMapViewUrl, naverMapViewUrl } from './mapLinks'
import { categoryLabel, PET_TYPE_LABEL } from './labels'
import { PetPolicyList } from './PetPolicyList'
import { usePlaceDetail } from './usePlaceDetail'

type Props = {
  placeId: number
  onClose: () => void
  /** 장소 정보 아래에 붙일 영역(리뷰 등). 다른 기능을 직접 import하지 않도록 App이 넣어 준다 */
  children?: ReactNode
}

export function PlaceDetail({ placeId, onClose, children }: Props) {
  const { data: place, isPending, error } = usePlaceDetail(placeId)

  return (
    <section className="place-detail" aria-label="장소 상세">
      <button type="button" className="place-detail__close" onClick={onClose} aria-label="상세 닫기">
        ✕
      </button>
      {isPending ? (
        <p role="status">상세 정보를 불러오는 중…</p>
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
            {place.petDedicated && <span className="dedicated-badge">반려동물 전용</span>}
          </p>
          <h2 className="place-detail__name">{place.name}</h2>
          {place.address && <p className="place-detail__address">{place.address}</p>}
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
