import { X } from 'lucide-react'
import { DateRangeFilter, type DateFilterValue } from '@/components/data/DateRangeFilter'
import { CustomerPicker } from '@/components/forms/EntityPicker'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { CustomerType, DatePreset } from '@/types'
import type { PeriodValue } from './list-params'

const listPresets: DatePreset[] = ['Today', 'ThisWeek', 'ThisMonth', 'LastMonth', 'ThisYear']

// "Tüm zamanlar" seçiliyken DateRangeFilter'da hiçbir hazır dönem vurgulanmasın diye listede olmayan bir değer verilir.
const NO_PRESET = '' as DatePreset

/** "Tümü" (tüm zamanlar) seçeneği eklenmiş dönem filtresi. */
export function PeriodFilter({ value, onChange, className }: { value: PeriodValue; onChange: (value: PeriodValue) => void; className?: string }) {
  const isAll = value.preset === 'All'
  const filterValue: DateFilterValue = isAll ? { preset: NO_PRESET } : { preset: value.preset as DatePreset, from: value.from, to: value.to }
  return (
    <div className={cn('flex min-w-0 max-w-full items-center gap-2', className)}>
      <Button
        type="button"
        size="sm"
        variant={isAll ? 'default' : 'outline'}
        className="shrink-0"
        aria-pressed={isAll}
        onClick={() => onChange({ preset: 'All' })}
      >
        Tümü
      </Button>
      <DateRangeFilter
        className="min-w-0"
        presets={listPresets}
        value={filterValue}
        onChange={(v) => onChange({ preset: v.preset, from: v.from, to: v.to })}
      />
    </div>
  )
}

/** URL'de customerId + customerName olarak tutulan müşteri filtresi. */
export function CustomerFilter({
  customerId, customerName, type, onChange, className,
}: {
  customerId: number | undefined
  customerName: string | undefined
  type?: CustomerType
  onChange: (customer: { id: number; name: string } | null) => void
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 items-center gap-1 sm:w-64', className)}>
      <CustomerPicker
        type={type}
        value={customerId ?? null}
        selectedLabel={customerName ?? (customerId ? `Müşteri #${customerId}` : null)}
        placeholder="Tüm müşteriler"
        onChange={(c) => onChange(c ? { id: c.id, name: c.displayName } : null)}
      />
      {customerId && (
        <Button type="button" variant="ghost" size="icon-sm" className="shrink-0" aria-label="Müşteri filtresini kaldır" onClick={() => onChange(null)}>
          <X />
        </Button>
      )}
    </div>
  )
}
