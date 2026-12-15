import { SUBMISSION_PIN_IMAGE } from './markerImages'
import './map.css'

type Props = {
  /** 핀 위 꼬리표 글자. 문구는 부르는 쪽이 넘긴다 */
  label: string
  /** 지도를 움직이는 동안 핀을 들어 올린다 */
  lifted: boolean
}

/**
 * 지도 가운데에 고정된 핀(SDK 마커가 아닌 CSS 오버레이). 핀 끝이 지도 정중앙에 온다.
 * 지도 위치를 고르는 동안만 쓴다. 장식이라 보조기기에는 숨기고, 안내는 사이드바 글로 한다.
 */
export function CenterPin({ label, lifted }: Props) {
  return (
    <>
      <span className="center-pin__shadow" aria-hidden="true" />
      <span className={lifted ? 'center-pin center-pin--lifted' : 'center-pin'} aria-hidden="true" data-testid="center-pin">
        <span className="center-pin__tag">{label}</span>
        <img className="center-pin__image" src={SUBMISSION_PIN_IMAGE.src} width={SUBMISSION_PIN_IMAGE.size.width} height={SUBMISSION_PIN_IMAGE.size.height} alt="" />
      </span>
    </>
  )
}
