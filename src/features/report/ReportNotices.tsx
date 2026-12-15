import { ReportNoticeBand } from './ReportControl'
import { useReportScope } from './reportScopeContext'

/**
 * 대상이 화면에서 사라져 버튼 아래에 둘 수 없는 신고 띠(명세 R.2 예외).
 * 대상의 신고 버튼이 화면에 남아 있으면 그 아래에 그리므로 여기서는 그리지 않는다.
 */

/** 리뷰가 다시 불러오기로 목록에서 빠졌을 때: 리뷰 목록 맨 위(접수 C-08 또는 404 A-12). */
export function ReviewListReportNotice() {
  const { notice, mounted, setNotice } = useReportScope()
  if (!notice || !notice.key.startsWith('REVIEW:') || mounted.has(notice.key) || notice.kind === 'signIn') return null
  return <ReportNoticeBand notice={notice} type="REVIEW" className="reviews__band" onClose={() => setNotice(null)} />
}

/**
 * 장소 404 뒤 상세가 바뀌었을 때: 상세 상자 바로 위.
 * 접수 뒤 장소가 숨겨졌으면(placeHidden) C-09가 상세 안에서 대신하므로 접수 띠는 그리지 않는다(R-06).
 */
export function PlaceTopReportNotice({ placeHidden }: { placeHidden: boolean }) {
  const { notice, mounted, setNotice } = useReportScope()
  if (!notice || !notice.key.startsWith('PLACE:') || mounted.has(notice.key) || notice.kind === 'signIn') return null
  if (notice.kind === 'received' && placeHidden) return null
  return <ReportNoticeBand notice={notice} type="PLACE" className="notice-band--above" onClose={() => setNotice(null)} />
}
