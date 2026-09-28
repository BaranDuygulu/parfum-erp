import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Factory, History, ListChecks, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { LabelBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber, formatSignedPercent } from '@/lib/format'
import { productionStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, productionApi } from '@/services'
import type { DatePreset, PagedResult, ProductionOrderListItem, ProductionOrderQuery, ProductionOrderStatus } from '@/types'
import { NewProductionDialog } from './components/NewProductionDialog'
import { ClearableDateFilter } from './components/shared'
import { MODE_STATUSES, parseDateParam, resolveDateRange, serializeDateFilter, useVariant } from './lib'

type Mode = 'orders' | 'history'

/** Backend tek durumla süzebildiği için "tümü" görünümünde her durumdan en fazla bu kadar kayıt birleştirilir. */
const MERGE_LIMIT = 200

const copy: Record<Mode, { title: string; description: string; statusAll: string; empty: string; emptyDescription: string }> = {
  orders: {
    title: 'Üretim emirleri',
    description: 'Planlanan ve üretimdeki emirler. Tamamlanınca malzemeler stoktan düşülür, parti numarası verilir ve ürün stoğa girer.',
    statusAll: 'Planlanan + üretimde',
    empty: 'Açık üretim emri yok.',
    emptyDescription: 'Yeni bir üretim başlatın; reçeteden malzeme ihtiyacı ve stok yeterliliği anında hesaplanır.',
  },
  history: {
    title: 'Üretim geçmişi',
    description: 'Tamamlanan ve iptal edilen üretim emirleri; oluşan parti ve gerçek birim maliyetleriyle.',
    statusAll: 'Tamamlanan + iptal',
    empty: 'Henüz tamamlanan üretim yok.',
    emptyDescription: 'Tamamlanan üretim emirleri, oluşan parti numarasıyla burada listelenir.',
  },
}

const datePresets: Record<Mode, DatePreset[]> = {
  orders: ['Today', 'ThisWeek', 'ThisMonth', 'ThisYear'],
  history: ['ThisWeek', 'ThisMonth', 'LastMonth', 'ThisYear'],
}

interface MergedOrders { items: ProductionOrderListItem[]; truncated: boolean }

