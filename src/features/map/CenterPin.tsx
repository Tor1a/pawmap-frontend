import type { CSSProperties } from 'react'
import { SUBMISSION_PIN_IMAGE } from './markerImages'
import './map.css'

type Props = {
  /** 핀 위 꼬리표 글자. 문구는 부르는 쪽이 넘긴다 */
  label: string
  /** 지도를 움직이는 동안 핀을 들어 올린다 */
  lifted: boolean
  /** 핀 끝의 y(틀 위쪽 기준 px). 없으면 틀 가운데(50%) */
  tipY?: number
}

/**
 * 지도 가운데에 고정된 핀(SDK 마커가 아닌 CSS 오버레이). 핀 끝이 지도 정중앙(초점 영역이 있으면 그 가운데)에 온다.
 * 지도 위치를 고르는 동안만 쓴다. 장식이라 보조기기에는 숨기고, 안내는 사이드바 글로 한다.
 */
export function CenterPin({ label, lifted, tipY }: Props) {
  // map.css의 --center-pin-y(기본 50%)를 바꿔 핀 끝과 그림자를 함께 옮긴다.
  const style = tipY === undefined ? undefined : ({ '--center-pin-y': `${tipY}px` } as CSSProperties)
  return (
    <>
      <span className="center-pin__shadow" aria-hidden="true" style={style} />
      <span className={lifted ? 'center-pin center-pin--lifted' : 'center-pin'} aria-hidden="true" data-testid="center-pin" style={style}>
        <span className="center-pin__tag">{label}</span>
        <img className="center-pin__image" src={SUBMISSION_PIN_IMAGE.src} width={SUBMISSION_PIN_IMAGE.size.width} height={SUBMISSION_PIN_IMAGE.size.height} alt="" />
      </span>
    </>
  )
}
