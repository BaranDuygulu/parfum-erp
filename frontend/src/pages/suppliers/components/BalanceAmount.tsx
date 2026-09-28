import { formatMoney } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Tedarikçi bakiyesi. Pozitif = tedarikçiye borcumuz (kırmızı), negatif = tedarikçiden alacağımız / fazla ödeme (yeşil), 0 = hesap kapalı.
 */
export function BalanceAmount({ value, withCaption, neutral, className }: { value: number; withCaption?: boolean; neutral?: boolean; className?: string }) {
  if (neutral) return <span className={cn('tabular', className)}>{formatMoney(value)}</span>
  const tone = value > 0.004 ? 'debt' : value < -0.004 ? 'credit' : 'zero'
  return (
    <span className={cn('inline-flex flex-col items-end leading-tight', className)}>
      <span className={cn('font-medium tabular', tone === 'debt' && 'text-danger', tone === 'credit' && 'text-success', tone === 'zero' && 'text-muted-foreground')}>
        {formatMoney(Math.abs(value))}
      </span>
      {withCaption && (
        <span className="text-[11px] text-muted-foreground">{tone === 'debt' ? 'borcumuz' : tone === 'credit' ? 'alacağımız' : 'kapalı'}</span>
      )}
    </span>
  )
}

/** Bakiye renklerinin anlamı. */
export function BalanceLegend({ className }: { className?: string }) {
  return (
    <p className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground', className)}>
      <span className="font-medium text-foreground">Bakiye:</span>
      <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-danger" /> kırmızı = tedarikçiye borcumuz</span>
      <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-success" /> yeşil = tedarikçiden alacağımız (fazla ödeme / avans)</span>
    </p>
  )
}
