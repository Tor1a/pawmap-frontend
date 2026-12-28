import { useEffect, useId, useRef } from 'react'
import { useCurrentMember, useLogout } from './features/auth/useAuthActions'
import { ENTRY_REASON, SUBMISSION_LABEL } from './features/submission/copy'
import { blockReason } from './features/submission/SubmissionEntry'
import { useSession, type SessionStatus } from './shared/api'
import type { MapStatus } from './shared/lib/mapStatus'
import { Drawer, type DrawerCloseReason } from './shared/ui/Drawer'
import { LoginStart } from './shared/ui/LoginStart'

/** 명세 8.1 문구 */
const SIGNED_OUT_LEAD = '로그인하면 리뷰를 쓰고 장소를 제보할 수 있어요.'
const FOOT = '지도 데이터 © 카카오 · 장소 정보 출처는 상세에서 확인'

type Props = {
  open: boolean
  /** 대화상자 id(메뉴 버튼 aria-controls 대상) */
  id: string
  /** [✕]·Esc·가림막 */
  onClose: (reason: DrawerCloseReason) => void
  /** "장소 제보". 서랍을 닫고 제보를 시작하는 일은 조립 화면이 한 처리기 안에서 한다(설계 v2 2.5절 닫은 뒤 포커스 순서) */
  onStart: () => void
  /** 진입점 상태. 머리·목록 끝 진입점과 같은 값이다 */
  entry: { session: SessionStatus; mapStatus: MapStatus; active: boolean }
}

/**
 * 모바일 메뉴 서랍 내용(명세 8.1, C1b 설계 v2 2.3절 표). 머리(로고 마크 + 워드마크) · 계정 · 목록 · 바닥 고지.
 * 계정 구역의 [로그인]은 다른 입구와 같은 LoginStart라 같은 초안 저장 경로를 탄다(AC-F-S-23-27 (ㄷ)).
 * 열림 상태는 조립 화면의 useState이고 저장·복원하지 않는다(디자인팀장 D-c 조건 3).
 */
export function MobileMenu({ open, id, onClose, onStart, entry }: Props) {
  const status = useSession((s) => s.status)
  // 지금 모바일 머리(AccountMenu)처럼 서랍이 닫혀 있어도 회원 정보를 받아 둔다. 열 때 닉네임이 바로 보이고 요청 시점이 바뀌지 않는다
  const member = useCurrentMember()
  const logout = useLogout()
  const leadId = useId()
  const reasonId = useId()
  const accountRef = useRef<HTMLDivElement>(null)

  // [로그아웃]으로 버튼이 사라지면 새로 생긴 [로그인]으로 포커스를 옮긴다(Q5-7). 서랍은 열린 채다.
  // 포커스가 없거나(body) 계정 구역 안일 때만 옮긴다. 다른 이유로 세션이 풀리면 다른 곳의 포커스는 그대로 둔다
  const prevStatus = useRef(status)
  useEffect(() => {
    const was = prevStatus.current
    prevStatus.current = status
    if (!open || was !== 'signedIn' || status !== 'signedOut') return
    const active = document.activeElement
    if (active && active !== document.body && !accountRef.current?.contains(active)) return
    accountRef.current?.querySelector('button')?.focus()
  }, [status, open])

  const reason = entry.active ? null : blockReason(entry.session, entry.mapStatus)
  const blocked = entry.active || reason !== null

  return (
    <Drawer
      open={open}
      id={id}
      onClose={onClose}
      label="메뉴"
      closeLabel="메뉴 닫기"
      head={
        <span className="mobile-menu__brand">
          <svg className="mobile-menu__mark" viewBox="0 0 24 24" aria-hidden="true">
            <ellipse cx="12" cy="15.5" rx="5" ry="4.2" />
            <circle cx="6.4" cy="10.2" r="2.1" />
            <circle cx="10" cy="7" r="2.1" />
            <circle cx="14" cy="7" r="2.1" />
            <circle cx="17.6" cy="10.2" r="2.1" />
          </svg>
          <span className="mobile-menu__wordmark">
            멍냥<b>지도</b>
          </span>
        </span>
      }
      footer={<p className="mobile-menu__foot">{FOOT}</p>}
    >
      {/* 세션 확인 중에는 계정 구역을 그리지 않는다(버튼이 바뀌어 보이는 깜빡임 방지, 지금 AccountMenu와 같음) */}
      {status !== 'unknown' && (
        <div ref={accountRef} className="mobile-menu__account">
          {status === 'signedIn' ? (
            <>
              {member && <p className="mobile-menu__who">{member.nickname} 님</p>}
              <button
                type="button"
                className="review-button review-button--touch mobile-menu__logout"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
              >
                로그아웃
              </button>
            </>
          ) : (
            <>
              <p id={leadId} className="mobile-menu__lead">
                {SIGNED_OUT_LEAD}
              </p>
              <LoginStart look="primary" describedBy={leadId} />
            </>
          )}
        </div>
      )}
      <ul className="mobile-menu__list">
        <li className="mobile-menu__entry">
          <button
            type="button"
            className="mobile-menu__item"
            disabled={blocked}
            aria-busy={reason === 'session' ? true : undefined}
            aria-describedby={reason ? reasonId : undefined}
            onClick={onStart}
          >
            <svg className="mobile-menu__icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 6.5l6-2.5 6 2.5 6-2.5v13.5l-6 2.5-6-2.5-6 2.5z" />
              <path d="M9 4v13.5M15 6.5V20" />
            </svg>
            {SUBMISSION_LABEL}
          </button>
          {reason && (
            <p id={reasonId} className="mobile-menu__reason" role={reason === 'session' ? 'status' : undefined}>
              {ENTRY_REASON[reason]}
            </p>
          )}
        </li>
      </ul>
    </Drawer>
  )
}
