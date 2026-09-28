import { CalendarRange } from 'lucide-react'
import { useState } from 'react'
import { tr } from 'date-fns/locale'
import type { DateRange as DayRange } from 'react-day-picker'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatDate, toIsoDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DatePreset } from '@/types'

export interface DateFilterValue {
  preset: DatePreset
  from?: string
  to?: string
}

export const presetLabels: Partial<Record<DatePreset, string>> = {
  Today: 'Bugün',
  Yesterday: 'Dün',
  ThisWeek: 'Bu hafta',
  ThisMonth: 'Bu ay',
  LastMonth: 'Geçen ay',
  Last30Days: 'Son 30 gün',
  ThisYear: 'Bu yıl',
}

const defaultPresets: DatePreset[] = ['Today', 'Yesterday', 'ThisWeek', 'ThisMonth', 'ThisYear']

/** Tarih filtresi: hazır dönemler + özel tarih aralığı. */
export function DateRangeFilter({
  value, onChange, presets = defaultPresets, className,
}: { value: DateFilterValue; onChange: (value: DateFilterValue) => void; presets?: DatePreset[]; className?: string }) {
  const [open, setOpen] = useState(false)
  const [range, setRange] = useState<DayRange | undefined>(
    value.from && value.to ? { from: new Date(`${value.from}T00:00:00`), to: new Date(`${value.to}T00:00:00`) } : undefined,
  )
  const customLabel = value.preset === 'Custom' && value.from && value.to ? `${formatDate(value.from)} – ${formatDate(value.to)}` : 'Özel tarih'

  return (
    <div className={cn('flex max-w-full items-center gap-2 overflow-x-auto no-scrollbar', className)}>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={value.preset === 'Custom' ? '' : value.preset}
        onValueChange={(v) => v && onChange({ preset: v as DatePreset })}
        className="bg-card"
      >
        {presets.map((p) => (
          <ToggleGroupItem key={p} value={p} className="px-3 whitespace-nowrap data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
            {presetLabels[p]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant={value.preset === 'Custom' ? 'default' : 'outline'} size="sm" className="shrink-0">
            <CalendarRange /> {customLabel}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-auto p-0">
          <Calendar mode="range" locale={tr} numberOfMonths={2} selected={range} onSelect={setRange} defaultMonth={range?.from} />
          <div className="flex justify-end gap-2 border-t p-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Vazgeç</Button>
            <Button
              size="sm"
              disabled={!range?.from}
              onClick={() => {
                const from = range!.from!
                const to = range!.to ?? from
                onChange({ preset: 'Custom', from: toIsoDate(from), to: toIsoDate(to) })
                setOpen(false)
              }}
            >
              Uygula
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
