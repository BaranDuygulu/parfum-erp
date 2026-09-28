import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Banknote, Building2, CircleDollarSign, Plus, Receipt, ShoppingBag, Store, TrendingUp, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { LabelBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, KpiCard, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { saleStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, salesApi } from '@/services'
import type { SaleChannel, SaleListItem, SaleQuery, SalesSummary, SaleStatus } from '@/types'
import { CustomerFilter, PeriodFilter } from './components/ListFilters'
import { periodLabel, usePeriodParam, useSetFilters } from './components/list-params'

type PaymentStatus = NonNullable<SaleQuery['paymentStatus']>

const paymentStatusOptions: { value: PaymentStatus; label: string }[] = [
  { value: 'paid', label: 'Ödemesi tamamlanan' },
  { value: 'open', label: 'Açık bakiyeli' },
  { value: 'overdue', label: 'Vadesi geçmiş' },
]

const statusOptions = (Object.keys(saleStatusLabels) as SaleStatus[]).map((s) => ({ value: s, label: saleStatusLabels[s][0] }))

/** Perakende (/sales/retail) ve toptan (/sales/wholesale) satış belgeleri listesi. */
export default function SalesListPage({ channel }: { channel: SaleChannel }) {
  const retail = channel === 'Retail'
  const title = retail ? 'Perakende satışlar' : 'Toptan satışlar'
  usePageTitle(title)
  const navigate = useNavigate()
  const { can } = useAuth()
  const list = useListParams({ sortBy: 'saleDate', desc: true })
  const period = usePeriodParam('ThisMonth')
  const setFilters = useSetFilters()

  const status = list.get('status') as SaleStatus | undefined
  const paymentStatus = list.get('paymentStatus') as PaymentStatus | undefined
  const customerId = list.getNumber('customerId')
  const customerName = list.get('customerName')
  const showCost = can(P.CostsView)

  const query: SaleQuery = { ...list.query, channel, status, paymentStatus, customerId, from: period.range.from, to: period.range.to }
  const sales = useQuery({ queryKey: [keys.sales, 'list', query], queryFn: () => salesApi.list(query), placeholderData: keepPreviousData })
  const summary = sales.data?.summary
  const hasFilters = !!(list.search || status || paymentStatus || customerId)

  const columns: DataColumn<SaleListItem>[] = [
    {
      key: 'saleNo',
      header: 'Belge no',
      mobile: 'title',
      cell: (s) => (
        <div className="min-w-0">
          <div className="font-medium tabular">{s.saleNo}</div>
          {s.orderNo && <div className="text-xs text-muted-foreground">Sipariş {s.orderNo}</div>}
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Tarih',
      sortKey: 'saleDate',
      cell: (s) => <span className="whitespace-nowrap tabular">{formatDateTime(s.saleDate)}</span>,
    },
    {
      key: 'customer',
      header: 'Müşteri',
      mobile: 'subtitle',
      cell: (s) => <span className={cn('block max-w-56 truncate', !s.customerId && 'text-muted-foreground')}>{s.customerName}</span>,
    },
    {
      key: 'user',
      header: retail ? 'Kasiyer' : 'Kullanıcı',
      hideBelow: 'xl',
      mobile: 'hidden',
      cell: (s) => <span className="text-muted-foreground">{s.createdBy ?? '—'}</span>,
    },
    {
      key: 'qty',
      header: 'Kalem / adet',
      hideBelow: 'lg',
      mobile: 'hidden',
      cell: (s) => (
        <span className="whitespace-nowrap tabular">
          {s.itemCount} kalem <span className="text-muted-foreground">· {formatNumber(s.totalQuantity)} adet</span>
        </span>
      ),
    },
    ...(!retail
      ? [{
          key: 'due',
          header: 'Vade',
          sortKey: 'dueDate',
          hideBelow: 'lg' as const,
          cell: (s: SaleListItem) => (
            <span className={cn('whitespace-nowrap tabular', s.isOverdue && 'font-medium text-danger')}>{formatDate(s.dueDate)}</span>
          ),
        }]
      : []),
    {
      key: 'total',
      header: 'Tutar',
      sortKey: 'grandTotal',
      align: 'right',
      mobile: 'value',
      cell: (s) => <span className="font-medium whitespace-nowrap tabular">{formatMoney(s.grandTotal)}</span>,
    },
    ...(showCost
      ? [{
          key: 'profit',
          header: 'Brüt kâr',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          mobile: 'hidden' as const,
          cell: (s: SaleListItem) => (
            <span className={cn('whitespace-nowrap tabular', s.grossProfit !== null && s.grossProfit < 0 ? 'text-danger' : 'text-muted-foreground')}>
              {formatMoney(s.grossProfit)}
            </span>
          ),
        }]
      : []),
    {
      key: 'payment',
      header: 'Ödeme',
      sortKey: 'remaining',
      cell: (s) => <PaymentCell sale={s} />,
    },
    {
      key: 'status',
      header: 'Durum',
      cell: (s) => <LabelBadge value={s.status} map={saleStatusLabels} />,
    },
  ]

  const newAction = retail
    ? can(P.PosUse) && (
        <Button asChild>
          <Link to="/pos"><Plus /> Yeni satış (POS)</Link>
        </Button>
      )
    : can(P.WholesaleManage) && (
        <Button asChild>
          <Link to="/orders/new"><Plus /> Yeni sipariş</Link>
        </Button>
      )

  return (
    <div>
      <PageHeader
        title={title}
        description={
          retail
            ? 'Mağaza ve POS satış belgeleri. Tutarlar KDV dahildir; iade alınan belgeler durumlarıyla birlikte listelenir.'
            : 'Sipariş sevkiyatlarından oluşan toptan satış belgeleri (faturalar); vade ve tahsilat durumlarıyla.'
        }
        actions={newAction}
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <PeriodFilter value={period.value} onChange={period.set} />
        <span className="text-xs text-muted-foreground tabular">{periodLabel(period.range)}</span>
      </div>

      <SummaryCards retail={retail} showCost={showCost} summary={summary} />

      <FilterBar>
        <SearchInput
          value={list.search}
          onChange={list.setSearch}
          placeholder={retail ? 'Belge no veya müşteri…' : 'Belge, fatura, sipariş no veya müşteri…'}
        />
        <SelectField
          className="sm:w-40"
          value={status ?? null}
          onChange={(v) => list.setFilter('status', v)}
          emptyLabel="Tüm durumlar"
          options={statusOptions}
        />
        <SelectField
          className="sm:w-48"
          value={paymentStatus ?? null}
          onChange={(v) => list.setFilter('paymentStatus', v)}
          emptyLabel="Tüm ödeme durumları"
          options={paymentStatusOptions}
        />
        <CustomerFilter
          type={retail ? undefined : 'Wholesale'}
          customerId={customerId}
          customerName={customerName}
          onChange={(c) => setFilters({ customerId: c?.id, customerName: c?.name })}
        />
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            className="self-start sm:self-auto"
            onClick={() => setFilters({ search: null, status: null, paymentStatus: null, customerId: null, customerName: null })}
          >
            <X /> Filtreleri temizle
          </Button>
        )}
      </FilterBar>

      <DataTable
        columns={columns}
        data={sales.data?.page.items}
        getRowId={(s) => s.id}
        loading={sales.isLoading || sales.isFetching}
        error={sales.error}
        onRetry={() => void sales.refetch()}
        onRowClick={(s) => navigate(`/sales/${s.id}`)}
        sort={{ sortBy: list.sortBy, desc: list.desc, onSortChange: list.setSort }}
        rowClassName={(s) => (s.status === 'Cancelled' ? 'opacity-60' : undefined)}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: sales.data?.page.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: retail ? Store : Building2,
          title: hasFilters ? 'Filtreye uyan satış bulunamadı.' : 'Bu dönemde satış yok.',
          description: hasFilters
            ? 'Arama ya da filtreleri değiştirip tekrar deneyin.'
            : retail
              ? 'POS ekranından yapılan satışlar burada listelenir. Geçmiş satışlar için dönemi "Tümü" yapın.'
              : 'Toptan siparişler sevk edildiğinde satış belgesi otomatik oluşur. Geçmiş belgeler için dönemi "Tümü" yapın.',
          action: !hasFilters && newAction ? newAction : undefined,
        }}
      />
    </div>
  )
}

