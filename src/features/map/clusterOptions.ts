// 지도 핀 묶기의 정해진 값(Q1 확정, _workspace/map-marker-cluster/90_dev-lead_q1_final.md 3절)과 작은 순수 함수.
// SDK·DOM을 쓰지 않는다.

/** 이 레벨부터 묶는다. 레벨 3 이하는 항상 낱개다. */
export const MIN_CLUSTER_LEVEL = 4

/**
 * 묶는 거리(화면 px). 묶음 중심(지금까지 들어온 장소의 px 평균)에서 가로·세로 각각 ±60px 정사각 안이면 같은 묶음이다.
 * 카카오 SDK MarkerClusterer의 gridSize와 같은 뜻이다(C6).
 */
export const CLUSTER_GRID_PX = 60

/** 레벨 3에서 화면 1px에 해당하는 WCONGNAMUL 거리. 레벨이 하나 오를 때마다 두 배가 된다(6-1b ② 실측, C1). */
export const WCONG_PER_PX_AT_LEVEL3 = 2.5

/** 이 레벨에서 화면 1px이 몇 WCONGNAMUL인지. 투영 상수는 이 파일에만 둔다. */
export function pxScale(level: number): number {
  return WCONG_PER_PX_AT_LEVEL3 * 2 ** (level - 3)
}

export type ClusterSize = 's' | 'm' | 'l' | 'xl'

/** 크기 단계(디자인 2절): S 2~9 / M 10~99 / L 100~999 / XL 1,000 이상 */
export function clusterSize(n: number): ClusterSize {
  if (n < 10) return 's'
  if (n < 100) return 'm'
  if (n < 1000) return 'l'
  return 'xl'
}

const numberFormat = new Intl.NumberFormat('ko-KR')

/** 동그라미 안 숫자(디자인 3절): 9,999까지 쉼표를 넣은 정확한 수, 1만 이상은 만 단위 내림 + "+" */
export function clusterText(n: number): string {
  if (n >= 10_000) return `${Math.floor(n / 10_000)}만+`
  return numberFormat.format(n)
}

/** 마우스 제목(디자인 4.3절). 정확한 수를 쉼표로 쓴다. 제보 중에는 누를 수 없어 "눌러서 확대"를 뺀다. */
export function clusterTitle(n: number, inert: boolean): string {
  const count = `장소 ${numberFormat.format(n)}곳`
  return inert ? count : `${count} · 눌러서 확대`
}

/**
 * 지도 틀에 적는 대조용 데이터 속성. 화면 안 장소만으로 만든 동그라미 기준이라(설계안 v3)
 * 중심이 화면 안에 있는 동그라미 개수·숫자 합과 같다(끝에 반쯤 걸린 원도 센다). 레벨 3 이하·0곳은 0/0이다.
 */
export const CLUSTER_COUNT_ATTR = 'data-cluster-count'
/** 지도에 붙인 동그라미 숫자의 합 */
export const CLUSTERED_PLACES_ATTR = 'data-clustered-places'
