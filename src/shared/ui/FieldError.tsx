import type { ReactNode } from 'react'
import { FIELD_ERROR_KIND } from './copy'
import './ui.css'

type Props = {
  /** 입력이 aria-describedby로 가리킬 id */
  id?: string
  children: ReactNode
  /** 리뷰 첫 오류 줄처럼 나타나자마자 읽혀야 하면 켠다(role="alert") */
  alert?: boolean
}

/** 항목 오류 줄: "확인 필요: {문구}". 앞 글자는 굵게 따로 둔다(토큰 5.7). */
export function FieldError({ id, children, alert = false }: Props) {
  return (
    <p id={id} className="field-error" role={alert ? 'alert' : undefined}>
      <span className="field-error__kind">{FIELD_ERROR_KIND}:</span> {children}
    </p>
  )
}
