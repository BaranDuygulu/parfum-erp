import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowRight, Banknote, Boxes, Building2, CircleDollarSign, Clock, Lightbulb, Receipt, ShoppingBag, Store, Target,
  TrendingUp, Wallet,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { CHANNEL_COLORS, ChartLegend, ChartTooltip, SERIES, axisProps, compactMoney, dateLabel, formatChartDate, gridProps } from '@/components/charts/chart-kit'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DateRangeFilter, presetLabels, type DateFilterValue } from '@/components/data/DateRangeFilter'
import { KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { CardsSkeleton, EmptyState, ErrorState } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocalStorage, usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { channelLabels, orderStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { dashboardApi, keys } from '@/services'
import type { Alert, Dashboard, Kpi, KpiKey } from '@/types'

const kpiMeta: Record<KpiKey, { label: string; icon: typeof Wallet; money: boolean; accent?: boolean; to?: string }> = {
  revenue: { label: 'Ciro', icon: CircleDollarSign, money: true, accent: true, to: '/reports/sales-summary' },
  grossProfit: { label: 'Kâr', icon: TrendingUp, money: true, to: '/reports/profit' },
  salesCount: { label: 'Satış', icon: Receipt, money: false, to: '/sales/retail' },
  wholesaleRevenue: { label: 'Toptan ciro', icon: Building2, money: true, to: '/sales/wholesale' },
  retailRevenue: { label: 'Perakende ciro', icon: Store, money: true, to: '/sales/retail' },
  averageBasket: { label: 'Ortalama sepet', icon: ShoppingBag, money: true },
  stockValue: { label: 'Stok değeri', icon: Boxes, money: true, to: '/reports/stock-valuation' },
  criticalStock: { label: 'Kritik stok', icon: AlertTriangle, money: false, to: '/stock/critical' },
  pendingReceivables: { label: 'Bekleyen tahsilat', icon: Banknote, money: true, to: '/accounts' },
}

const kpiOrder: KpiKey[] = ['revenue', 'grossProfit', 'salesCount', 'wholesaleRevenue', 'retailRevenue', 'stockValue', 'criticalStock', 'pendingReceivables']
const periodKeys: KpiKey[] = ['revenue', 'grossProfit', 'salesCount', 'wholesaleRevenue', 'retailRevenue', 'averageBasket']

function greeting() {
  const h = new Date().getHours()
  return h < 6 ? 'İyi geceler' : h < 12 ? 'Günaydın' : h < 18 ? 'İyi günler' : 'İyi akşamlar'
}

export default function DashboardPage() {
  usePageTitle('Dashboard')
  const { user, can } = useAuth()
  const navigate = useNavigate()
  const [filter, setFilter] = useLocalStorage<DateFilterValue>('perp.dashboard.filter', { preset: 'Today' })
  const query = useQuery({
    queryKey: [keys.dashboard, filter],
    queryFn: () => dashboardApi.get(filter),
    placeholderData: (prev) => prev,
  })
  const data = query.data
  const periodLabel = filter.preset === 'Custom' ? 'seçili dönem' : presetLabels[filter.preset]?.toLocaleLowerCase('tr-TR') ?? ''

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${greeting()}, ${user?.fullName.split(' ')[0] ?? ''}`}
        description={data ? `${formatDate(data.from)}${data.from !== data.to ? ` – ${formatDate(data.to)}` : ''} · önceki eşit dönemle karşılaştırmalı` : 'İşletmenizin anlık özeti'}
        actions={<DateRangeFilter value={filter} onChange={setFilter} />}
      />

      {query.isError && !data ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <DashboardSkeleton />
      ) : (
        <>
          <KpiGrid kpis={data.kpis} periodLabel={periodLabel} onNavigate={navigate} />

          <div className="grid gap-5 xl:grid-cols-3">
            {data.monthlyTarget && <TargetCard data={data} />}
            <AlertsCard alerts={data.alerts} className={data.monthlyTarget ? 'xl:col-span-2' : 'xl:col-span-3'} />
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <SalesTrendCard data={data} showProfit={can(P.CostsView)} className="xl:col-span-2" />
            <ChannelSplitCard data={data} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {can(P.CostsView) && <ProfitTrendCard data={data} />}
            {can(P.ProductionView) && <ProductionCard data={data} />}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <TopProductsCard title="En çok satan ürünler" description={`Adet · ${periodLabel}`} rows={data.topProducts} metric="quantity" />
            {can(P.CostsView) && (
              <TopProductsCard title="En çok kâr getiren ürünler" description={`Brüt kâr · ${periodLabel}`} rows={data.topProfitProducts} metric="profit" />
            )}
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <RecentSalesCard data={data} />
            <CriticalStocksCard data={data} />
            {can(P.AccountsView) && <DuesCard data={data} />}
            {can(P.WholesaleView) && <PendingOrdersCard data={data} />}
          </div>
        </>
      )}
    </div>
  )
}

function DashboardSkeleton() {
  return (
    <div className="space-y-5">
      <CardsSkeleton count={8} />
      <div className="grid gap-5 xl:grid-cols-3">
        <Skeleton className="h-80 rounded-xl xl:col-span-2" />
        <Skeleton className="h-80 rounded-xl" />
      </div>
    </div>
  )
}

function KpiGrid({ kpis, periodLabel, onNavigate }: { kpis: Kpi[]; periodLabel: string; onNavigate: (to: string) => void }) {
  const byKey = new Map(kpis.map((k) => [k.key, k]))
  const ordered = kpiOrder.map((k) => byKey.get(k)).filter((k): k is Kpi => !!k)
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {ordered.map((kpi) => {
        const meta = kpiMeta[kpi.key]
        const isPeriod = periodKeys.includes(kpi.key)
        return (
          <KpiCard
            key={kpi.key}
            label={isPeriod ? `${meta.label} · ${periodLabel}` : meta.label}
            value={meta.money ? formatMoney(kpi.value, { whole: true }) : formatNumber(kpi.value)}
            change={kpi.changePercent}
            inverse={kpi.key === 'criticalStock'}
            hint={kpi.hint ?? (kpi.previous !== null ? `Önceki: ${meta.money ? formatMoney(kpi.previous, { whole: true }) : formatNumber(kpi.previous)}` : undefined)}
            icon={meta.icon}
            accent={meta.accent}
            onClick={meta.to ? () => onNavigate(meta.to!) : undefined}
            className={cn(kpi.key === 'criticalStock' && kpi.value > 0 && 'border-warning/40')}
          />
        )
      })}
    </div>
  )
}

function TargetCard({ data }: { data: Dashboard }) {
  const t = data.monthlyTarget!
  return (
    <SectionCard title="Aylık satış hedefi" description={`Kalan ${t.daysLeft} gün`} actions={<Target className="size-4 text-gold" />}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-2xl font-semibold tabular">{formatMoney(t.achieved, { whole: true })}</div>
          <div className="text-xs text-muted-foreground">hedef {formatMoney(t.target, { whole: true })}</div>
        </div>
        <div className="text-right text-2xl font-semibold text-gold tabular">{formatPercent(t.percent, 0)}</div>
      </div>
      <Progress value={Math.min(100, t.percent)} className="mt-4 h-2.5 [&>div]:bg-gold" />
      {t.projected !== null && (
        <p className="mt-3 text-xs text-muted-foreground">
          Bu hızla ay sonu tahmini: <span className="font-medium text-foreground tabular">{formatMoney(t.projected, { whole: true })}</span>
          {' '}(hedefin {formatPercent((t.projected / t.target) * 100, 0)}'i) — günlük ortalamaya dayalı tahmin.
        </p>
      )}
    </SectionCard>
  )
}

const alertTone = { critical: 'danger', warning: 'warning', info: 'info', success: 'success' } as const

function AlertsCard({ alerts, className }: { alerts: Alert[]; className?: string }) {
  return (
    <SectionCard
      title="Akıllı uyarılar"
      description="Verilerden otomatik hesaplanır; tahminler işaretlidir"
      actions={<Lightbulb className="size-4 text-gold" />}
      className={className}
      flush
    >
      {alerts.length === 0 ? (
        <EmptyState compact title="Dikkat gerektiren bir durum yok." />
      ) : (
        <ul className="divide-y">
          {alerts.slice(0, 5).map((a) => (
            <li key={a.key} className="flex flex-col gap-1.5 px-5 py-3 sm:flex-row sm:items-start sm:gap-3">
              <StatusBadge tone={alertTone[a.severity]} className="shrink-0 sm:mt-0.5">{a.title}</StatusBadge>
              <p className="min-w-0 flex-1 text-sm">
                {a.message}
                {a.isForecast && <span className="ml-1.5 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground uppercase">tahmin</span>}
              </p>
              {a.link && (
                <Link to={a.link} className="hidden shrink-0 text-muted-foreground hover:text-foreground sm:block" aria-label="Detaya git">
                  <ArrowRight className="size-4" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function SalesTrendCard({ data, showProfit, className }: { data: Dashboard; showProfit: boolean; className?: string }) {
  const short = data.trendFrom !== data.from
  const legend = [
    { label: 'Perakende', color: CHANNEL_COLORS.Retail },
    { label: 'Toptan', color: CHANNEL_COLORS.Wholesale },
    ...(showProfit ? [{ label: 'Brüt kâr', color: SERIES.aqua }] : []),
  ]
  return (
    <SectionCard title="Satış trendi" description={`${short ? 'Son 14 gün · ' : ''}KDV dahil, iadeler düşülmüş`} className={className}>
      <ChartLegend className="mb-3" items={legend} />
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data.salesTrend} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barCategoryGap="22%">
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => formatChartDate(v, data.granularity)} minTickGap={16} />
            <YAxis {...axisProps} tickFormatter={compactMoney} width={52} />
            <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltip labelFormatter={dateLabel(data.granularity)} />} />
            <Bar dataKey="retail" name="Perakende" stackId="s" fill={CHANNEL_COLORS.Retail} stroke="var(--card)" strokeWidth={2} maxBarSize={36} />
            <Bar dataKey="wholesale" name="Toptan" stackId="s" fill={CHANNEL_COLORS.Wholesale} stroke="var(--card)" strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={36} />
            {showProfit && (
              <Line type="monotone" dataKey="profit" name="Brüt kâr" stroke={SERIES.aqua} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  )
}

function ChannelSplitCard({ data }: { data: Dashboard }) {
  const total = data.channelSplit.reduce((s, c) => s + c.revenue, 0)
  const rows = (['Retail', 'Wholesale'] as const).map((channel) => {
    const row = data.channelSplit.find((c) => c.channel === channel)
    return { channel, label: channelLabels[channel], revenue: row?.revenue ?? 0, count: row?.count ?? 0, color: CHANNEL_COLORS[channel] }
  })
  return (
    <SectionCard title="Toptan / perakende" description="Seçili dönem cirosu">
      {total === 0 ? (
        <EmptyState compact title="Bu dönemde satış yok." />
      ) : (
        <div className="flex flex-col items-center gap-5 sm:flex-row xl:flex-col">
          <div className="relative size-44 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={rows} dataKey="revenue" nameKey="label" innerRadius="68%" outerRadius="100%" stroke="var(--card)" strokeWidth={2} paddingAngle={1}>
                  {rows.map((r) => <Cell key={r.channel} fill={r.color} />)}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-xs text-muted-foreground">Toplam</span>
              <span className="text-base font-semibold tabular">{formatMoney(total, { compact: true })}</span>
            </div>
          </div>
          <ul className="w-full space-y-3">
            {rows.map((r) => (
              <li key={r.channel} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2">
                  <span className="size-2.5 rounded-sm" style={{ background: r.color }} />
                  {r.label}
                  <span className="text-xs text-muted-foreground">{r.count} belge</span>
                </span>
                <span className="text-right tabular">
                  <span className="font-medium">{formatMoney(r.revenue, { whole: true })}</span>
                  <span className="ml-2 text-xs text-muted-foreground">{formatPercent((r.revenue / total) * 100, 0)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </SectionCard>
  )
}

function ProfitTrendCard({ data }: { data: Dashboard }) {
  const total = data.salesTrend.reduce((s, p) => s + (p.profit ?? 0), 0)
  return (
    <SectionCard title="Kâr trendi" description={`Brüt kâr (net satış − lot maliyeti) · toplam ${formatMoney(total, { whole: true })}`}>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data.salesTrend} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
            <defs>
              <linearGradient id="profitFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={SERIES.aqua} stopOpacity={0.22} />
                <stop offset="100%" stopColor={SERIES.aqua} stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => formatChartDate(v, data.granularity)} minTickGap={16} />
            <YAxis {...axisProps} tickFormatter={compactMoney} width={52} />
            <Tooltip content={<ChartTooltip labelFormatter={dateLabel(data.granularity)} />} cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }} />
            <Area type="monotone" dataKey="profit" name="Brüt kâr" stroke={SERIES.aqua} strokeWidth={2} fill="url(#profitFill)" activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  )
}

function ProductionCard({ data }: { data: Dashboard }) {
  const total = data.production.reduce((s, p) => s + p.quantity, 0)
  const batches = data.production.reduce((s, p) => s + p.batchCount, 0)
  return (
    <SectionCard
      title="Üretim miktarı"
      description={`${formatNumber(total)} adet · ${batches} parti`}
      actions={<Button variant="ghost" size="sm" asChild><Link to="/production/batches">Partiler</Link></Button>}
    >
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data.production} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => formatChartDate(v, data.granularity)} minTickGap={16} />
            <YAxis {...axisProps} width={44} allowDecimals={false} />
            <Tooltip
              cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
              content={<ChartTooltip labelFormatter={dateLabel(data.granularity)} valueFormatter={(v) => `${formatNumber(v)} adet`} />}
            />
            <Bar dataKey="quantity" name="Üretilen" fill={SERIES.blue} radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </SectionCard>
  )
}

function TopProductsCard({ title, description, rows, metric }: { title: string; description: string; rows: Dashboard['topProducts']; metric: 'quantity' | 'profit' }) {
  const max = Math.max(1, ...rows.map((r) => (metric === 'quantity' ? r.quantity : r.profit ?? 0)))
  return (
    <SectionCard title={title} description={description}>
      {rows.length === 0 ? (
        <EmptyState compact title="Bu dönemde satış yok." />
      ) : (
        <ul className="space-y-3.5">
          {rows.map((r, i) => {
            const value = metric === 'quantity' ? r.quantity : r.profit ?? 0
            return (
              <li key={r.productVariantId}>
                <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                  <Link to={`/products/${r.productId}`} className="flex min-w-0 items-center gap-2 hover:underline">
                    <span className="w-4 shrink-0 text-xs text-muted-foreground tabular">{i + 1}</span>
                    <span className="truncate">{r.name}</span>
                  </Link>
                  <span className="shrink-0 text-right tabular">
                    <span className="font-medium">{metric === 'quantity' ? `${formatNumber(r.quantity)} adet` : formatMoney(value, { whole: true })}</span>
                    <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">
                      {metric === 'quantity' ? formatMoney(r.revenue, { compact: true }) : r.marginPercent !== null ? `marj ${formatPercent(r.marginPercent, 0)}` : ''}
                    </span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(3, (value / max) * 100)}%`, background: metric === 'quantity' ? SERIES.blue : SERIES.aqua }}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}

