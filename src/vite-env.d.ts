/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_KAKAO_MAP_APP_KEY?: string
  /** 실제 API 서버 주소. 비우면 같은 origin으로 요청한다. */
  readonly VITE_API_BASE_URL?: string
  /** 'false'면 개발 서버에서 MSW 목업을 끈다. */
  readonly VITE_USE_MOCK?: string
}
