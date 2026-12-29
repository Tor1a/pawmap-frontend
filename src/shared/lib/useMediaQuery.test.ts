/// <reference types="node" />
// App.css를 직접 읽으려고 node 타입을 이 테스트에서만 쓴다(@types/node는 이미 devDependencies에 있다).
import { readFileSync } from 'node:fs'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { setMobileViewport } from '../../test/media'
import { MOBILE_QUERY, useIsMobile, useMediaQuery } from './useMediaQuery'

describe('useMediaQuery', () => {
  it('모바일 판정은 App.css 분기와 같은 폭 조건이다', () => {
    expect(MOBILE_QUERY).toBe('(max-width: 720px)')
  })

  // C2에서 짧은 데스크톱 창 조건 둘을 지웠다(명세 3.2). JS가 읽는 조건은 모바일 하나다
  it('JS 조건 하나가 App.css의 @media 줄에 글자 그대로 있다(S-2)', () => {
    // vitest는 CSS 가져오기를 빈 문자열로 바꾸므로 파일을 직접 읽는다(테스트는 레포 루트에서 돈다).
    const mediaLines = readFileSync(`${process.cwd()}/src/App.css`, 'utf8')
      .split('\n')
      .filter((line) => line.trim().startsWith('@media'))
    expect(mediaLines.some((line) => line.includes(`@media ${MOBILE_QUERY} {`))).toBe(true)
  })

  it('조건이 맞는지 돌려주고, 바뀌면 다시 그린다', () => {
    const { result } = renderHook(() => useIsMobile())
    expect(result.current).toBe(false)
    act(() => setMobileViewport())
    expect(result.current).toBe(true)
    act(() => setMobileViewport(false))
    expect(result.current).toBe(false)
  })

  it('다른 조건은 따로 본다', () => {
    const { result } = renderHook(() => useMediaQuery('(pointer: fine)'))
    act(() => setMobileViewport())
    expect(result.current).toBe(false)
  })
})
