/**
 * 뒤로 그림(←). 닫기 그림(CloseIcon)과 같은 선 규칙(16 단위 상자, 선 1.5, 둥근 끝, 버튼 글자색, 크기 1em)을 따른다
 * (PR-C 설계 v3 덧붙임 부기 3, C1-0 v3 F-1b). 글자 ←에 기대지 않는다. 이름은 버튼의 보이는 글자가 맡고 그림은 읽히지 않는다.
 */
export function BackIcon() {
  return (
    <svg
      className="back-icon"
      width="1em"
      height="1em"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M13 8H3M7.5 3.5L3 8l4.5 4.5" />
    </svg>
  )
}