function PaymentCell({ sale }: { sale: SaleListItem }) {
  const open = sale.remainingAmount > 0
  return (
    <div className="min-w-0 text-sm">
      <div className="truncate">{sale.paymentSummary ?? (open ? 'Vadeli' : '—')}</div>
      {open && (
        <div className={cn('text-xs whitespace-nowrap tabular', sale.isOverdue ? 'font-medium text-danger' : 'text-warning')}>
          {sale.isOverdue ? 'Vadesi geçti · ' : 'Açık · '}
          {formatMoney(sale.remainingAmount)}
        </div>
      )}
    </div>
  )
}

/** Dönem özeti: sunucunun filtrelenmiş tüm belgeler için hesapladığı toplamlar (sayfa verisinden toplanmaz). */
function SummaryCards({ retail, showCost, summary }: { retail: boolean; showCost: boolean; summary: SalesSummary | undefined }) {
  const loading = !summary
  const avg = summary && summary.count > 0 ? summary.grandTotal / summary.count : null
  const withProfit = showCost && (summary === undefined || summary.grossProfit !== null)
  return (
    <div className={cn('mb-5 grid grid-cols-2 gap-3', withProfit ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
      <KpiCard
        label="Net ciro"
        value={formatMoney(summary?.grandTotal, { whole: true })}
        hint="KDV dahil, iadeler düşülmüş"
        icon={CircleDollarSign}
        accent
        loading={loading}
        className="min-w-0"
      />
      <KpiCard
        label={retail ? 'Satış sayısı' : 'Belge sayısı'}
        value={formatNumber(summary?.count)}
        hint={summary ? `${formatNumber(summary.quantity)} adet ürün (net)` : undefined}
        icon={Receipt}
        loading={loading}
        className="min-w-0"
      />
      <KpiCard
        label={retail ? 'Ortalama sepet' : 'Ortalama belge'}
        value={avg === null ? '—' : formatMoney(avg, { whole: true })}
        hint="Net ciro ÷ belge sayısı"
        icon={ShoppingBag}
        loading={loading}
        className="min-w-0"
      />
      <KpiCard
        label="Tahsil edilmemiş"
        value={formatMoney(summary?.remaining, { whole: true })}
        hint="Açık bakiyeli belgelerin kalanı"
        icon={Banknote}
        loading={loading}
        className={cn('min-w-0', summary && summary.remaining > 0 && 'border-warning/40')}
      />
      {withProfit && (
        <KpiCard
          label="Brüt kâr"
          value={formatMoney(summary?.grossProfit, { whole: true })}
          hint="Net satış − lot maliyeti, iadeler düşülmüş"
          icon={TrendingUp}
          loading={loading}
          className="col-span-2 min-w-0 lg:col-span-1"
        />
      )}
    </div>
  )
}
