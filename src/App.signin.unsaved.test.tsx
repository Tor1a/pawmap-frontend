import { screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMapStore } from './features/map/useMapStore'
import { MOCK_MEMBER, seedMockSubmittedPlace } from './shared/api/mocks/handlers'
import { LOGIN_DRAFT_KEY, saveLoginDraft } from './shared/lib/loginDraft'
import { OTHER_MEMBER_ID, TEST_SUBMITTED_PLACES } from './test/fixtures/submissions'
import { departures, resetDepartures, returnFromLogin } from './test/loginRoundTrip'
import { setMobileViewport } from './test/media'
import { server } from './test/server'
import {
  accountLogin, accountLogout, bandLogin, bandOf, C01, C10, expectMember, expireAndSubmit, fillForm, forgetMember, leaveThrough,
  loseSessionElsewhere, nameInput, openSignedIn, toForm, waitSession, type User,
} from './test/signinScenes'

// 문구 PR S-2 G-1(QC-6): "작성 회원 모름"·"길이 초과"면 입구(E2 띠, E4 401 띠, 머리 (ㄹ))에 상관없이
// 저장하지 않고, 이전 저장본도 지우고, 오류·안내가 없고, 돌아와도 복원하지 않는다(AC-F-S-23-13·17·21, AC-F-R-13-19와 같은 결과).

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
const LONG_NAME = '가'.repeat(101)

type Reason = 'unknownAuthor' | 'tooLong'
type Door = 'E2' | 'E4' | 'head'

/** 입구마다 장면을 만든다. 돌려주는 값은 그 입구의 [로그인]을 찾는 함수. */
async function reach(door: Door, reason: Reason, user: User, client: Parameters<typeof forgetMember>[0]) {
  await toForm(user)
  // E4는 길이 초과 입력으로는 전송이 막히므로 정상 값으로 401을 받은 뒤 이름을 한도 밖으로 바꾼다.
  await fillForm(user, reason === 'tooLong' && door !== 'E4' ? LONG_NAME : '입구 확인 카페')
  if (door === 'E2') {
    await loseSessionElsewhere()
    await screen.findByText(C01)
    if (reason === 'unknownAuthor') forgetMember(client)
    return () => bandLogin(bandOf(C01))
  }
  if (door === 'E4') {
    await expireAndSubmit(user)
    await screen.findByText(C10)
    if (reason === 'tooLong') {
      await user.clear(nameInput())
      await user.click(nameInput())
      await user.paste(LONG_NAME)
      await screen.findByText(C10)
    }
    if (reason === 'unknownAuthor') forgetMember(client)
    return () => bandLogin(bandOf(C10))
  }
  // 계정 입구((ㄹ) 데스크톱 머리, (ㄷ) 모바일 서랍): 직접 로그아웃하면 회원 캐시가 지워지고, 세션이 풀려도 같은 계정 [로그인]이 보인다.
  if (reason === 'unknownAuthor') {
    await accountLogout(user)
  } else {
    await loseSessionElsewhere()
  }
  const login = await accountLogin(user)
  return () => login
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
])('G-1 저장하지 않는 때(QC-6) — %s', (_label, setViewport) => {
  beforeEach(() => {
    setViewport()
  })

  describe.each<[Reason, string]>([
    ['unknownAuthor', '작성 회원 모름'],
    ['tooLong', '길이 초과(이름 101자)'],
  ])('%s', (reason, reasonLabel) => {
    it.each<[Door]>([['E2'], ['E4'], ['head']])(
      `${reasonLabel}: %s로 떠나면 저장하지 않고 이전 저장본도 지우며 안내가 없고, 돌아와도 복원하지 않는다`,
      async (door) => {
        const { user, client } = await openSignedIn()
        const login = await reach(door, reason, user, client)
        if (reason === 'tooLong') expect(nameInput()).toHaveValue(LONG_NAME)

        // 이전 저장본이 있어도 엉뚱하게 되살아나지 않게 지워져야 한다.
        saveLoginDraft('submission', MOCK_MEMBER.id, { stale: true }, Date.now())
        expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).not.toBeNull()
        const alertsBefore = screen.queryAllByRole('alert').length
        const before = departures.length

        const departure = await leaveThrough(user, login())

        expect(departures).toHaveLength(before + 1)
        expect(departure.url).toMatch(/^\/auth\/callback\/kakao\?code=mock&state=/)
        expect(departure.draft).toBeNull()
        expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
        expect(screen.queryAllByRole('alert')).toHaveLength(alertsBefore)
        expect(screen.queryByText(/저장하지|초안|임시 저장/)).not.toBeInTheDocument()

        await returnFromLogin()
        await waitSession('signedIn')
        await expectMember(user, '목업 회원')
        expect(screen.queryByRole('region', { name: '장소 제보' })).not.toBeInTheDocument()
        expect(screen.queryByText(W33)).not.toBeInTheDocument()
        expect(screen.queryByDisplayValue(LONG_NAME)).not.toBeInTheDocument()
        expect(sessionStorage.getItem(LOGIN_DRAFT_KEY)).toBeNull()
      },
      20_000,
    )
  })
})
