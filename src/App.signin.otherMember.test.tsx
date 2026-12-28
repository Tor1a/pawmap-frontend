import { act, screen, waitFor } from '@testing-library/react'
import { http } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStore } from './features/map/useMapStore'
import type { MemberSummary } from './shared/api'
import { seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { LOGIN_DRAFT_KEY } from './shared/lib/loginDraft'
import { OTHER_MEMBER_ID, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { resetDepartures, returnFromLogin } from './test/loginRoundTrip'
import { setMobileViewport } from './test/media'
import { server } from './test/server'
import {
  bandLogin, bandOf, C01, C10, expectMember, expireAndSubmit, fillForm, leaveThrough, loseSessionElsewhere, openSignedIn, recordRequests, toForm,
} from './test/signinScenes'

// 문구 PR S-2 G-2(X-4): 띠 안 [로그인]으로 나갔다 다른 회원으로 돌아오면 초안이 그려지지 않고 전송이 0건이다(AC-F-S-23-8·19와 같은 결과).

vi.mock('./features/auth/loginUrl', async (importOriginal) =>
  (await import('./test/loginRoundTrip')).withRecordedNavigation(await importOriginal<typeof import('./features/auth/loginUrl')>()),
)

vi.mock('./features/map/KakaoMap', async () => {
  const { useEffect } = await import('react')
  const { useMapStore: store } = await import('./features/map/useMapStore')
  return {
    KakaoMap: () => {
      useEffect(() => store.getState().setMapStatus('ready'), [])
      return <div data-testid="map" />
    },
  }
})

const W33 = '로그인 전에 쓰던 제보를 불러왔어요. 근처 장소를 다시 확인해 주세요.'
const NAME = '다른회원검사카페'
const OTHER_MEMBER: MemberSummary = { id: 2, nickname: '다른 회원', role: 'USER' }

/** 지금 화면에 그려지는 값(노드·입력값·속성)을 모두 모은다. 잠깐 그려졌다 사라진 값도 잡는다. */
function watchScreen() {
  const seen: string[] = []
  const collect = (node: Node) => {
    seen.push(node.textContent ?? '')
    if (node instanceof Element) {
      for (const field of [node, ...node.querySelectorAll('input, textarea')]) {
        if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) seen.push(field.value, field.getAttribute('value') ?? '')
      }
      for (const attr of node.getAttributeNames()) seen.push(node.getAttribute(attr) ?? '')
    }
  }
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      record.addedNodes.forEach(collect)
      if (record.type === 'characterData') seen.push(record.target.textContent ?? '')
      if (record.type === 'attributes' && record.target instanceof Element && record.attributeName) {
        seen.push(record.target.getAttribute(record.attributeName) ?? '')
      }
    }
  })
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
  return {
    stop() {
      observer.takeRecords().forEach((record) => record.addedNodes.forEach(collect))
      observer.disconnect()
      return seen
    },
  }
}

beforeEach(() => {
  resetDepartures()
  useMapStore.setState(useMapStore.getInitialState(), true)
  for (const place of TEST_SUBMITTED_PLACES) seedMockSubmittedPlace(place, OTHER_MEMBER_ID)
})

afterEach(() => {
  server.events.removeAllListeners()
  window.history.replaceState(null, '', '/')
})

describe.each([
  ['데스크톱', () => {}],
  ['모바일(C1)', () => setMobileViewport()],
])('G-2 다른 회원으로 돌아옴(X-4) — %s', (_label, setViewport) => {
  beforeEach(() => {
    setViewport()
  })

  it.each<['E2' | 'E4']>([['E2'], ['E4']])('%s 띠 [로그인]으로 나갔다 다른 회원으로 돌아오면 초안이 그려지지 않고 제보 전송이 0건이며 저장본이 지워진다', async (door) => {
    const { user } = await openSignedIn()
    await toForm(user)
    await fillForm(user, NAME)
    if (door === 'E2') await loseSessionElsewhere()
    else await expireAndSubmit(user)
    const text = door === 'E2' ? C01 : C10
    await screen.findByText(text)
    const band = bandOf(text)

    // 같은 회원이라면 저장되는 장면이다(대조): 떠날 때 제보 초안이 저장소에 있다.
    const departure = await leaveThrough(user, bandLogin(band))
    expect(JSON.parse(departure.draft as string)).toMatchObject({ kind: 'submission', memberId: 1 })

    // 다른 회원으로 돌아온다.
    server.use(http.get('*/api/members/me', () => Response.json(OTHER_MEMBER)))
    const seen = recordRequests()
    const screenLog = watchScreen()
    await returnFromLogin()
    await expectMember(user, '다른 회원')
    await waitFor(() => expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull())
    // 판단이 끝난 뒤 이펙트가 돌 시간을 둔다.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    const shown = screenLog.stop()

    expect(shown.length).toBeGreaterThan(0)
    expect(shown.filter((value) => value.includes(NAME))).toEqual([])
    expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
    expect(screen.queryByText(W33)).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue(NAME)).not.toBeInTheDocument()
    expect(seen.filter((r) => r === 'POST /api/place-submissions')).toHaveLength(0)
  })
})
