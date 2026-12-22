type Props = {
  /** 찾는 중. 다시 눌러도 요청을 겹치지 않는다(부르는 쪽이 막음) */
  busy: boolean
  onLocate: () => void
  /** 올림 단계에서는 시트가 가리므로 숨긴다(명세 1.2) */
  hidden: boolean
}

/**
 * [내 위치] 버튼(PR-C 설계 v3 3.2·5절, 모바일 전용). 오른쪽, 시트 윗선에서 --fab-gap 위에 붙어 시트와 함께 움직인다.
 * 위치는 App.css가 .layout의 --sheet-top(목표 단계 윗선)·--sheet-live-top(끄는 중)으로 정한다.
 * 위치 기능을 지원하지 않는 브라우저에서는 부르는 쪽이 그리지 않는다.
 */
export function LocateButton({ busy, onLocate, hidden }: Props) {
  return (
    <button type="button" className="locate-button" aria-label="내 위치" aria-busy={busy} hidden={hidden} onClick={onLocate}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="7" />
        <circle cx="12" cy="12" r="2.2" />
        <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
      </svg>
    </button>
  )
}
