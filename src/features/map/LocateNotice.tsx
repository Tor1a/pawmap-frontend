/** S-5b 문구(기획팀장 확정 12-21, 명세 7절 r4b) */
export const LOCATE_FAILED = '현재 위치를 쓸 수 없어요. 위치 권한을 확인하고 다시 시도해 주세요.'

type Props = {
  /** 실패 횟수(1부터). 바뀔 때마다 글 노드를 새로 붙여 같은 글자도 다시 읽히게 한다 */
  attempt: number
}

/**
 * [내 위치]가 거부·실패·시간 초과일 때의 안내 한 줄(S-5b, PR-C 설계 v3 5절).
 * 화면에는 한 줄만 둔다. 시간이 지나도 저절로 사라지지 않고, 지우는 때는 그리는 쪽이 정한다.
 */
export function LocateNotice({ attempt }: Props) {
  return (
    <div className="locate-notice" role="status">
      <p key={attempt}>{LOCATE_FAILED}</p>
    </div>
  )
}
