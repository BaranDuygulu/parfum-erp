import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartLegend, ChartTooltip, SERIES, axisProps, compactMoney, gridProps } from '@/components/charts/chart-kit'
import { Button } from '@/components/ui/button'
import { useIsMobile } from '@/hooks'
import { formatMoney, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ReportChartPoint, ReportColumn } from '@/types'
import { formatReportValue, numericTypes, shortLabel, toNumber, type ChartMeta } from './report-meta'

const PAGE = 100

type Row = Record<string, unknown>

/** Rapor tablosu: sütun tipine göre biçim, sağa hizalı sayılar, istemci tarafı sıralama, toplam satırı (tfoot). */
export function ReportDataTable({ columns, rows, totals }: { columns: ReportColumn[]; rows: Row[]; totals: Row | null }) {
  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(null)
  const [limit, setLimit] = useState(PAGE)

  const sorted = useMemo(() => {
    if (!sort) return rows
    const column = columns.find((c) => c.key === sort.key)
    if (!column) return rows
    const numeric = numericTypes.includes(column.type)
    const copy = [...rows]
    copy.sort((a, b) => {
      const av = a[sort.key]
      const bv = b[sort.key]
      if (av === null || av === undefined || av === '') return 1
      if (bv === null || bv === undefined || bv === '') return -1
      const result = numeric ? (toNumber(av) ?? 0) - (toNumber(bv) ?? 0) : String(av).localeCompare(String(bv), 'tr', { numeric: true })
      return sort.desc ? -result : result
    })
    return copy
  }, [rows, columns, sort])

  const visible = sorted.slice(0, limit)
  const toggleSort = (key: string) =>
    setSort((s) => (s?.key !== key ? { key, desc: numericTypes.includes(columns.find((c) => c.key === key)?.type ?? 'Text') } : s.desc ? { key, desc: false } : null))

  return (
    <>
      <div className="overflow-x-auto scrollbar-thin print:overflow-visible">
        <table className="w-full text-sm">
          <thead className="bg-surface/70">
            <tr className="border-b">
              {columns.map((c, i) => {
                const numeric = numericTypes.includes(c.type)
                const active = sort?.key === c.key
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={cn(
                      'h-10 px-3 text-xs font-medium whitespace-nowrap text-muted-foreground first:pl-4 last:pr-4',
                      numeric ? 'text-right' : 'text-left',
                      i === 0 && 'sticky left-0 z-[1] bg-surface print:static',
                    )}
                    aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(c.key)}
                      className={cn('inline-flex items-center gap-1 hover:text-foreground print:pointer-events-none', active && 'text-foreground', numeric && 'flex-row-reverse')}
                    >
                      {c.header}
                      {active ? (
                        sort.desc ? <ArrowDown className="size-3.5 print:hidden" /> : <ArrowUp className="size-3.5 print:hidden" />
                      ) : (
                        <ArrowUpDown className="size-3 opacity-40 print:hidden" />
                      )}
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, r) => (
              <tr key={r} className="border-b transition-colors last:border-0 hover:bg-muted/50">
                {columns.map((c, i) => (
                  <Cell key={c.key} column={c} value={row[c.key]} sticky={i === 0} />
                ))}
              </tr>
            ))}
          </tbody>
          {totals && (
            <tfoot className="border-t-2 bg-surface/70 font-semibold">
              <tr>
                {columns.map((c, i) => {
                  const value = totals[c.key]
                  const numeric = numericTypes.includes(c.type)
                  const text = value === undefined || value === null ? '' : numeric ? formatReportValue(value, c.type) : String(value)
                  const n = numeric ? toNumber(value) : null
                  return (
                    <td
                      key={c.key}
                      className={cn(
                        'px-3 py-3 whitespace-nowrap first:pl-4 last:pr-4',
                        numeric ? 'text-right tabular' : 'text-left',
                        i === 0 && 'sticky left-0 z-[1] bg-surface print:static',
                        n !== null && n < 0 && (c.type === 'Money' || c.type === 'Percent') && 'text-danger',
                      )}
                    >
                      {text}
                    </td>
                  )
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {sorted.length > limit && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground no-print">
          <span className="tabular">
            {formatNumber(visible.length)} / {formatNumber(sorted.length)} satır gösteriliyor
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + 200)}>
              200 satır daha
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setLimit(sorted.length)}>
              Tümünü göster
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

function Cell({ column, value, sticky }: { column: ReportColumn; value: unknown; sticky: boolean }) {
  const numeric = numericTypes.includes(column.type)
  const text = formatReportValue(value, column.type)
  const n = numeric ? toNumber(value) : null
  const negative = n !== null && n < 0 && (column.type === 'Money' || column.type === 'Percent')
  return (
    <td
      className={cn(
        'px-3 py-2.5 first:pl-4 last:pr-4',
        numeric || column.type === 'Date' || column.type === 'DateTime' ? 'whitespace-nowrap' : 'max-w-[18rem] min-w-[6rem] truncate',
        numeric && 'text-right tabular',
        sticky && 'sticky left-0 z-[1] bg-card font-medium print:static',
        text === '—' && 'text-muted-foreground',
        negative && 'text-danger',
      )}
      title={!numeric && text.length > 28 ? text : undefined}
    >
      {text}
    </td>
  )
}

/** Raporun döndürdüğü grafik serisi için tek eksenli grafik (iki seri aynı birimde). */
export function ReportChart({ points, meta }: { points: ReportChartPoint[]; meta: ChartMeta }) {
  const isMobile = useIsMobile()
  const hasValue2 = !!meta.value2 && points.some((p) => p.value2 !== null && p.value2 !== undefined)
  const format = (v: number) => (meta.format === 'money' ? formatMoney(v) : formatNumber(v))
  const tick = (v: number) => (meta.format === 'money' ? compactMoney(v) : formatNumber(v, 0))
  const legend = [
    { label: meta.value, color: SERIES.blue },
    ...(hasValue2 ? [{ label: meta.value2!, color: SERIES.aqua }] : []),
  ]

  if (meta.kind === 'time') {
    return (
      <div>
        <ChartLegend className="mb-3" items={legend} />
        <div className="h-64 sm:h-72">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="label" {...axisProps} tickFormatter={(v: string) => shortLabel(v, 10)} minTickGap={16} />
              <YAxis {...axisProps} tickFormatter={tick} width={56} />
              <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltip valueFormatter={format} />} />
              <Bar dataKey="value" name={meta.value} fill={SERIES.blue} radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false} />
              {hasValue2 && (
                <Line
                  type="monotone"
                  dataKey="value2"
                  name={meta.value2}
                  stroke={SERIES.aqua}
                  strokeWidth={2}
                  dot={points.length <= 12 ? { r: 3, strokeWidth: 2, stroke: 'var(--card)', fill: SERIES.aqua } : false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    )
  }

  const rowHeight = hasValue2 ? 44 : 30
  const height = Math.max(180, points.length * rowHeight + 36)
  return (
    <div>
      <ChartLegend className="mb-3" items={legend} />
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }} barCategoryGap="24%">
            <CartesianGrid {...gridProps} horizontal={false} vertical />
            <XAxis type="number" {...axisProps} tickFormatter={tick} />
            <YAxis
              type="category"
              dataKey="label"
              {...axisProps}
              width={isMobile ? 96 : 168}
              tickFormatter={(v: string) => shortLabel(v, isMobile ? 13 : 24)}
              interval={0}
            />
            <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltip valueFormatter={format} />} />
            <Bar dataKey="value" name={meta.value} fill={SERIES.blue} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />
            {hasValue2 && <Bar dataKey="value2" name={meta.value2} fill={SERIES.aqua} radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} />}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
