import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { AccountType } from '@/types'
import { balanceShortLabel, balanceSide } from './balance'

interface BalanceAmountProps {
  type: AccountType
  balance: number
  /** Vadesi geçmiş tutar: > 0 ise tutar kırmızı gösterilir. */
  overdue?: number
  /** Tutarın altında "alacağımız / borcumuz" açıklaması. */
  showLabel?: boolean
  whole?: boolean
  className?: string
}

/** Cari bakiye: mutlak tutar + işaretin anlamı (alacağımız / borcumuz / avans). */
export function BalanceAmount({ type, balance, overdue, showLabel = true, whole, className }: BalanceAmountProps) {
  const side = balanceSide(type, balance)
  return (
    <span className={cn('inline-flex flex-col items-end leading-tight', className)}>
      <span
        className={cn(
          'font-medium tabular',
          side === 'zero' && 'text-muted-foreground',
          overdue !== undefined && overdue > 0 && 'text-danger',
        )}
      >
        {side === 'zero' ? formatMoney(0, { whole }) : formatMoney(Math.abs(balance), { whole })}
      </span>
      {showLabel && side !== 'zero' && <span className="text-[11px] font-normal text-muted-foreground">{balanceShortLabel(type, balance)}</span>}
    </span>
  )
}
