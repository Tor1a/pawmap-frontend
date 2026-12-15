// 장소 제보 흐름 문구(디자인 명세 2.7절). 테스트는 이 상수를 import하지 않고 글자 그대로 단언한다.
// D-7은 A안(한 가지 문구)이라 W-22·W-23은 두지 않는다.

/** W-01 진입점 라벨이자 단계 화면 이름 */
export const SUBMISSION_LABEL = '장소 제보'

/** 진입점을 누를 수 없을 때 버튼 아래 이유 한 줄 */
export const ENTRY_REASON = {
  /** W-05 */
  session: '로그인 확인 중…',
  /** W-03 */
  mapLoading: '지도를 불러온 뒤 제보할 수 있어요.',
  /** W-04 */
  mapError: '지도를 불러오지 못해 지금은 제보할 수 없어요.',
} as const

/** C-01 */
export const SIGN_IN_REQUIRED = "제보하려면 위의 '로그인'을 눌러 주세요."

/** W-33 로그인 왕복 뒤 제보 복원 안내(S-16). S-03으로 돌아오면 앞 문장만 */
export const RESTORED_NOTICE = {
  pick: '로그인 전에 쓰던 제보를 불러왔어요.',
  nearby: '로그인 전에 쓰던 제보를 불러왔어요. 근처 장소를 다시 확인해 주세요.',
} as const

/** W-06 단계 번호와 이름 */
export const STEP_HEAD = {
  pick: { count: '단계 1/3', title: '제보할 위치 정하기' },
  nearby: { count: '단계 2/3', title: '근처 장소 확인' },
  form: { count: '단계 3/3', title: '장소 정보와 리뷰' },
} as const

/** W-07 */
export const QUIT = '그만두기'

/** W-08 */
export const PICK_GUIDE = '지도를 움직여 핀 끝을 제보할 장소에 맞춰 주세요.'
/** W-09(데스크톱) */
export const PICK_HINT = '핀은 지도 가운데에 고정돼 있어요. 지명 검색으로 지도를 옮길 수도 있어요.'
/** W-10 */
export const PICK_CONFIRM = '이 위치로 정하기'
/** W-11 핀 꼬리표 */
export const PIN_LABEL = '제보 위치'

/** 부록 AC-F-S-10-5 동작 이름 */
export const CHANGE_POINT = '위치 바꾸기'

/** W-12 */
export const NEARBY_CHECKING = '핀 근처에 등록된 장소를 확인하는 중…'
/** C-03 */
export const NEARBY_EMPTY = '근처에 등록된 장소가 없어요'
/** W-13 */
export const NEARBY_EMPTY_HINT = '이 위치에 새 장소를 제보할 수 있어요.'
export const ENTER_FORM = '장소 정보 입력하기'
/** W-14 */
export const NEARBY_TITLE = '이미 지도에 있는 장소인가요?'
export const NEARBY_DESC = '핀 근처에 등록된 장소예요. 같은 장소라면 골라 주세요. 그 장소에 리뷰를 쓸 수 있어요.'
export const NEARBY_LIST_LABEL = '근처 장소'
export const nearbyDistance = (distanceMeters: number) => `핀에서 ${distanceMeters}m`
/** W-15 근처 항목의 접근 가능한 이름 */
export const nearbyItemLabel = (name: string, category: string, distanceMeters: number) =>
  `${name}, ${category}, ${nearbyDistance(distanceMeters)}, 이 장소로 가기`
/** C-12 */
export const NOT_HERE = '여기에 없어요'
/** W-16 */
export const NEARBY_FAILED = '근처 장소를 확인하지 못했어요. 다시 시도해 주세요.'
export const RETRY = '다시 시도'

/** W-02 빈 목록 보조 진입점 앞 글 */
export const LIST_ENTRY_LEAD = '찾는 곳이 없나요?'

/** W-17 입력 단계의 위치 확인 */
export const FORM_LOCATION = {
  title: '제보 위치',
  text: '지도에 표시한 핀 위치예요.',
  showOnMap: '지도에서 보기',
} as const

/** W-18 입력 항목 이름 */
export const FORM_LABEL = {
  name: '장소 이름',
  category: '카테고리',
  review: '리뷰',
} as const

/** A-01~A-03 항목 오류 */
export const FIELD_ERROR = {
  nameEmpty: '장소 이름을 입력해 주세요.',
  nameTooLong: (max: number) => `장소 이름은 ${max}자까지 쓸 수 있어요.`,
  category: '카테고리를 골라 주세요.',
} as const

/** C-05 등록 버튼 위 고정 안내 */
export const SUBMIT_NOTE = '등록한 뒤에는 장소 이름·카테고리·위치를 고칠 수 없어요. 리뷰는 나중에 고칠 수 있어요.'

/** W-19 */
export const SUBMIT = '제보 등록'
export const SUBMITTING = '등록하는 중…'

/** S-15 전송 실패 띠. 401은 공통 문구(AUTH_LOST)를 쓴다 */
export const SUBMIT_FAILED = {
  /** A-04 */
  bad: '입력한 내용을 확인해 주세요.',
  /** A-05 */
  network: '등록하지 못했어요. 잠시 후 다시 시도해 주세요.',
} as const

/** W-25 */
export const SEARCH_DISABLED = '제보 중에는 검색할 수 없어요'

/** A-06 중단 확인 */
export const CONFIRM_DISCARD = {
  question: '입력한 내용을 버릴까요?',
  discard: '버리기',
  keep: '계속 쓰기',
} as const

/** 결과 착지 띠(S-11~S-13). 상세 상자 밖 바로 위에 둔다 */
export const LANDING = {
  /** C-06 새 장소 등록 */
  created: '제보한 장소가 지도에 등록됐어요.',
  /** C-07 기존 장소에 연결 */
  linked: '같은 장소가 이미 있어 그 장소에 연결했어요.',
  /** A-07 연결 띠 둘째 줄(D-7 A안) */
  linkedKept: '전에 쓴 리뷰가 있었다면 그 리뷰가 그대로예요.',
  /** W-24 연결 띠 안 버튼(F-S-16) */
  fixWithDraft: '입력한 내용으로 내 리뷰 고치기',
  /** W-24 고치기 폼 맨 위 안내 */
  draftNotice: "방금 입력한 내용을 채워 두었어요. '수정 완료'를 눌러야 내 리뷰가 바뀌어요.",
  /** C-04 근처 장소를 골랐는데 내 리뷰가 이미 있음 */
  pickedHasReview: '이미 이 장소에 리뷰를 썼어요. 내 리뷰를 고칠 수 있어요.',
} as const
