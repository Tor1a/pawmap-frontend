import { defineConfig } from 'orval'

// 명세 위치는 로컬 환경마다 다르므로 OPENAPI_PATH로 덮어쓸 수 있다.
// 예) OPENAPI_PATH=/path/to/pawmap-backend/openapi.yaml npm run gen:api
const input = process.env.OPENAPI_PATH ?? '../pawmap-backend/openapi.yaml'

export default defineConfig({
  pawmap: {
    input,
    output: {
      mode: 'single',
      target: 'src/shared/api/generated/pawmap.ts',
      client: 'react-query',
      httpClient: 'fetch',
      clean: true,
      override: {
        mutator: { path: 'src/shared/api/fetcher.ts', name: 'customFetch' },
        query: { useQuery: true, signal: true },
      },
    },
  },
})