function RecentSalesCard({ data }: { data: Dashboard }) {
  return (
    <SectionCard title="Son satışlar" flush actions={<Button variant="ghost" size="sm" asChild><Link to="/sales/retail">Tümü</Link></Button>}>
      {data.recentSales.length === 0 ? (
        <EmptyState compact title="Henüz satış yok." />
      ) : (
        <ul className="divide-y">
          {data.recentSales.map((s) => (
            <li key={s.id}>
              <Link to={`/sales/${s.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/50">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-muted-foreground">
                  {s.channel === 'Retail' ? <Store className="size-4" /> : <Building2 className="size-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{s.customerName}</span>
                  <span className="block text-xs text-muted-foreground">{s.saleNo} · {formatDateTime(s.saleDate)}</span>
                </span>
                <span className="text-right text-sm tabular">
                  <span className="block font-medium">{formatMoney(s.grandTotal)}</span>
                  {s.remaining > 0 && <span className="block text-xs text-warning">açık {formatMoney(s.remaining, { whole: true })}</span>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function CriticalStocksCard({ data }: { data: Dashboard }) {
  return (
    <SectionCard title="Kritik stoklar" flush actions={<Button variant="ghost" size="sm" asChild><Link to="/stock/critical">Tümü</Link></Button>}>
      {data.criticalStocks.length === 0 ? (
        <EmptyState compact title="Tüm stoklar minimum seviyenin üzerinde." />
      ) : (
        <ul className="divide-y">
          {data.criticalStocks.map((c) => (
            <li key={`${c.kind}-${c.itemId}`}>
              <Link
                to={c.kind === 'product' ? `/products/${c.productId}` : `/materials/${c.itemId}`}
                className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{c.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {c.kind === 'product' ? 'Mamül' : 'Hammadde / ambalaj'}
                    {c.daysOfCover !== null && ` · tahmini ${formatNumber(c.daysOfCover, 0)} gün`}
                  </span>
                </span>
                <span className="text-right text-sm tabular">
                  <span className={cn('block font-medium', c.quantity <= 0 ? 'text-danger' : 'text-warning')}>
                    {formatNumber(c.quantity, 2)} {c.unit}
                  </span>
                  <span className="block text-xs text-muted-foreground">min {formatNumber(c.minStock)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function DuesCard({ data }: { data: Dashboard }) {
  return (
    <SectionCard title="Yaklaşan vadeler" description="30 gün içinde ve vadesi geçenler" flush actions={<Clock className="size-4 text-muted-foreground" />}>
      {data.upcomingDues.length === 0 ? (
        <EmptyState compact title="Yaklaşan vade yok." />
      ) : (
        <ul className="divide-y">
          {data.upcomingDues.map((d) => (
            <li key={d.saleId}>
              <Link to={`/customers/${d.customerId}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{d.customerName}</span>
                  <span className="block text-xs text-muted-foreground">{d.saleNo} · vade {formatDate(d.dueDate)}</span>
                </span>
                <span className="text-right text-sm tabular">
                  <span className="block font-medium">{formatMoney(d.remaining)}</span>
                  <span className={cn('block text-xs', d.daysLeft < 0 ? 'text-danger' : d.daysLeft <= 7 ? 'text-warning' : 'text-muted-foreground')}>
                    {d.daysLeft < 0 ? `${-d.daysLeft} gün gecikti` : d.daysLeft === 0 ? 'bugün' : `${d.daysLeft} gün kaldı`}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function PendingOrdersCard({ data }: { data: Dashboard }) {
  return (
    <SectionCard title="Bekleyen siparişler" flush actions={<Button variant="ghost" size="sm" asChild><Link to="/orders?openOnly=true">Tümü</Link></Button>}>
      {data.pendingOrders.length === 0 ? (
        <EmptyState compact title="Bekleyen sipariş yok." />
      ) : (
        <ul className="divide-y">
          {data.pendingOrders.map((o) => (
            <li key={o.id}>
              <Link to={`/orders/${o.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{o.customerName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {o.orderNo} · {formatNumber(o.quantity)} adet{o.requestedDeliveryDate && ` · teslim ${formatDate(o.requestedDeliveryDate)}`}
                  </span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <LabelBadge value={o.status} map={orderStatusLabels} />
                  <span className="text-xs text-muted-foreground tabular">{formatMoney(o.grandTotal, { whole: true })}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
