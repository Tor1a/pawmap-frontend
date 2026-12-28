import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { CloseIcon } from './CloseIcon'
import './drawer.css'

export type DrawerCloseReason = 'close' | 'escape' | 'scrim'

type Props = {
  open: boolean
  /** [✕]·Esc·가림막. 닫은 뒤 포커스와 배경 inert는 부르는 쪽이 같은 렌더에서 다룬다(C1b 설계 v2 2.5절) */
  onClose: (reason: DrawerCloseReason) => void
  /** 대화상자 접근성 이름 */
  label: string
  /** 머리 [✕] 접근성 이름 */
  closeLabel: string
  /** 대화상자 id. 연 버튼의 aria-controls 대상 */
  id?: string
  /** 열 때 포커스할 요소. 없으면 머리 [✕] */
  initialFocusRef?: RefObject<HTMLElement | null>
  /** 머리에서 [✕] 왼쪽에 놓을 것 */
  head?: ReactNode
  /** 바닥 줄. 가운데가 길어져 스크롤돼도 늘 서랍 아래 끝에 보인다(디자인팀장 D-c 조건 2) */
  footer?: ReactNode
  /** 가운데(넘치면 스크롤) */
  children: ReactNode
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * 오른쪽 모달 서랍 틀. document.body로 포털해서 그린다. 그래서 뒤 화면(.layout)이 그대로 마운트되고(Q5-1)
 * 뒤 화면에 거는 inert가 서랍까지 막지 않는다. 열린 동안 Esc·Tab은 document 캡처 단계에서 먼저 받는다(Q5-4, L-6).
 * 움직임은 없다(1차는 즉시 열고 닫는다).
 */
export function Drawer({ open, onClose, label, closeLabel, id, initialFocusRef, head, footer, children }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  useLayoutEffect(() => {
    onCloseRef.current = onClose
  })

  // 열 때 한 번 포커스를 옮긴다
  useEffect(() => {
    if (!open) return
    ;(initialFocusRef?.current ?? closeRef.current)?.focus()
  }, [open, initialFocusRef])

  // 포커스가 어디 있든(서랍 안, 사라진 버튼 자리의 body) 먼저 받는다
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCloseRef.current('escape')
        return
      }
      if (e.key !== 'Tab') return
      const dialog = dialogRef.current
      if (!dialog) return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      const inside = active instanceof Node && dialog.contains(active)
      if (!inside) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => document.removeEventListener('keydown', onKeyDown, true)
  }, [open])

  if (!open) return null

  return createPortal(
    <div className="drawer-root">
      <div className="drawer__scrim" aria-hidden="true" onClick={() => onClose('scrim')} />
      <div ref={dialogRef} id={id} className="drawer" role="dialog" aria-modal="true" aria-label={label}>
        <div className="drawer__head">
          {head}
          <button ref={closeRef} type="button" className="drawer__close" aria-label={closeLabel} onClick={() => onClose('close')}>
            <CloseIcon />
          </button>
        </div>
        <div className="drawer__body">{children}</div>
        {footer !== undefined && <div className="drawer__foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
