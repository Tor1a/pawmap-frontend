import { describe, expect, it, vi } from 'vitest'
import { loginStartOptions } from './loginOptions'

describe('loginStartOptions', () => {
  it('lists providers in order with labels, and start calls onLogin(provider)', () => {
    const onLogin = vi.fn()
    const options = loginStartOptions(onLogin, { mock: false, clientIds: { kakao: 'k', naver: 'n' } })

    expect(options.map((o) => [o.key, o.label, o.disabledReason])).toEqual([
      ['kakao', '카카오로 로그인', undefined],
      ['naver', '네이버로 로그인', undefined],
    ])
    options[1].start()
    expect(onLogin).toHaveBeenCalledTimes(1)
    expect(onLogin).toHaveBeenCalledWith('naver')
  })

  it('gives a disabled reason for a provider without client id outside mock mode', () => {
    const options = loginStartOptions(vi.fn(), { mock: false, clientIds: { naver: 'n' } })
    expect(options.map((o) => o.disabledReason)).toEqual(['로그인 설정(클라이언트 ID)이 없어요', undefined])
  })

  it('enables every provider in mock mode', () => {
    const options = loginStartOptions(vi.fn(), { mock: true, clientIds: {} })
    expect(options.every((o) => o.disabledReason === undefined)).toBe(true)
  })
})
