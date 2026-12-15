// 장소 카테고리 라벨. 장소 목록·상세와 제보 폼이 함께 쓴다.

export const CATEGORY_LABEL = {
  CAFE: '카페',
  RESTAURANT: '식당',
  PARK: '공원',
  ACCOMMODATION: '숙소',
  TOURIST_SPOT: '관광지',
  CULTURE: '문화시설',
} as const

/** category는 명세상 자유 문자열이므로 모르는 값은 그대로 보여준다. */
export function categoryLabel(category: string): string {
  // 'constructor'처럼 객체가 상속한 속성 이름이 와도 등록된 값만 사용한다.
  return Object.hasOwn(CATEGORY_LABEL, category) ? CATEGORY_LABEL[category as keyof typeof CATEGORY_LABEL] : category
}