export default function ProductionOrdersPage({ mode = 'orders' }: { mode?: Mode }) {
  const text = copy[mode]
  usePageTitle(text.title)
  const navigate = useNavigate()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const canManage = can(P.ProductionManage)
  const list = useListParams()

  const statuses = MODE_STATUSES[mode]
  const statusParam = list.get('status') as ProductionOrderStatus | undefined
  const status = statusParam && statuses.includes(statusParam) ? statusParam : undefined
  const variantId = list.getNumber('variantId')
  const dateFilter = parseDateParam(list.get('date'))
  const range = resolveDateRange(dateFilter)
  const filters: ProductionOrderQuery = { search: list.query.search, productVariantId: variantId, from: range.from, to: range.to }

  // Tek durum seçiliyse sunucu tarafı sayfalama; seçili değilse iki durum birleştirilip ekranda sayfalanır.
  const single = useQuery({
    queryKey: [keys.production, 'orders', { ...filters, status, page: list.page, pageSize: list.pageSize }],
    queryFn: () => productionApi.orders({ ...filters, status, page: list.page, pageSize: list.pageSize }),
    enabled: !!status,
    placeholderData: keepPreviousData,
  })
  const merged = useQuery({
    queryKey: [keys.production, 'orders', 'merged', mode, filters],
    queryFn: async (): Promise<MergedOrders> => {
      const pages: PagedResult<ProductionOrderListItem>[] = await Promise.all(
        statuses.map((s) => productionApi.orders({ ...filters, status: s, page: 1, pageSize: MERGE_LIMIT })),
      )
      const items = pages.flatMap((p) => p.items).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
      return { items, truncated: pages.some((p) => p.totalCount > p.items.length) }
    },
    enabled: !status,
    placeholderData: keepPreviousData,
  })

  const active = status ? single : merged
  const rows = status ? single.data?.items : merged.data?.items.slice((list.page - 1) * list.pageSize, list.page * list.pageSize)
  const total = status ? single.data?.totalCount ?? 0 : merged.data?.items.length ?? 0

  // Seçili ürünün adı (URL'den gelindiğinde seçicide göstermek için).
  const variant = useVariant(variantId)

  // "/production/orders?new=<varyantId>" → yeni üretim diyaloğu o ürün seçili açılır; parametre URL'den temizlenir.
  // "?new=1" hızlı oluştur menüsünde "formu aç" bayrağıdır; 1 numaralı ürün için ön seçim "?new=1&variantId=1" ile yapılır.
  const [searchParams, setSearchParams] = useSearchParams()
  const [dialog, setDialog] = useState<{ open: boolean; variantId: number | null }>({ open: false, variantId: null })
  const newParam = searchParams.get('new')
  const newVariantParam = searchParams.get('variantId')
  const newRequest = newParam === null ? null : `${newParam}|${newVariantParam ?? ''}`
  const [handledRequest, setHandledRequest] = useState<string | null>(null)
  if (newRequest !== handledRequest) {
    // Render sırasında bir kez işlenir (efektte setState yerine React'in önerdiği "önceki değeri sakla" kalıbı).
    setHandledRequest(newRequest)
    if (newRequest !== null && canManage) setDialog({ open: true, variantId: presetVariant(newParam!, newVariantParam) })
  }
  useEffect(() => {
    if (newParam === null) return
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('new')
        next.delete('variantId')
        return next
      },
      { replace: true },
    )
  }, [newParam, setSearchParams])

  const openNew = () => setDialog({ open: true, variantId: null })
  const filtered = !!(list.search || status || variantId || dateFilter)

  const columns: DataColumn<ProductionOrderListItem>[] = [
    {
      key: 'orderNo',
      header: 'Emir no',
      mobile: 'title',
      cell: (o) => (
        <div className="min-w-0">
          <div className="font-medium tabular">{o.orderNo}</div>
          <div className="text-xs text-muted-foreground">Reçete v{o.recipeVersionNo}</div>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Ürün',
      mobile: 'subtitle',
      cell: (o) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{o.productName}</div>
          <div className="truncate text-xs text-muted-foreground">{o.sku}</div>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: mode === 'orders' ? 'Planlanan' : 'Planlanan / üretilen',
      label: 'Adet',
      align: 'right',
      cell: (o) => (
        <span className="whitespace-nowrap tabular">
          {formatNumber(o.plannedQuantity)}
          {o.producedQuantity !== null && (
            <span className={cn('text-muted-foreground', o.producedQuantity < o.plannedQuantity && 'text-warning')}>
              {' / '}
              {formatNumber(o.producedQuantity)}
            </span>
          )}
          <span className="text-muted-foreground"> adet</span>
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Durum',
      mobile: 'value',
      cell: (o) => <LabelBadge value={o.status} map={productionStatusLabels} />,
    },
    {
      key: 'date',
      header: mode === 'orders' ? 'Planlanan tarih' : 'Tarih',
      label: 'Tarih',
      cell: (o) => (
        <div className="whitespace-nowrap tabular">
          <div>{formatDate(mode === 'history' && o.completedAt ? o.completedAt : o.plannedDate)}</div>
          {mode === 'history' && o.completedAt && <div className="text-xs text-muted-foreground">plan {formatDate(o.plannedDate)}</div>}
        </div>
      ),
    },
    {
      key: 'batch',
      header: 'Parti',
      hideBelow: mode === 'orders' ? 'xl' : 'lg',
      mobile: mode === 'orders' ? 'hidden' : 'meta',
      cell: (o) =>
        o.batchId && o.batchNo ? (
          <Link
            to={`/production/batches/${o.batchId}`}
            onClick={(e) => e.stopPropagation()}
            className="font-medium whitespace-nowrap text-foreground tabular underline-offset-4 hover:underline"
          >
            {o.batchNo}
          </Link>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Birim maliyet',
          label: mode === 'orders' ? 'Tahmini maliyet' : 'Birim maliyet',
          align: 'right' as const,
          hideBelow: 'lg' as const,
          cell: (o: ProductionOrderListItem) => <UnitCostCell estimated={o.estimatedUnitCost} actual={o.actualUnitCost} />,
        }]
      : []),
    {
      key: 'createdBy',
      header: 'Oluşturan',
      hideBelow: 'xl',
      mobile: 'hidden',
      cell: (o) => (
        <div className="min-w-0">
          <div className="truncate text-sm">{o.createdBy ?? '—'}</div>
          <div className="text-xs text-muted-foreground tabular">{formatDate(o.createdAt)}</div>
        </div>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title={text.title}
        description={text.description}
        actions={
          <>
            <Button variant="outline" asChild>
              {mode === 'orders' ? (
                <Link to="/production/history">
                  <History /> Geçmiş
                </Link>
              ) : (
                <Link to="/production/orders">
                  <ListChecks /> Açık emirler
                </Link>
              )}
            </Button>
            {canManage && (
              <Button onClick={openNew}>
                <Plus /> Yeni üretim
              </Button>
            )}
          </>
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Emir no, ürün veya parti no…" />
        <SelectField
          className="sm:w-48"
          value={status ?? null}
          onChange={(v) => list.setFilter('status', v)}
          emptyLabel={text.statusAll}
          options={statuses.map((s) => ({ value: s, label: productionStatusLabels[s][0] }))}
        />
        <div className="flex items-center gap-1 sm:w-72">
          <VariantPicker
            className="min-w-0 flex-1"
            value={variantId ?? null}
            selectedLabel={variant.data?.displayName ?? null}
            placeholder="Tüm ürünler"
            onChange={(v) => list.setFilter('variantId', v?.id ?? null)}
          />
          {variantId && (
            <Button variant="ghost" size="icon-sm" onClick={() => list.setFilter('variantId', null)} aria-label="Ürün filtresini kaldır" title="Ürün filtresini kaldır">
              <X />
            </Button>
          )}
        </div>
        <ClearableDateFilter value={dateFilter} presets={datePresets[mode]} onChange={(v) => list.setFilter('date', serializeDateFilter(v))} />
      </FilterBar>

      {!status && merged.data?.truncated && (
        <p className="mb-3 text-xs text-muted-foreground">
          Her durumdan en yeni {MERGE_LIMIT} kayıt gösteriliyor. Daha eskileri için durum seçin ya da tarih aralığını daraltın.
        </p>
      )}

      <DataTable
        columns={columns}
        data={rows}
        getRowId={(o) => o.id}
        loading={active.isLoading || active.isFetching}
        error={active.error}
        onRetry={() => void active.refetch()}
        onRowClick={(o) => navigate(`/production/orders/${o.id}`)}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: Factory,
          title: filtered ? 'Filtreye uyan üretim emri bulunamadı.' : text.empty,
          description: filtered ? 'Filtreleri değiştirip yeniden deneyin.' : text.emptyDescription,
          action:
            canManage && !filtered ? (
              <Button size="sm" onClick={openNew}>
                <Plus /> Yeni üretim
              </Button>
            ) : undefined,
        }}
      />

      {canManage && (
        <NewProductionDialog
          open={dialog.open}
          initialVariantId={dialog.variantId}
          onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        />
      )}
    </div>
  )
}

function presetVariant(newParam: string, variantParam: string | null): number | null {
  const explicit = Number(variantParam)
  if (Number.isInteger(explicit) && explicit > 0) return explicit
  const fromNew = Number(newParam)
  return Number.isInteger(fromNew) && fromNew > 1 ? fromNew : null
}

/** Tahmini ve (tamamlandıysa) gerçek birim maliyet; sapma yönüne göre renk. */
function UnitCostCell({ estimated, actual }: { estimated: number | null; actual: number | null }) {
  if (actual === null) {
    return (
      <span className="whitespace-nowrap tabular">
        {formatMoney(estimated)}
        {estimated !== null && <span className="block text-[11px] text-muted-foreground">tahmini</span>}
      </span>
    )
  }
  const diff = estimated ? ((actual - estimated) / estimated) * 100 : null
  return (
    <span className="whitespace-nowrap tabular">
      <span className="font-medium">{formatMoney(actual)}</span>
      <span className="block text-[11px] text-muted-foreground">
        tahmini {formatMoney(estimated)}
        {diff !== null && Math.abs(diff) >= 0.05 && (
          <span className={cn('ml-1', diff > 0 ? 'text-danger' : 'text-success')}>{formatSignedPercent(diff, 1)}</span>
        )}
      </span>
    </span>
  )
}
