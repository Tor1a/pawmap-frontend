import type { ExtraFeeStatus, SizeAllowance } from '../../shared/api'
import { EXTRA_FEE_STATUS_LABEL, FEE_SYMBOL, SIZE_ALLOWANCE_LABEL, SIZE_SYMBOL } from './labels'

// 카드와 상세 요약이 같은 값 모양(명세 1.2)을 쓴다. 기호는 글자가 뜻을 다 담으므로 화면 읽기 도구에 숨긴다.

function Value({ value, label, symbol }: { value: string; label: string; symbol?: string }) {
  return (
    <span className="fact-value" data-value={value}>
      {symbol && (
        <span className="fact-value__symbol" aria-hidden="true">
          {symbol}
        </span>
      )}
      {label}
    </span>
  )
}

export function SizeValue({ value }: { value: SizeAllowance }) {
  return <Value value={value} label={SIZE_ALLOWANCE_LABEL[value]} symbol={SIZE_SYMBOL[value]} />
}

export function FeeValue({ value }: { value: ExtraFeeStatus }) {
  return <Value value={value} label={EXTRA_FEE_STATUS_LABEL[value]} symbol={FEE_SYMBOL[value]} />
}
