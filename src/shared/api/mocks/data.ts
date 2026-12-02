import type { Place } from '../generated/pawmap'

// 서울시청(37.5665, 126.9780) 주변의 가상 장소. 일부는 기본 반경(3km) 밖에 있다.
export const MOCK_PLACES: Place[] = [
  { id: 1, name: '멍냥 브런치 카페', category: 'CAFE', address: '서울 중구 세종대로 110 인근', lat: 37.5671, lng: 126.9794, allowedPets: ['DOG', 'CAT'] },
  { id: 2, name: '덕수궁 돌담 산책로', category: 'PARK', address: '서울 중구 정동길 일대', lat: 37.5658, lng: 126.9751, allowedPets: ['DOG'] },
  { id: 3, name: '을지로 펫 프렌들리 식당', category: 'RESTAURANT', address: '서울 중구 을지로 30 인근', lat: 37.5662, lng: 126.9858, allowedPets: ['DOG'] },
  { id: 4, name: '고양이 서재 카페', category: 'CAFE', address: '서울 종로구 삼청로 인근', lat: 37.5802, lng: 126.9817, allowedPets: ['CAT'] },
  { id: 5, name: '서울로 7017 반려견 쉼터', category: 'PARK', address: '서울 중구 퇴계로 인근', lat: 37.5567, lng: 126.9707, allowedPets: ['DOG'] },
  { id: 6, name: '남산 펫 스테이', category: 'ACCOMMODATION', address: '서울 중구 소파로 인근', lat: 37.5531, lng: 126.9845, allowedPets: ['DOG', 'CAT'] },
  { id: 7, name: '광화문 테라스 다이닝', category: 'RESTAURANT', address: '서울 종로구 세종대로 인근', lat: 37.5725, lng: 126.9768, allowedPets: ['DOG', 'CAT'] },
  { id: 8, name: '청계천 산책 카페', category: 'CAFE', address: '서울 종로구 청계천로 인근', lat: 37.5695, lng: 126.9910, allowedPets: ['DOG'] },
  { id: 9, name: '서촌 냥이 게스트하우스', category: 'ACCOMMODATION', address: '서울 종로구 자하문로 인근', lat: 37.5797, lng: 126.9705, allowedPets: ['CAT'] },
  { id: 10, name: '용산 가족공원 펫존', category: 'PARK', address: '서울 용산구 서빙고로 인근', lat: 37.5235, lng: 126.9800, allowedPets: ['DOG'] },
  { id: 11, name: '성수 도그 카페', category: 'CAFE', address: '서울 성동구 성수이로 인근', lat: 37.5446, lng: 127.0557, allowedPets: ['DOG'] },
  { id: 12, name: '연남동 펫 비스트로', category: 'RESTAURANT', address: '서울 마포구 동교로 인근', lat: 37.5627, lng: 126.9254, allowedPets: ['DOG', 'CAT'] },
]
