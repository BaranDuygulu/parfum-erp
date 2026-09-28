import { startOfMonth } from 'date-fns'
import { DatePicker, SelectField } from '@/components/forms/fields'
import { toIsoDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { periodLabels, periodOrder, type PeriodKey } from './period'

interface PeriodFilterProps {
  period: PeriodKey
  customFrom?: string
  customTo?: string
  onChange: (period: PeriodKey, from?: string, to?: string) => void
  /** Gösterilecek dönemler (varsayılan: tümü). */
  options?: PeriodKey[]
  className?: string
}

/** Dönem seçici: hazır dönemler + "Özel aralık" (başlangıç / bitiş tarihi). Mobilde alt alta, geniş ekranda yan yana. */
export function PeriodFilter({ period, customFrom, customTo, onChange, options = periodOrder, className }: PeriodFilterProps) {
  return (
    <div className={cn('flex flex-col gap-2 sm:flex-row sm:items-center', className)}>
      <SelectField
        className="sm:w-40"
        value={period}
        onChange={(v) => {
          const next = (v ?? 'all') as PeriodKey
          if (next === 'Custom') onChange('Custom', customFrom ?? toIsoDate(startOfMonth(new Date())), customTo ?? toIsoDate(new Date()))
          else onChange(next)
        }}
        options={options.map((p) => ({ value: p, label: periodLabels[p] }))}
      />
      {period === 'Custom' && (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <DatePicker
            className="sm:w-36"
            value={customFrom ?? null}
            placeholder="Başlangıç"
            onChange={(v) => onChange('Custom', v ?? undefined, customTo && v && v > customTo ? v : customTo)}
          />
          <DatePicker
            className="sm:w-36"
            value={customTo ?? null}
            placeholder="Bitiş"
            onChange={(v) => onChange('Custom', customFrom && v && v < customFrom ? v : customFrom, v ?? undefined)}
          />
        </div>
      )}
    </div>
  )
}
