import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { formatSignedPercent } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Alış fiyatı değişimi rozeti: artış maliyet açısından kötü (kırmızı), düşüş iyi (yeşil). */
export function PriceChange({ value, title, className }: { value: number | null | undefined; title?: string; className?: string }) {
  if (value === null || value === undefined) return <span className="text-muted-foreground">—</span>
  const flat = Math.abs(value) < 0.05
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium tabular',
        flat ? 'bg-muted text-muted-foreground' : value > 0 ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success',
        className,
      )}
    >
      <Icon className="size-3.5" />
      {formatSignedPercent(value)}
    </span>
  )
}
