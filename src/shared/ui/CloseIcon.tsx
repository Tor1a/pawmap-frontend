import './ui.css'

/**
 * 닫기 그림(X). 글자 ✕(U+2715)를 페이지에서 처음 그리는 비용이 커서(T3-b) 글꼴에 기대지 않는 그림으로 그린다.
 * 값은 디자인팀장 확인(closeicon_confirm 1절): 16 단위 상자, 선 1.5, 둥근 끝, 버튼 글자색, 크기 1em.
 * 이름은 버튼의 aria-label이 맡고 그림은 읽히지 않는다.
 */
export function CloseIcon() {
  return (
    <svg
      className="close-icon"
      width="1em"
      height="1em"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 4L12 12M12 4L4 12" />
    </svg>
  )
}
