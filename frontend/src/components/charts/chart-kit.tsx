import type { ReactNode } from 'react'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

/** Doğrulanmış grafik serisi renkleri (index.css → --chart-1..3). Varlığa göre sabit atanır, sıraya göre değil. */
export const SERIES = {
  gold: 'var(--chart-1)',
  blue: 'var(--chart-2)',
  aqua: 'var(--chart-3)',
} as const

export const CHANNEL_COLORS = { Retail: SERIES.blue, Wholesale: SERIES.gold } as const

export const axisProps = {
  stroke: 'var(--muted-foreground)',
  fontSize: 11,
  tickLine: false,
  axisLine: false,
} as const

export const gridProps = { stroke: 'var(--border)', strokeDasharray: '0', vertical: false } as const

/** "2026-09-14" → "14 Eyl", "2026-09" → "Eyl" */
export function formatChartDate(label: string, granularity: 'day' | 'month' = 'day') {
  if (granularity === 'month' || /^\d{4}-\d{2}$/.test(label)) {
    const [y, m] = label.split('-').map(Number)
    return new Date(y, m - 1, 1).toLocaleDateString('tr-TR', { month: 'short' })
  }
  const date = new Date(`${label}T00:00:00`)
  return date.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })
}

export function compactMoney(value: number) {
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `${formatNumber(value / 1_000_000, 1)} Mn`
  if (abs >= 1_000) return `${formatNumber(value / 1_000, 0)} B`
  return formatNumber(value, 0)
}

interface TooltipEntry {
  name?: string | number
  value?: number | string
  color?: string
  dataKey?: string | number
  payload?: Record<string, unknown>
}

interface ChartTooltipProps {
  active?: boolean
  payload?: TooltipEntry[]
  label?: string | number
  labelFormatter?: (label: string) => ReactNode
  valueFormatter?: (value: number, key: string) => string
  /** Tooltip altında gösterilecek ek satır (örn. toplam). */
  footer?: (payload: TooltipEntry[]) => ReactNode
}

/** Tema uyumlu tooltip: değerler metin renginde, seri kimliği yanında renkli bir işaretle. */
export function ChartTooltip({ active, payload, label, labelFormatter, valueFormatter = (v) => formatMoney(v), footer }: ChartTooltipProps) {
  if (!active || !payload?.length) return null
  return (
    <div className="min-w-44 rounded-lg border bg-popover px-3 py-2 text-xs shadow-lift">
      {label !== undefined && (
        <div className="mb-1.5 font-medium text-foreground">{labelFormatter ? labelFormatter(String(label)) : String(label)}</div>
      )}
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={String(entry.dataKey ?? entry.name)} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-sm" style={{ background: entry.color }} />
              {entry.name}
            </span>
            <span className="font-medium text-foreground tabular">
              {typeof entry.value === 'number' ? valueFormatter(entry.value, String(entry.dataKey)) : entry.value}
            </span>
          </div>
        ))}
      </div>
      {footer && <div className="mt-1.5 border-t pt-1.5">{footer(payload)}</div>}
    </div>
  )
}

/** Grafik üstü lejant: iki ve daha fazla seride her zaman gösterilir. */
export function ChartLegend({ items, className }: { items: { label: string; color: string; value?: ReactNode }[]; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground', className)}>
      {items.map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: item.color }} />
          {item.label}
          {item.value !== undefined && <span className="font-medium text-foreground tabular">{item.value}</span>}
        </span>
      ))}
    </div>
  )
}

export function dateLabel(granularity: 'day' | 'month') {
  return (label: string) => (granularity === 'month' ? formatChartDate(label, 'month') + ` ${label.slice(0, 4)}` : formatDate(label))
}
