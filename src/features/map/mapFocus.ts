// 지도 틀 안의 화면 px 계산(PR-C0 설계 v3 2.3절). SDK와 DOM을 쓰지 않는 순수 함수만 둔다.
// 좌표계는 SDK 컨테이너 좌표와 같다: 틀 왼쪽 위가 (0, 0), 오른쪽·아래로 커진다.

export type ScreenPoint = { x: number; y: number }

/** 초점 영역(틀 위쪽 기준 px). 틀 밖(아래)까지 갈 수 있다. 폭은 늘 틀 전체다 */
export type FocusArea = { top: number; bottom: number }

/** 틀 왼쪽 아래 기준 상자. left·right는 틀 왼쪽에서, bottom·top은 틀 아래끝에서 잰 px다 */
export type BottomLeftBox = { left: number; right: number; bottom: number; top: number }

/** 잠금 막 한 장의 위치. 틀 네 변에서 잰 px(CSS absolute의 left·right·top·bottom·width·height와 같다) */
export type LockRect = { left: number; top?: number; right?: number; bottom: number; width?: number; height?: number }

/** 선택 핀 머리 높이(--pin-size-on 52px). 핀 끝이 영역 안이어도 머리가 위로 넘치면 밖으로 본다 */
export const SELECTED_PIN_HEAD_PX = 52

/**
 * 카카오 로고 링크 상자. F1b 실측(로고 링크 x 108~140, 틀 아래끝에서 9~19px)에 좌우 12px·위아래 5px 여유를 둔 값.
 * 잠금 막은 이 상자만 비워 로고 링크가 눌리게 한다(명세 5절). 지금은 로고를 잰 값(logoBoxFromRect)을 쓰고, 재지 못하면 이 값을 쓴다.
 * bottom(4)은 lockRects가 쓰지 않는다: 막 세 장 구조라 상자 아래 틈(아래끝 0~4px)도 함께 비기 때문이다.
 * 실측 상자의 기록이자 막을 네 장으로 늘릴 때 쓸 값으로 남긴다.
 */
export const MAP_LOGO_LINK_BOX: BottomLeftBox = { left: 96, right: 152, bottom: 4, top: 24 }

/** 화면 사각형(getBoundingClientRect의 네 변) */
export type ScreenRect = { left: number; right: number; top: number; bottom: number }
/** 로고 링크 상자 여유(좌우·위아래)와 믿을 수 있는 상자의 한계(D-1b ⑤) */
const LOGO_PAD_X = 12
const LOGO_PAD_Y = 5
const LOGO_BOX_MAX_W = 100
const LOGO_BOX_MAX_TOP = 28

/**
 * 로고 링크의 화면 사각형과 틀 사각형으로 막이 비울 상자를 만든다(QA BUG-1: SDK가 폭 330 미만에서 로고를 왼쪽 끝으로 옮김).
 * left·bottom은 0 아래로 자른다. 크기 0, 틀 좌우 밖, 폭 100 초과, top 28 초과면 null(부르는 쪽이 MAP_LOGO_LINK_BOX를 쓴다)
 */
export function logoBoxFromRect(logo: ScreenRect, frame: ScreenRect): BottomLeftBox | null {
  if (logo.right <= logo.left || logo.bottom <= logo.top || logo.left < frame.left || logo.right > frame.right) return null
  const left = Math.max(0, logo.left - frame.left - LOGO_PAD_X)
  const right = logo.right - frame.left + LOGO_PAD_X
  const box = { left, right, bottom: Math.max(0, frame.bottom - logo.bottom - LOGO_PAD_Y), top: frame.bottom - logo.top + LOGO_PAD_Y }
  return box.right - box.left > LOGO_BOX_MAX_W || box.top > LOGO_BOX_MAX_TOP ? null : box
}

/** 조회용 가상 틀(폭 = 틀 폭, 높이 = queryH, 위쪽 = 틀 위쪽)의 가운데와 북동 모서리 */
export function queryPoints(frameW: number, queryH: number): { center: ScreenPoint; northEast: ScreenPoint } {
  return { center: { x: frameW / 2, y: queryH / 2 }, northEast: { x: frameW, y: 0 } }
}

/** 초점 영역 가운데 */
export function focusCenterPoint(frameW: number, area: FocusArea): ScreenPoint {
  return { x: frameW / 2, y: (area.top + area.bottom) / 2 }
}

/** 핀 끝 p가 초점 영역 안인지. 위쪽은 핀 머리(headPx)만큼 좁혀 머리가 가려지지 않을 때만 안으로 본다 */
export function isInFocus(p: ScreenPoint, frameW: number, area: FocusArea, headPx: number): boolean {
  return p.x >= 0 && p.x <= frameW && p.y - headPx >= area.top && p.y <= area.bottom
}

/** 점 p를 초점 영역 가운데로 보내려면 지도 중심을 둘 화면점. 가로는 틀 가운데로, 세로는 영역 가운데로 보낸다 */
export function centerPointToFocus(p: ScreenPoint, frameW: number, frameH: number, area: FocusArea): ScreenPoint {
  const f = focusCenterPoint(frameW, area)
  return { x: frameW / 2 + (p.x - f.x), y: frameH / 2 + (p.y - f.y) }
}

/**
 * 위쪽 기준 고정: 틀 높이가 newH로 바뀐 뒤 새 중심이 될 화면점. 바뀌기 전 투영으로 좌표화해야 한다.
 * 가로는 이전 틀의 가로 가운데(경도 유지), 세로는 위쪽 끝에서 newH/2 아래(위쪽 끝 위도 유지).
 */
export function topAnchoredCenterPoint(oldW: number, newH: number): ScreenPoint {
  return { x: oldW / 2, y: newH / 2 }
}

/**
 * 잠금 막 세 장(명세 5절). 로고 링크 상자만 비운다.
 * (가) 상자 위쪽 전체 폭 (나) 상자 왼쪽 (다) 상자 오른쪽. (나)(다)는 틀 아래끝까지 내려가므로
 * 비는 곳은 상자와 그 아래 틈(아래끝에서 0~box.bottom)이다. 틀 크기와 상관없이 맞도록 틀 변에서 잰 값으로 돌려준다.
 * 전제: 틀이 폭 box.right 이상, 높이 box.top 이상이다(잠금은 올림 단계 28px 띠에서만 쓴다. 상자가 왼쪽 끝이면 (나)의 폭은 0).
 * 더 작으면 (가)의 높이와 (다)의 폭이 음수가 되어 CSS에서 0으로 그려지고, (나)(다)가 틀 위로 넘친다.
 */
export function lockRects(box: BottomLeftBox): [LockRect, LockRect, LockRect] {
  return [
    { left: 0, right: 0, top: 0, bottom: box.top },
    { left: 0, bottom: 0, width: box.left, height: box.top },
    { left: box.right, right: 0, bottom: 0, height: box.top },
  ]
}
