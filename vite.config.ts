import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react()],
    server: {
      // 개발 서버의 /api 요청을 백엔드로 넘긴다. 같은 출처가 되므로 백엔드 CORS 설정이 필요 없다.
      // MSW 목업을 켜면 요청이 브라우저에서 처리되어 프록시까지 오지 않는다.
      proxy: {
        '/api': { target: env.API_PROXY_TARGET || 'http://localhost:8080', changeOrigin: true },
      },
    },
  }
})
