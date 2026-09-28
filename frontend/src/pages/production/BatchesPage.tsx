import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Layers, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, productionApi } from '@/services'
import type { BatchListItem } from '@/types'
import { ClearableDateFilter, ExpiryText } from './components/shared'
import { parseDateParam, resolveDateRange, serializeDateFilter, useProductionSettings, useVariant } from './lib'

/** Üretim partileri (PRF-YYYY-NNNNN): her tamamlanan üretim bir parti oluşturur; satışlar partiye kadar izlenebilir. */
export default function BatchesPage() {
  usePageTitle('Partiler')
  const navigate = useNavigate()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const { expiryWarningDays } = useProductionSettings()
  const list = useListParams()
  const variantId = list.getNumber('variantId')
  const dateFilter = parseDateParam(list.get('date'))
  const range = resolveDateRange(dateFilter)
  const query = { ...list.query, productVariantId: variantId, from: range.from, to: range.to }

  const batches = useQuery({
    queryKey: [keys.production, 'batches', query],
    queryFn: () => productionApi.batches(query),
    placeholderData: keepPreviousData,
  })
  const variant = useVariant(variantId)
  const filtered = !!(list.search || variantId || dateFilter)

  const columns: DataColumn<BatchListItem>[] = [
    {
      key: 'batchNo',
      header: 'Parti no',
      mobile: 'title',
      cell: (b) => (
        <div className="min-w-0">
          <div className="font-mono font-medium tracking-tight tabular">{b.batchNo}</div>
          <div className="text-xs text-muted-foreground">Reçete v{b.recipeVersionNo}</div>
        </div>
      ),
    },
    {
      key: 'product',
      header: 'Ürün',
      mobile: 'subtitle',
      cell: (b) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{b.productName}</div>
          <div className="truncate text-xs text-muted-foreground">{b.sku}</div>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Üretilen',
      align: 'right',
      cell: (b) => (
        <span className="whitespace-nowrap tabular">
          {formatNumber(b.quantity)} adet
          {b.wasteQuantity > 0 && <span className="block text-[11px] text-warning">fire {formatNumber(b.wasteQuantity)}</span>}
        </span>
      ),
    },
    {
      key: 'remaining',
      header: 'Stokta kalan',
      align: 'right',
      mobile: 'value',
      label: 'Kalan',
      cell: (b) => (
        <span className={cn('font-medium whitespace-nowrap tabular', b.remainingInStock <= 0 && 'font-normal text-muted-foreground')}>
          {b.remainingInStock <= 0 ? 'Tükendi' : `${formatNumber(b.remainingInStock)} adet`}
        </span>
      ),
    },
    {
      key: 'productionDate',
      header: 'Üretim tarihi',
      label: 'Üretim',
      cell: (b) => (
        <span className="whitespace-nowrap tabular">
          {formatDate(b.productionDate)}
          {b.producedBy && <span className="block text-[11px] text-muted-foreground">{b.producedBy}</span>}
        </span>
      ),
    },
    {
      key: 'expiry',
      header: 'SKT',
      label: 'SKT',
      hideBelow: 'md',
      cell: (b) => <ExpiryText date={b.expiryDate} warningDays={expiryWarningDays} compact={b.remainingInStock <= 0} />,
    },
    ...(showCost
      ? [{
          key: 'unitCost',
          header: 'Birim maliyet',
          align: 'right' as const,
          hideBelow: 'lg' as const,
          mobile: 'hidden' as const,
          cell: (b: BatchListItem) => <span className="whitespace-nowrap tabular">{formatMoney(b.unitCost)}</span>,
        }]
      : []),
    {
      key: 'order',
      header: 'Üretim emri',
      hideBelow: 'xl',
      mobile: 'hidden',
      cell: (b) => (
        <Link
          to={`/production/orders/${b.productionOrderId}`}
          onClick={(e) => e.stopPropagation()}
          className="whitespace-nowrap text-muted-foreground tabular underline-offset-4 hover:text-foreground hover:underline"
        >
          {b.orderNo}
        </Link>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="Partiler"
        description="Her tamamlanan üretim bir parti numarası alır. Partiye tıklayarak kullanılan malzeme lotlarını ve partiden yapılan satışları görün (geri çağırma izlenebilirliği)."
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Parti no, ürün veya emir no…" />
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
        <ClearableDateFilter
          value={dateFilter}
          presets={['ThisWeek', 'ThisMonth', 'LastMonth', 'ThisYear']}
          onChange={(v) => list.setFilter('date', serializeDateFilter(v))}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={batches.data?.items}
        getRowId={(b) => b.id}
        loading={batches.isLoading || batches.isFetching}
        error={batches.error}
        onRetry={() => void batches.refetch()}
        onRowClick={(b) => navigate(`/production/batches/${b.id}`)}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: batches.data?.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: Layers,
          title: filtered ? 'Filtreye uyan parti bulunamadı.' : 'Henüz üretim partisi yok.',
          description: filtered
            ? 'Filtreleri değiştirip yeniden deneyin.'
            : 'Bir üretim emri tamamlandığında PRF-YYYY-NNNNN biçiminde parti numarası verilir ve burada listelenir.',
          action: !filtered && can(P.ProductionView) ? (
            <Button asChild size="sm" variant="outline">
              <Link to="/production/orders">Üretim emirleri</Link>
            </Button>
          ) : undefined,
        }}
      />
    </div>
  )
}
