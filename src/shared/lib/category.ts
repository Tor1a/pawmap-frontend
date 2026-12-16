// 장소 카테고리 라벨. 장소 목록·상세와 제보 폼이 함께 쓴다.
import type { PlaceCategory } from '../api'

/** 카드·상세·제보 폼에 쓴다. 필터 칩은 features/place/labels.ts의 `CATEGORY_CHIP_LABEL` */
export const CATEGORY_LABEL: Record<PlaceCategory, string> = {
  CAFE: '카페',
  RESTAURANT: '식당',
  PARK: '공원',
  ACCOMMODATION: '숙소',
  TOURIST_SPOT: '관광지',
  CULTURE: '문화시설',
}

/**
 * 명세에 없는 값이 런타임에 오면(백엔드가 값을 먼저 늘린 경우) 그대로 보여준다.
 * 제보 근처 후보(`SubmissionCandidate.category`)는 명세상 자유 문자열이라 string도 받는다.
 */
export function categoryLabel(category: PlaceCategory | string): string {
  // 'constructor'처럼 객체가 상속한 속성 이름이 와도 등록된 값만 사용한다.
  return Object.hasOwn(CATEGORY_LABEL, category) ? CATEGORY_LABEL[category as PlaceCategory] : category
}
