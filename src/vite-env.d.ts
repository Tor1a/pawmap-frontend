/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_KAKAO_MAP_APP_KEY?: string
  /** 실제 API 서버 주소. 비우면 같은 origin으로 요청한다. */
  readonly VITE_API_BASE_URL?: string
  /** 'false'면 개발 서버에서 MSW 목업을 끈다. */
  readonly VITE_USE_MOCK?: string
  /** 카카오 로그인 클라이언트 ID (카카오 REST API 키. 인가 주소에 실리는 공개 값) */
  readonly VITE_KAKAO_LOGIN_CLIENT_ID?: string
  /** 네이버 로그인 클라이언트 ID (인가 주소에 실리는 공개 값) */
  readonly VITE_NAVER_CLIENT_ID?: string
}
