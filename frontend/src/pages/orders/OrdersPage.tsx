import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { AlertTriangle, ClipboardList, Plus, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { orderStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { CustomerFilter, PeriodFilter } from '@/pages/sales/components/ListFilters'
import { periodLabel, todayIso, usePeriodParam, useSetFilters } from '@/pages/sales/components/list-params'
import { keys, ordersApi } from '@/services'
import type { OrderStatusCount, WholesaleOrderListItem, WholesaleOrderQuery, WholesaleOrderStatus } from '@/types'
import { ALL_STATUSES, OPEN_STATUSES, isDeliveryLate, orderPaymentState } from './components/order-utils'

type Tab = 'all' | 'open' | WholesaleOrderStatus

export default function OrdersPage() {
  usePageTitle('Toptan siparişler')
  const navigate = useNavigate()
  const { can } = useAuth()
  const list = useListParams()
  const period = usePeriodParam('All')
  const setFilters = useSetFilters()

  const rawStatus = list.get('status') as WholesaleOrderStatus | undefined
  const status = rawStatus && ALL_STATUSES.includes(rawStatus) ? rawStatus : undefined
  const openOnly = !status && list.get('openOnly') === 'true'
  const customerId = list.getNumber('customerId')
  const customerName = list.get('customerName')
  const tab: Tab = status ?? (openOnly ? 'open' : 'all')
  const today = todayIso()

  const query: WholesaleOrderQuery = { ...list.query, status, openOnly: openOnly || undefined, customerId, from: period.range.from, to: period.range.to }
  const orders = useQuery({ queryKey: [keys.orders, 'list', query], queryFn: () => ordersApi.list(query), placeholderData: keepPreviousData })
  const hasFilters = !!(list.search || customerId)

  const columns: DataColumn<WholesaleOrderListItem>[] = [
    {
      key: 'orderNo',
      header: 'Sipariş no',
      mobile: 'title',
      cell: (o) => (
        <div className="min-w-0">
          <div className="font-medium tabular">{o.orderNo}</div>
          {o.trackingNumber && <div className="truncate text-xs text-muted-foreground">Takip {o.trackingNumber}</div>}
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Müşteri',
      mobile: 'subtitle',
      cell: (o) => <span className="block max-w-56 truncate">{o.customerName}</span>,
    },
    {
      key: 'date',
      header: 'Tarih',
      hideBelow: 'lg',
      cell: (o) => <span className="whitespace-nowrap tabular">{formatDate(o.orderDate)}</span>,
    },
    {
      key: 'delivery',
      header: 'İstenen teslim',
      label: 'Teslim',
      cell: (o) => {
        if (!o.requestedDeliveryDate) return <span className="text-muted-foreground">—</span>
        const late = isDeliveryLate(o.status, o.requestedDeliveryDate, today)
        return (
          <span className={cn('inline-flex items-center gap-1 whitespace-nowrap tabular', late && 'font-medium text-danger')}>
            {late && <AlertTriangle className="size-3.5" aria-label="Gecikti" />}
            {formatDate(o.requestedDeliveryDate)}
          </span>
        )
      },
    },
    {
      key: 'qty',
      header: 'Kalem / adet',
      hideBelow: 'xl',
      mobile: 'hidden',
      cell: (o) => (
        <span className="whitespace-nowrap tabular">
          {o.itemCount} kalem <span className="text-muted-foreground">· {formatNumber(o.totalQuantity)} adet</span>
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Tutar',
      align: 'right',
      mobile: 'value',
      cell: (o) => <span className="font-medium whitespace-nowrap tabular">{formatMoney(o.grandTotal)}</span>,
    },
    {
      key: 'shipped',
      header: 'Sevk',
      hideBelow: 'md',
      mobile: 'hidden',
      cell: (o) => <ShipProgress shipped={o.shippedQuantity} total={o.totalQuantity} cancelled={o.status === 'Cancelled'} />,
    },
    {
      key: 'payment',
      header: 'Ödeme',
      cell: (o) => {
        const [label, tone] = orderPaymentState(o)
        return (
          <div className="flex flex-col items-start gap-0.5">
            <StatusBadge tone={tone}>{label}</StatusBadge>
            {o.remainingAmount > 0 && o.paidAmount > 0 && (
              <span className="text-xs text-muted-foreground tabular">kalan {formatMoney(o.remainingAmount, { whole: true })}</span>
            )}
          </div>
        )
      },
    },
    {
      key: 'status',
      header: 'Durum',
      cell: (o) => (
        <div className="flex flex-col items-start gap-1">
          <LabelBadge value={o.status} map={orderStatusLabels} />
          {o.isPartiallyShipped && <span className="text-[11px] text-warning">Kısmi sevk</span>}
        </div>
      ),
    },
  ]

  const newAction = can(P.WholesaleManage) && (
    <Button asChild>
      <Link to="/orders/new"><Plus /> Yeni sipariş</Link>
    </Button>
  )

  return (
    <div>
      <PageHeader
        title="Toptan siparişler"
        description="Bayi ve toptan müşteri siparişleri: onay, hazırlık, kısmi ya da tam sevkiyat ve tahsilat takibi."
        actions={newAction}
      />

      <StatusTabs
        value={tab}
        counts={orders.data?.statusCounts}
        onChange={(t) => setFilters({ status: t === 'all' || t === 'open' ? null : t, openOnly: t === 'open' ? true : null })}
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Sipariş no, müşteri veya takip no…" />
        <CustomerFilter
          type="Wholesale"
          customerId={customerId}
          customerName={customerName}
          onChange={(c) => setFilters({ customerId: c?.id, customerName: c?.name })}
        />
        {hasFilters && (
          <Button variant="ghost" size="sm" className="self-start sm:self-auto" onClick={() => setFilters({ search: null, customerId: null, customerName: null })}>
            <X /> Temizle
          </Button>
        )}
        <PeriodFilter value={period.value} onChange={period.set} className="lg:ml-auto" />
      </FilterBar>

      <DataTable
        columns={columns}
        data={orders.data?.page.items}
        getRowId={(o) => o.id}
        loading={orders.isLoading || orders.isFetching}
        error={orders.error}
        onRetry={() => void orders.refetch()}
        onRowClick={(o) => navigate(`/orders/${o.id}`)}
        rowClassName={(o) => (o.status === 'Cancelled' ? 'opacity-60' : undefined)}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: orders.data?.page.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: ClipboardList,
          title: hasFilters || tab !== 'all' || period.value.preset !== 'All' ? 'Filtreye uyan sipariş bulunamadı.' : 'Henüz toptan sipariş yok.',
          description:
            hasFilters || tab !== 'all'
              ? `Seçili dönem: ${periodLabel(period.range)}. Filtreleri değiştirip tekrar deneyin.`
              : 'Yeni bir sipariş açarak başlayın; fiyatlar müşterinin listesine ve miktar kademelerine göre otomatik gelir.',
          action: newAction ? newAction : undefined,
        }}
      />

    </div>
  )
}

function ShipProgress({ shipped, total, cancelled }: { shipped: number; total: number; cancelled: boolean }) {
  const pct = total > 0 ? Math.min(100, (shipped / total) * 100) : 0
  return (
    <div className="w-24" title={`${formatNumber(shipped)} / ${formatNumber(total)} adet sevk edildi`}>
      <div className="mb-1 flex justify-between text-[11px] text-muted-foreground tabular">
        <span>{formatPercent(pct, 0)}</span>
        <span>{formatNumber(shipped)}/{formatNumber(total)}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full', cancelled ? 'bg-muted-foreground/40' : pct >= 100 ? 'bg-success' : 'bg-gold')}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

function StatusTabs({ value, counts, onChange }: { value: Tab; counts: OrderStatusCount[] | undefined; onChange: (tab: Tab) => void }) {
  const countOf = (s: WholesaleOrderStatus) => counts?.find((c) => c.status === s)?.count ?? 0
  const all = counts?.reduce((s, c) => s + c.count, 0)
  const open = counts ? OPEN_STATUSES.reduce((s, st) => s + countOf(st), 0) : undefined
  const tabs: { key: Tab; label: string; count: number | undefined }[] = [
    { key: 'all', label: 'Tümü', count: all },
    { key: 'open', label: 'Açık', count: open },
    ...ALL_STATUSES.map((s) => ({ key: s as Tab, label: orderStatusLabels[s][0], count: counts ? countOf(s) : undefined })),
  ]
  return (
    <div className="-mx-4 mb-4 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:px-0" role="tablist" aria-label="Sipariş durumu">
      <div className="inline-flex min-w-max gap-1 rounded-lg bg-muted p-[3px]">
        {tabs.map((t) => {
          const active = t.key === value
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(t.key)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-sm whitespace-nowrap transition-colors',
                active ? 'bg-card font-medium text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t.label}
              {t.count !== undefined && (
                <span className={cn('rounded-full px-1.5 text-[11px] tabular', active ? 'bg-surface text-foreground' : 'bg-card/60')}>{t.count}</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
