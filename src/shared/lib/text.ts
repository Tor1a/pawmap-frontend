/** 서버처럼 앞뒤 공백을 지우고 연속 공백을 하나로 줄인다 (리뷰 한줄평·신고 메모). */
export function normalizeSpaces(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}
