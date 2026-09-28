import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FileDown, FileSpreadsheet, FileWarning, Info, Loader2, Play, Printer, RefreshCw, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { DateRangeFilter, type DateFilterValue } from '@/components/data/DateRangeFilter'
import { MiniStat, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton, TableSkeleton } from '@/components/data/states'
import { CustomerPicker, SupplierPicker, VariantPicker } from '@/components/forms/EntityPicker'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { channelLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { catalogApi, customersApi, keys, reportsApi, suppliersApi, variantsApi } from '@/services'
import type { DatePreset, ReportColumn, ReportDefinition, ReportQuery, ReportTable, SaleChannel } from '@/types'
import { ReportChart, ReportDataTable } from './report-components'
import { chartMeta, fallbackChartMeta, formatReportValue, highlightKeys, numericTypes, toNumber } from './report-meta'

const PRESETS: DatePreset[] = ['Today', 'ThisWeek', 'ThisMonth', 'LastMonth', 'Last30Days', 'ThisYear']
const VALID_PRESETS: DatePreset[] = ['Today', 'Yesterday', 'ThisWeek', 'LastWeek', 'ThisMonth', 'LastMonth', 'Last30Days', 'ThisYear', 'Custom']
type GroupBy = NonNullable<ReportQuery['groupBy']>
const groupByOptions: { value: GroupBy; label: string }[] = [
  { value: 'day', label: 'Günlük' },
  { value: 'week', label: 'Haftalık' },
  { value: 'month', label: 'Aylık' },
  { value: 'year', label: 'Yıllık' },
]

/** URL → uygulanan rapor sorgusu (yalnızca raporun desteklediği filtreler). */
function readQuery(params: URLSearchParams, filters: string[]): ReportQuery {
  const has = (f: string) => filters.includes(f)
  const num = (key: string) => {
    const v = Number(params.get(key))
    return Number.isFinite(v) && v > 0 ? v : undefined
  }
  const query: ReportQuery = {}
  if (has('date')) {
    const preset = params.get('preset') as DatePreset | null
    query.preset = preset && VALID_PRESETS.includes(preset) ? preset : 'ThisMonth'
    if (query.preset === 'Custom') {
      query.from = params.get('from') ?? undefined
      query.to = params.get('to') ?? undefined
    }
  }
  if (has('groupBy')) {
    const g = params.get('groupBy') as GroupBy | null
    if (g && groupByOptions.some((o) => o.value === g)) query.groupBy = g
  }
  if (has('channel')) {
    const c = params.get('channel') as SaleChannel | null
    if (c === 'Retail' || c === 'Wholesale') query.channel = c
  }
  if (has('category')) query.categoryId = num('categoryId')
  if (has('customer')) query.customerId = num('customerId')
  if (has('product')) query.productVariantId = num('productVariantId')
  if (has('supplier')) query.supplierId = num('supplierId')
  return query
}

function toParams(query: ReportQuery): URLSearchParams {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value))
  }
  return params
}

