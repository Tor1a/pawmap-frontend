import { act, screen } from '@testing-library/react'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderApp } from './renderApp'

vi.mock('./App', () => ({ default: () => <p>앱 화면</p> }))

describe('renderApp', () => {
  let container: HTMLElement
  let root: Root | undefined

  beforeEach(() => {
    container = document.body.appendChild(document.createElement('div'))
  })
  afterEach(() => {
    act(() => root?.unmount())
    root = undefined
    container.remove()
    vi.restoreAllMocks()
  })

  async function start(prepare: () => Promise<void>) {
    await act(async () => {
      root = await renderApp(container, prepare).catch(() => undefined)
    })
  }

  it('준비가 끝나면 앱을 보여준다', async () => {
    await start(() => Promise.resolve())
    expect(screen.getByText('앱 화면')).toBeInTheDocument()
  })

  it('목업을 시작하지 못하면 빈 화면 대신 원인과 해결 방법을 보여준다', async () => {
    const error = new Error('Service Worker 등록 실패')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

    await start(() => Promise.reject(error))

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('Service Worker 등록 실패')
    expect(alert).toHaveTextContent('인증서')
    expect(alert).toHaveTextContent('npx msw init public')
    // MSW는 Service Worker가 없는 HTTP 주소에서도 fallback mode로 동작하므로, 주소를 원인으로 안내하지 않는다.
    expect(alert).not.toHaveTextContent('192.168')
    expect(alert).toHaveTextContent('VITE_USE_MOCK=false')
    expect(screen.queryByText('앱 화면')).not.toBeInTheDocument()
    expect(logged).toHaveBeenCalledWith(expect.any(String), error)
  })
})
