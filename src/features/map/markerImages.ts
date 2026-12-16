// 산책 지도 톤에 맞춘 발자국 핀. 외부 이미지 대신 SVG data URI를 써서 디자인 토큰과 색을 맞춘다.
// 색은 src/index.css의 --forest, --ochre와 같다.

function pawPin(fill: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36">
<path d="M14 34.5S2.5 22.4 2.5 13.6a11.5 11.5 0 0 1 23 0C25.5 22.4 14 34.5 14 34.5z" fill="${fill}" stroke="#fff" stroke-width="2"/>
<g fill="#fff"><ellipse cx="14" cy="16.6" rx="4.2" ry="3.4"/><circle cx="9.3" cy="12.2" r="1.8"/><circle cx="12.3" cy="9.6" r="1.8"/><circle cx="15.7" cy="9.6" r="1.8"/><circle cx="18.7" cy="12.2" r="1.8"/></g>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

export const DEFAULT_MARKER_IMAGE = {
  src: pawPin('#2e6a4c'),
  size: { width: 28, height: 36 },
  options: { offset: { x: 14, y: 35 } },
}

// 선택한 장소는 더 크고 눈에 띄는 황토색 핀으로 보여준다.
export const SELECTED_MARKER_IMAGE = {
  src: pawPin('#b7791f'),
  size: { width: 38, height: 49 },
  options: { offset: { x: 19, y: 48 } },
}

// 제보 위치 핀. 선택 핀과 같은 모양·색이다(제보 중에는 선택 장소가 없어 함께 보이지 않는다).
// 색 외 구분 수단으로 "제보 위치" 꼬리표를 함께 그린다(map.css).
export const SUBMISSION_PIN_IMAGE = {
  src: pawPin('#b7791f'),
  size: { width: 38, height: 49 },
  options: { offset: { x: 19, y: 48 } },
}