/** /reports/:key — raporun parametre tanımına göre filtreler, tablo, grafik ve dışa aktarım. */
export default function ReportPage() {
  const { key = '' } = useParams()
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const [labels, setLabels] = useState<FilterLabels>({})
  const definitions = useQuery({ queryKey: [keys.reports, 'definitions'], queryFn: reportsApi.list, staleTime: 10 * 60_000 })
  const definition = definitions.data?.find((d) => d.key === key)
  usePageTitle(definition?.title ?? 'Rapor')

  const filters = useMemo(() => definition?.filters ?? [], [definition])
  const paramsKey = params.toString()
  const applied = useMemo(() => readQuery(new URLSearchParams(paramsKey), filters), [paramsKey, filters])

  const report = useQuery({
    queryKey: [keys.reports, key, applied],
    queryFn: () => reportsApi.run(key, applied),
    enabled: !!definition,
    placeholderData: keepPreviousData,
  })

  if (definitions.isLoading) return <PageSkeleton />
  if (definitions.isError) {
    return (
      <div>
        <PageHeader title="Rapor" back={{ to: '/reports', label: 'Raporlar' }} />
        <div className="rounded-xl border bg-card shadow-soft">
          <ErrorState message={errorMessage(definitions.error)} onRetry={() => void definitions.refetch()} />
        </div>
      </div>
    )
  }
  if (!definition) {
    return (
      <div>
        <PageHeader title="Rapor bulunamadı" back={{ to: '/reports', label: 'Raporlar' }} />
        <div className="rounded-xl border bg-card shadow-soft">
          <EmptyState
            icon={FileWarning}
            title="Bu rapor yok ya da görüntüleme yetkiniz bulunmuyor."
            description="Rapor listesinden erişebildiğiniz raporları seçebilirsiniz."
          />
        </div>
      </div>
    )
  }

  const data = report.data?.key === key ? report.data : undefined
  const fetching = report.isFetching

  return (
    <div className="space-y-4">
      <PageHeader
        title={data?.title ?? definition.title}
        description={
          <>
            {definition.description}
            {data?.subtitle && <span className="mt-1 block font-medium text-foreground tabular">{data.subtitle}</span>}
          </>
        }
        back={{ to: '/reports', label: 'Raporlar' }}
        actions={<ExportActions reportKey={key} query={applied} disabled={!data || data.rows.length === 0} />}
      />

      <ReportFilters
        key={`${key}?${paramsKey}`}
        definition={definition}
        applied={applied}
        fetching={fetching}
        labels={labels}
        onLabelsChange={setLabels}
        onApply={(query) => {
          const next = toParams(query)
          // Aynı filtrelerle tekrar basılırsa rapor sunucudan yeniden çekilir.
          if (next.toString() === toParams(applied).toString()) void report.refetch()
          else setParams(next, { replace: true })
        }}
      />

      {report.isError && !data ? (
        <SectionCard>
          <ErrorState message={errorMessage(report.error)} onRetry={() => void report.refetch()} />
        </SectionCard>
      ) : !data ? (
        <ReportSkeleton />
      ) : (
        <>
          {report.isError && (
            <p role="alert" className="rounded-lg border border-danger/25 bg-danger-soft px-3 py-2 text-sm text-danger no-print">
              Rapor yenilenemedi: {errorMessage(report.error)} Aşağıda önceki sonuç gösteriliyor.
            </p>
          )}
          <ReportBody data={data} reportKey={key} showCostCharts={can(P.CostsView)} fetching={fetching} />
        </>
      )}
    </div>
  )
}

function ReportSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-[4.5rem] rounded-xl" />
        ))}
      </div>
      <SectionCard flush>
        <TableSkeleton rows={8} columns={6} />
      </SectionCard>
    </div>
  )
}

