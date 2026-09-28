import { Info, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { DateRangeFilter, type DateFilterValue } from '@/components/data/DateRangeFilter'
import { StatusBadge } from '@/components/data/badges'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DatePreset, IsoDate, StockKind } from '@/types'
import { daysUntil, kindLabels, useWarehouses } from '../stock-utils'

/** Mamul / malzeme ayrımı için küçük etiket. */
export function KindTag({ kind, className }: { kind: StockKind; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] shrink-0 items-center rounded px-1.5 text-[10px] font-medium tracking-wide uppercase',
        kind === 'product' ? 'bg-gold-soft text-gold' : 'bg-muted text-muted-foreground',
        className,
      )}
    >
      {kindLabels[kind]}
    </span>
  )
}

/** Bilgi ikonu + açıklama baloncuğu (başlıklarda "bu bir tahmindir" gibi notlar için). */
export function HintIcon({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {/* Sıralanabilir tablo başlığı zaten <button> olduğundan tetikleyici span'dir (iç içe düğme olmasın). */}
        <span
          role="img"
          tabIndex={0}
          className={cn('inline-flex cursor-help text-muted-foreground/70 hover:text-foreground', className)}
          aria-label="Açıklama"
          onClick={(e) => e.stopPropagation()}
        >
          <Info className="size-3.5" />
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 text-left leading-relaxed normal-case">{children}</TooltipContent>
    </Tooltip>
  )
}

/** SKT + kalan gün: geçmişse kırmızı "Süresi doldu", 30 gün ve altı turuncu. */
export function ExpiryCell({ date, days, compact }: { date: IsoDate | null; days?: number | null; compact?: boolean }) {
  if (!date) return <span className="text-muted-foreground">—</span>
  const left = days ?? daysUntil(date)
  const badge =
    left === null ? null : left < 0 ? (
      <StatusBadge tone="danger">Süresi doldu</StatusBadge>
    ) : left === 0 ? (
      <StatusBadge tone="danger">Bugün doluyor</StatusBadge>
    ) : left <= 30 ? (
      <StatusBadge tone="warning">{left} gün</StatusBadge>
    ) : (
      <span className="text-xs text-muted-foreground tabular">{left} gün</span>
    )
  return (
    <div className={cn('flex gap-x-2 gap-y-1', compact ? 'flex-wrap items-center' : 'flex-col items-start xl:flex-row xl:items-center')}>
      <span className="tabular">{formatDate(date)}</span>
      {badge}
    </div>
  )
}

/** Depo filtresi (Tüm depolar + aktif/pasif depolar). */
export function WarehouseSelect({ value, onChange, className, emptyLabel = 'Tüm depolar' }: {
  value: number | undefined; onChange: (value: string | null) => void; className?: string; emptyLabel?: string
}) {
  const warehouses = useWarehouses()
  return (
    <SelectField
      className={className}
      value={value ? String(value) : null}
      onChange={onChange}
      emptyLabel={emptyLabel}
      options={(warehouses.data ?? []).map((w) => ({ value: String(w.id), label: w.isActive ? w.name : `${w.name} (pasif)` }))}
    />
  )
}

const PERIOD_PRESETS: DatePreset[] = ['Today', 'ThisWeek', 'ThisMonth', 'LastMonth', 'Last30Days', 'ThisYear']
/** Tarih filtresi yokken DateRangeFilter'da hiçbir dönem seçili görünmesin diye, listede OLMAYAN bir dönem verilir. */
const NO_PERIOD: DateFilterValue = { preset: 'LastWeek' }

/** DateRangeFilter + "tüm tarihler" (filtresiz) durumu. */
export function PeriodFilter({ value, onChange, className }: {
  value: DateFilterValue | null; onChange: (value: DateFilterValue | null) => void; className?: string
}) {
  return (
    <div className={cn('flex max-w-full min-w-0 items-center gap-1.5', className)}>
      <DateRangeFilter value={value ?? NO_PERIOD} onChange={onChange} presets={PERIOD_PRESETS} className="min-w-0" />
      {value && (
        <Button variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label="Tarih filtresini kaldır" title="Tarih filtresini kaldır">
          <X />
        </Button>
      )}
    </div>
  )
}

/** Seçili filtreyi gösteren, tek tıkla kaldırılabilen etiket. */
export function FilterChip({ label, value, onClear, children }: { label: string; value: ReactNode; onClear: () => void; children?: ReactNode }) {
  return (
    <div className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border bg-card py-1 pr-1 pl-2.5 text-sm shadow-soft">
      <span className="shrink-0 text-muted-foreground">{label}:</span>
      <span className="min-w-0 truncate font-medium">{value}</span>
      {children}
      <Button variant="ghost" size="icon-xs" onClick={onClear} aria-label={`${label} filtresini kaldır`}>
        <X />
      </Button>
    </div>
  )
}
