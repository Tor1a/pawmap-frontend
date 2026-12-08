import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// 환경변수 파일은 백엔드와 같이 .env/ 폴더에 둔다 (git 제외). 예시는 루트의 .env.example.
// - npm run dev (development 모드): .env/.env.development
// - npm run build·preview (--mode prod): .env/.env.prod
// - --mode dev: .env/.env.dev
// 로컬 개발 파일을 .env.local이 아니라 .env.development로 두는 이유: Vite는 .env.local을 모든 모드(배포 빌드 포함)에서
// 읽어서, 로컬 API 주소 같은 값이 배포 번들에 섞일 수 있다. .env.development는 development 모드에서만 읽는다.
// .env/.env.local은 만들지 않는다.
const ENV_DIR = '.env'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ENV_DIR, '')
  return {
    plugins: [react()],
    envDir: ENV_DIR,
    server: {
      // 개발 서버의 /api 요청을 백엔드로 넘긴다. 같은 출처가 되므로 백엔드 CORS 설정이 필요 없다.
      // MSW 목업을 켜면 요청이 브라우저에서 처리되어 프록시까지 오지 않는다.
      proxy: {
        '/api': { target: env.API_PROXY_TARGET || 'http://localhost:8080', changeOrigin: true },
      },
    },
  }
})
