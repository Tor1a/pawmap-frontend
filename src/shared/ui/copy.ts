// 여러 기능(제보·신고·조립 화면)이 함께 쓰는 문구. 테스트는 이 상수를 import하지 않고 글자 그대로 단언한다.

/** C-10 */
export const AUTH_LOST = '로그인이 풀렸어요. 다시 로그인해 주세요.'

/** 안내 띠 종류 글자(보이는 텍스트). 색만으로 종류를 구분하지 않게 한다. */
export const NOTICE_KIND = {
  success: '완료',
  error: '문제',
  info: '알림',
} as const

/** 안내 띠 ✕ 버튼의 접근 가능한 이름 */
export const NOTICE_CLOSE = '안내 닫기'

/** 항목 오류 줄 앞 글자 */
export const FIELD_ERROR_KIND = '확인 필요'
