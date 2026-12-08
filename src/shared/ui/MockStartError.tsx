type Props = {
  error: unknown
}

/** 개발 서버에서 MSW 목업을 시작하지 못했을 때 앱 대신 보여주는 안내. */
export function MockStartError({ error }: Props) {
  return (
    <div className="mock-start-error" role="alert">
      <h1>목업(MSW)을 시작하지 못했습니다</h1>
      <p>원인: {error instanceof Error ? error.message : String(error)}</p>
      <ul>
        <li>HTTPS 주소로 열었다면 브라우저가 신뢰하는 인증서인지 확인하세요.</li>
        <li>브라우저가 이 사이트의 Service Worker나 사이트 데이터 저장을 차단하고 있지 않은지 확인하세요.</li>
        <li>
          <code>public/mockServiceWorker.js</code>가 없다면 <code>npx msw init public</code>으로 다시 만드세요.
        </li>
        <li>
          실제 백엔드를 쓰려면 <code>.env/.env.development</code>에 <code>VITE_USE_MOCK=false</code>를 설정하고(필요하면{' '}
          <code>VITE_API_BASE_URL</code>도 설정) 개발 서버를 다시 시작하세요.
        </li>
      </ul>
    </div>
  )
}