function ReportBody({ data, reportKey, showCostCharts, fetching }: { data: ReportTable; reportKey: string; showCostCharts: boolean; fetching: boolean }) {
  const meta = chartMeta[reportKey] ?? fallbackChartMeta
  const chart = data.chart ?? []
  const chartHasData = chart.some((p) => p.value !== 0 || (p.value2 ?? 0) !== 0)
  const showChart = chartHasData && (!meta.costBased || showCostCharts)
  const stats = pickStats(data, reportKey)
  const labelColumn = data.columns[0]?.key

  if (data.rows.length === 0) {
    return (
      <SectionCard>
        <EmptyState
          title="Seçili filtrelerle kayıt bulunamadı."
          description="Tarih aralığını genişletmeyi ya da filtreleri temizlemeyi deneyin."
        />
      </SectionCard>
    )
  }

  return (
    <div className={cn('space-y-4 transition-opacity', fetching && 'opacity-60')}>
      {stats.length > 0 && (
        <div className={cn('grid grid-cols-2 gap-3', stats.length >= 4 ? 'lg:grid-cols-4' : stats.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
          {stats.map((s) => (
            <MiniStat
              key={s.column.key}
              label={s.column.header}
              value={formatReportValue(s.value, s.column.type)}
              tone={(toNumber(s.value) ?? 0) < 0 ? 'danger' : undefined}
            />
          ))}
        </div>
      )}

      {showChart && (
        <SectionCard title="Grafik" description={meta.kind === 'category' && chart.length >= 10 ? 'İlk 10 kayıt' : undefined} className="print:break-inside-avoid">
          <ReportChart points={chart} meta={meta} />
        </SectionCard>
      )}

      <SectionCard
        title="Rapor tablosu"
        description={`${data.rows.length} satır${labelColumn ? ' · sütun başlığına tıklayarak sıralayın' : ''}`}
        flush
      >
        <ReportDataTable columns={data.columns} rows={data.rows} totals={data.totals} />
      </SectionCard>

      {data.notes && data.notes.length > 0 && (
        <ul className="space-y-1.5 rounded-xl border bg-surface/60 px-4 py-3 text-xs text-muted-foreground">
          {data.notes.map((note) => (
            <li key={note} className="flex gap-2">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              <span>{note}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Toplam satırından özet kartları: raporun öne çıkan toplamları (yoksa ilk sayısal toplamlar). */
function pickStats(data: ReportTable, reportKey: string): { column: ReportColumn; value: unknown }[] {
  if (!data.totals) return []
  const totals = data.totals
  const byKey = new Map(data.columns.map((c) => [c.key, c]))
  const preferred = (highlightKeys[reportKey] ?? []).filter((k) => byKey.has(k) && totals[k] !== undefined && totals[k] !== null)
  const keysToShow = preferred.length
    ? preferred
    : data.columns.filter((c) => numericTypes.includes(c.type) && totals[c.key] !== undefined && totals[c.key] !== null).map((c) => c.key).slice(0, 4)
  return keysToShow.map((k) => ({ column: byKey.get(k)!, value: totals[k] }))
}

// ---------------- Filtreler ----------------

interface FilterLabels {
  customer?: string | null
  product?: string | null
  supplier?: string | null
}

function ReportFilters({ definition, applied, fetching, labels, onLabelsChange: setLabels, onApply }: {
  definition: ReportDefinition
  applied: ReportQuery
  fetching: boolean
  labels: FilterLabels
  onLabelsChange: (update: (labels: FilterLabels) => FilterLabels) => void
  onApply: (query: ReportQuery) => void
}) {
  const has = (f: string) => definition.filters.includes(f)
  const [draft, setDraft] = useState<ReportQuery>(applied)
  const set = (patch: Partial<ReportQuery>) => setDraft((d) => ({ ...d, ...patch }))

  const categories = useQuery({ queryKey: [keys.categories], queryFn: catalogApi.categories, staleTime: 5 * 60_000, enabled: has('category') })
  // URL'den gelen seçimin adını göstermek için (sayfa yenilendiğinde).
  const customerName = useQuery({
    queryKey: [keys.customers, draft.customerId, 'name'],
    queryFn: () => customersApi.get(draft.customerId!),
    enabled: !!draft.customerId && !labels.customer,
    staleTime: 5 * 60_000,
  })
  const variantName = useQuery({
    queryKey: [keys.variants, draft.productVariantId, 'name'],
    queryFn: () => variantsApi.get(draft.productVariantId!),
    enabled: !!draft.productVariantId && !labels.product,
    staleTime: 5 * 60_000,
  })
  const supplierName = useQuery({
    queryKey: [keys.suppliers, draft.supplierId, 'name'],
    queryFn: () => suppliersApi.get(draft.supplierId!),
    enabled: !!draft.supplierId && !labels.supplier,
    staleTime: 5 * 60_000,
  })

  const dirty = toParams(draft).toString() !== toParams(applied).toString()
  const dateValue: DateFilterValue = { preset: draft.preset ?? 'ThisMonth', from: draft.from, to: draft.to }
  const hasAnyFilter = definition.filters.length > 0

  return (
    <div className="rounded-xl border bg-card p-3 shadow-soft no-print">
      <form
        className="flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center"
        onSubmit={(e) => {
          e.preventDefault()
          onApply(draft)
        }}
      >
        {has('date') && (
          <DateRangeFilter
            value={dateValue}
            presets={PRESETS}
            onChange={(v) => set({ preset: v.preset, from: v.preset === 'Custom' ? v.from : undefined, to: v.preset === 'Custom' ? v.to : undefined })}
          />
        )}
        {has('groupBy') && (
          <SelectField
            className="lg:w-40"
            value={draft.groupBy ?? null}
            onChange={(v) => set({ groupBy: (v ?? undefined) as GroupBy | undefined })}
            emptyLabel="Otomatik gruplama"
            options={groupByOptions}
          />
        )}
        {has('channel') && (
          <SelectField
            className="lg:w-40"
            value={draft.channel ?? null}
            onChange={(v) => set({ channel: (v ?? undefined) as SaleChannel | undefined })}
            emptyLabel="Tüm kanallar"
            options={(['Retail', 'Wholesale'] as const).map((c) => ({ value: c, label: channelLabels[c] }))}
          />
        )}
        {has('category') && (
          <SelectField
            className="lg:w-48"
            value={draft.categoryId ? String(draft.categoryId) : null}
            onChange={(v) => set({ categoryId: v ? Number(v) : undefined })}
            emptyLabel="Tüm kategoriler"
            options={(categories.data ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
          />
        )}
        {has('customer') && (
          <div className="flex gap-1 lg:w-60">
            <CustomerPicker
              value={draft.customerId ?? null}
              selectedLabel={labels.customer ?? customerName.data?.displayName ?? (draft.customerId ? `Müşteri #${draft.customerId}` : null)}
              placeholder="Tüm müşteriler"
              onChange={(c) => {
                set({ customerId: c?.id })
                setLabels((l) => ({ ...l, customer: c?.displayName ?? null }))
              }}
            />
            {draft.customerId && <ClearButton onClick={() => set({ customerId: undefined })} label="Müşteri filtresini kaldır" />}
          </div>
        )}
        {has('product') && (
          <div className="flex gap-1 lg:w-64">
            <VariantPicker
              value={draft.productVariantId ?? null}
              selectedLabel={labels.product ?? variantName.data?.displayName ?? (draft.productVariantId ? `Ürün #${draft.productVariantId}` : null)}
              placeholder="Tüm ürünler"
              onChange={(v) => {
                set({ productVariantId: v?.id })
                setLabels((l) => ({ ...l, product: v?.displayName ?? null }))
              }}
            />
            {draft.productVariantId && <ClearButton onClick={() => set({ productVariantId: undefined })} label="Ürün filtresini kaldır" />}
          </div>
        )}
        {has('supplier') && (
          <div className="flex gap-1 lg:w-60">
            <SupplierPicker
              value={draft.supplierId ?? null}
              selectedLabel={labels.supplier ?? supplierName.data?.companyName ?? (draft.supplierId ? `Tedarikçi #${draft.supplierId}` : null)}
              placeholder="Tüm tedarikçiler"
              onChange={(s) => {
                set({ supplierId: s?.id })
                setLabels((l) => ({ ...l, supplier: s?.companyName ?? null }))
              }}
            />
            {draft.supplierId && <ClearButton onClick={() => set({ supplierId: undefined })} label="Tedarikçi filtresini kaldır" />}
          </div>
        )}

        <div className="flex items-center gap-2 lg:ml-auto">
          {dirty && <span className="hidden text-xs text-warning xl:inline">Filtreler değişti</span>}
          <Button type="submit" variant={hasAnyFilter && !dirty ? 'outline' : 'default'} className="w-full lg:w-auto" disabled={fetching}>
            {fetching ? <Loader2 className="animate-spin" /> : hasAnyFilter && dirty ? <Play /> : <RefreshCw />}
            {hasAnyFilter ? 'Raporu getir' : 'Yenile'}
          </Button>
        </div>
      </form>
    </div>
  )
}

function ClearButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <Button type="button" variant="ghost" size="icon" onClick={onClick} aria-label={label} title={label} className="shrink-0">
      <X />
    </Button>
  )
}

// ---------------- Dışa aktarım ----------------

function ExportActions({ reportKey, query, disabled }: { reportKey: string; query: ReportQuery; disabled: boolean }) {
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null)
  const download = async (format: 'xlsx' | 'pdf') => {
    setBusy(format)
    try {
      await reportsApi.export(reportKey, query, format)
      toast.success(format === 'xlsx' ? 'Excel dosyası indirildi.' : 'PDF dosyası indirildi.')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="flex flex-wrap gap-2 no-print">
      <Button variant="outline" size="sm" disabled={disabled || busy !== null} onClick={() => void download('xlsx')}>
        {busy === 'xlsx' ? <Loader2 className="animate-spin" /> : <FileSpreadsheet />} Excel indir
      </Button>
      <Button variant="outline" size="sm" disabled={disabled || busy !== null} onClick={() => void download('pdf')}>
        {busy === 'pdf' ? <Loader2 className="animate-spin" /> : <FileDown />} PDF indir
      </Button>
      <Button variant="outline" size="sm" disabled={disabled} onClick={() => window.print()}>
        <Printer /> Yazdır
      </Button>
    </div>
  )
}
