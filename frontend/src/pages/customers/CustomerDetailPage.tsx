import { useMutation, useQueries, useQuery } from '@tanstack/react-query'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import {
  ArrowRightLeft, CalendarClock, CircleDollarSign, Clock, HandCoins, Hash, MoreHorizontal, Pencil, Receipt, ShieldCheck, ShoppingBag,
  ShoppingCart, Trash2, TrendingUp, Wallet,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { CHANNEL_COLORS, ChartTooltip, SERIES, axisProps, compactMoney, dateLabel, formatChartDate, gridProps } from '@/components/charts/chart-kit'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DetailList, KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { CollectionDialog } from '@/components/finance/PaymentDialogs'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatRelative } from '@/lib/format'
import { channelLabels, customerTypeLabels, paymentMethodLabels, saleStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { customersApi, keys, variantsApi } from '@/services'
import type { CustomerDetail } from '@/types'
import { balanceLabel } from '../finance/components/balance'
import { BalanceAmount } from '../finance/components/BalanceAmount'
import { useKpiMoney } from '../finance/components/kpi'
import { PaymentDetailSheet } from '../finance/components/PaymentDetailSheet'
import { CustomerFormDialog } from './components/CustomerFormDialog'
import { SegmentBadge } from './components/SegmentBadge'
import { SpecialPricesTab } from './components/SpecialPricesTab'
import { StatementTab } from './components/StatementTab'

type TabKey = 'overview' | 'statement' | 'prices'

/** /customers/:id — müşteri kartı ve analitiği: KPI'lar, aylık ciro, açık faturalar, ekstre, özel fiyatlar. */
export default function CustomerDetailPage() {
  const { id } = useParams()
  const customerId = Number(id)
  const customer = useQuery({
    queryKey: [keys.customers, customerId],
    queryFn: () => customersApi.get(customerId),
    enabled: Number.isFinite(customerId) && customerId > 0,
  })
  usePageTitle(customer.data?.displayName ?? 'Müşteri')

  if (!Number.isFinite(customerId) || customerId <= 0 || (customer.isError && !customer.data)) {
    const notFound = !Number.isFinite(customerId) || (customer.error instanceof ApiError && customer.error.status === 404)
    return (
      <div>
        <PageHeader title="Müşteri" back={{ to: '/customers/retail', label: 'Müşteriler' }} />
        <SectionCard>
          {notFound ? (
            <EmptyState title="Müşteri bulunamadı." description="Kayıt silinmiş ya da bağlantı hatalı olabilir." action={<Button variant="outline" asChild><Link to="/customers/retail">Müşterilere dön</Link></Button>} />
          ) : (
            <ErrorState message={errorMessage(customer.error)} onRetry={() => void customer.refetch()} />
          )}
        </SectionCard>
      </div>
    )
  }
  if (!customer.data) return <PageSkeleton />
  return <CustomerView customer={customer.data} />
}

function CustomerView({ customer: c }: { customer: CustomerDetail }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const [params, setParams] = useSearchParams()
  const [editOpen, setEditOpen] = useState(false)
  const [collectOpen, setCollectOpen] = useState(false)
  const [paymentId, setPaymentId] = useState<number | null>(null)

  const wholesale = c.type === 'Wholesale'
  const listPath = wholesale ? '/customers/wholesale' : '/customers/retail'
  const canStatement = can(P.AccountsView)
  const canPrices = wholesale && can(P.PricingManage, P.WholesaleManage)
  const canPayments = can(P.AccountsView, P.PaymentsManage)
  const rawTab = params.get('tab') as TabKey | null
  const tab: TabKey = rawTab === 'statement' && canStatement ? 'statement' : rawTab === 'prices' && canPrices ? 'prices' : 'overview'
  const setTab = (next: string) =>
    setParams((prev) => {
      const p = new URLSearchParams(prev)
      if (next === 'overview') p.delete('tab')
      else p.set('tab', next)
      return p
    }, { replace: true })

  const remove = useMutation({
    mutationFn: () => customersApi.delete(c.id),
    onSuccess: async () => {
      toast.success(`${c.displayName} silindi.`)
      await invalidateBusinessData()
      navigate(listPath)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const askDelete = async () => {
    const ok = await confirm({
      title: `${c.displayName} silinsin mi?`,
      description: 'Müşteri listelerden kaldırılır; geçmiş satış ve cari kayıtları raporlarda korunur. Cari bakiyesi ya da açık siparişi olan müşteri silinemez.',
      confirmText: 'Sil',
      destructive: true,
    })
    if (ok) remove.mutate()
  }

  const contact = [c.code, c.phone, c.email, [c.district, c.city].filter(Boolean).join(' / ')].filter(Boolean).join(' · ')

  return (
    <div className="space-y-5">
      <PageHeader
        back={{ to: listPath, label: wholesale ? 'Toptan müşteriler' : 'Perakende müşteriler' }}
        title={c.displayName}
        badge={
          <>
            <StatusBadge tone="neutral" dot={false}>{customerTypeLabels[c.type]}</StatusBadge>
            <SegmentBadge segment={c.analytics.segment} className="h-6 px-2.5 text-xs" />
            {!c.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
          </>
        }
        description={contact || undefined}
        actions={
          <>
            {can(P.PaymentsManage) && (
              <Button onClick={() => setCollectOpen(true)}>
                <HandCoins /> Tahsilat al
              </Button>
            )}
            {wholesale && can(P.WholesaleManage) && (
              <Button variant="outline" asChild>
                <Link to={`/orders/new?customerId=${c.id}`}><ShoppingCart /> Yeni sipariş</Link>
              </Button>
            )}
            {can(P.CustomersManage) && (
              <Button variant="outline" onClick={() => setEditOpen(true)}>
                <Pencil /> Düzenle
              </Button>
            )}
            {(canStatement || canPayments || can(P.CustomersManage)) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label="Diğer işlemler"><MoreHorizontal /></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  {canStatement && (
                    <DropdownMenuItem asChild>
                      <Link to={`/finance/transactions?customerId=${c.id}`}><ArrowRightLeft /> Cari hareketler</Link>
                    </DropdownMenuItem>
                  )}
                  {canPayments && (
                    <DropdownMenuItem asChild>
                      <Link to={`/finance/collections?customerId=${c.id}`}><HandCoins /> Tüm tahsilatları</Link>
                    </DropdownMenuItem>
                  )}
                  {can(P.CustomersManage) && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" disabled={remove.isPending} onSelect={() => void askDelete()}>
                        <Trash2 /> Müşteriyi sil
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </>
        }
      />

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        {(canStatement || canPrices) && (
          <div className="-mx-4 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:px-0">
            <TabsList>
              <TabsTrigger value="overview">Genel</TabsTrigger>
              {canStatement && <TabsTrigger value="statement">Ekstre</TabsTrigger>}
              {canPrices && (
                <TabsTrigger value="prices">
                  Özel fiyatlar{c.specialPriceCount > 0 && <span className="ml-1 text-muted-foreground tabular">{c.specialPriceCount}</span>}
                </TabsTrigger>
              )}
            </TabsList>
          </div>
        )}

        <TabsContent value="overview" className="space-y-5">
          <Overview customer={c} onCollect={can(P.PaymentsManage) ? () => setCollectOpen(true) : undefined} onPayment={canPayments ? setPaymentId : undefined} />
        </TabsContent>
        {canStatement && (
          <TabsContent value="statement">
            {tab === 'statement' && <StatementTab customer={c} onPaymentClick={canPayments ? setPaymentId : undefined} />}
          </TabsContent>
        )}
        {canPrices && (
          <TabsContent value="prices">
            {tab === 'prices' && <SpecialPricesTab customer={c} />}
          </TabsContent>
        )}
      </Tabs>

      <CustomerFormDialog open={editOpen} onOpenChange={setEditOpen} type={c.type} customer={c} />
      <CollectionDialog open={collectOpen} onOpenChange={setCollectOpen} customerId={c.id} customerName={c.displayName} onDone={(p) => setPaymentId(p.payment.id)} />
      <PaymentDetailSheet paymentId={paymentId} onOpenChange={(open) => !open && setPaymentId(null)} />
    </div>
  )
}

function Overview({ customer: c, onCollect, onPayment }: { customer: CustomerDetail; onCollect?: () => void; onPayment?: (id: number) => void }) {
  const { can } = useAuth()
  const a = c.analytics
  const money = useKpiMoney()
  const wholesale = c.type === 'Wholesale'
  const showProfit = can(P.CostsView) && a.grossProfit !== null
  const creditUsed = a.creditLimit > 0 ? Math.min(100, Math.max(0, (a.balance / a.creditLimit) * 100)) : null

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Toplam ciro"
          value={money(a.totalRevenue)}
          icon={CircleDollarSign}
          accent
          hint={showProfit ? `Brüt kâr ${formatMoney(a.grossProfit, { whole: true })}` : a.firstPurchaseAt ? `İlk alışveriş ${formatDate(a.firstPurchaseAt)}` : 'İadeler düşülmüş'}
        />
        <KpiCard
          label={wholesale ? 'Satış belgesi' : 'Alışveriş sayısı'}
          value={formatNumber(a.orderCount)}
          icon={Hash}
          hint={a.firstPurchaseAt ? `${formatDate(a.firstPurchaseAt)} tarihinden beri` : 'Henüz alışveriş yok'}
        />
        <KpiCard label="Ortalama sepet" value={a.orderCount > 0 ? money(a.averageOrder) : '—'} icon={ShoppingBag} hint="Belge başına ciro" />
        <KpiCard
          label="Son alışveriş"
          value={a.lastPurchaseAt ? formatRelative(a.lastPurchaseAt) : '—'}
          icon={Clock}
          hint={a.lastPurchaseAt ? formatDate(a.lastPurchaseAt) : undefined}
          className={cn(a.daysSinceLastPurchase !== null && a.daysSinceLastPurchase > 60 && 'border-warning/40')}
        />
        <KpiCard
          label="Güncel bakiye"
          value={money(Math.abs(a.balance))}
          icon={Wallet}
          hint={balanceLabel('Customer', a.balance)}
          className={cn(a.overdueAmount > 0 && 'border-danger/30')}
        />
        <KpiCard
          label="Vadesi geçmiş"
          value={<span className={cn(a.overdueAmount > 0 && 'text-danger')}>{money(a.overdueAmount)}</span>}
          icon={CalendarClock}
          hint={a.overdueAmount > 0 ? `${c.openInvoices.filter((i) => (i.daysOverdue ?? 0) > 0).length} belge gecikmede` : 'Geciken ödeme yok'}
        />
        <KpiCard label="Vadesi yaklaşan" value={money(a.dueSoonAmount)} icon={Receipt} hint="Yakın günlerde vadesi dolacak" />
        <KpiCard
          label={a.creditLimit > 0 ? 'Kullanılabilir limit' : 'Toplam tahsil edilen'}
          value={a.creditLimit > 0 ? <span className={cn((a.creditAvailable ?? 0) < 0 && 'text-danger')}>{money(a.creditAvailable)}</span> : money(a.totalPaid)}
          icon={a.creditLimit > 0 ? ShieldCheck : TrendingUp}
          hint={a.creditLimit > 0 ? `Limit ${formatMoney(a.creditLimit, { whole: true })} · %${formatNumber(creditUsed ?? 0, 0)} kullanımda` : 'Tahsilat + POS ödemeleri'}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <MonthlyRevenueCard customer={c} className="xl:col-span-2" />
        <InfoCard customer={c} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <OpenInvoicesCard customer={c} onCollect={onCollect} />
        <TopProductsCard customer={c} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <RecentSalesCard customer={c} />
        <RecentPaymentsCard customer={c} onPayment={onPayment} />
      </div>
    </>
  )
}

function MonthlyRevenueCard({ customer: c, className }: { customer: CustomerDetail; className?: string }) {
  const total = c.monthlyRevenue.reduce((s, m) => s + m.amount, 0)
  const color = CHANNEL_COLORS[c.type]
  return (
    <SectionCard title="Aylık ciro" description={`Son 12 ay · toplam ${formatMoney(total, { whole: true })} · KDV dahil, iadeler düşülmüş`} className={className}>
      {total === 0 ? (
        <EmptyState compact title="Son 12 ayda alışveriş yok." />
      ) : (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={c.monthlyRevenue} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="month" {...axisProps} tickFormatter={(v) => formatChartDate(v, 'month')} interval="preserveStartEnd" minTickGap={8} />
              <YAxis {...axisProps} tickFormatter={compactMoney} width={52} />
              <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltip labelFormatter={dateLabel('month')} />} />
              <Bar dataKey="amount" name="Ciro" fill={color} radius={[4, 4, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </SectionCard>
  )
}

function InfoCard({ customer: c }: { customer: CustomerDetail }) {
  const wholesale = c.type === 'Wholesale'
  const person = [c.firstName, c.lastName].filter(Boolean).join(' ')
  const address = [c.address, [c.district, c.city].filter(Boolean).join(' / ')].filter(Boolean).join(', ')
  return (
    <SectionCard title="Müşteri bilgileri">
      <DetailList
        columns={1}
        items={[
          { label: 'Yetkili', value: person, hidden: !wholesale || !person },
          { label: 'Telefon', value: c.phone ? <a href={`tel:${c.phone.replace(/\s/g, '')}`} className="hover:underline">{c.phone}</a> : null, hidden: !c.phone },
          { label: 'E-posta', value: c.email ? <a href={`mailto:${c.email}`} className="break-all hover:underline">{c.email}</a> : null, hidden: !c.email },
          { label: 'Adres', value: address, hidden: !address },
          { label: 'Vergi dairesi / no', value: [c.taxOffice, c.taxNumber].filter(Boolean).join(' · '), hidden: !c.taxOffice && !c.taxNumber },
          { label: 'Fiyat listesi', value: c.priceListName ?? (wholesale ? 'Varsayılan toptan liste' : 'Etiket fiyatı') },
          { label: 'Vade', value: c.paymentTermDays > 0 ? `${c.paymentTermDays} gün` : 'Peşin' },
          { label: 'Risk limiti', value: c.creditLimit > 0 ? formatMoney(c.creditLimit) : 'Limitsiz' },
          { label: 'Kayıt tarihi', value: formatDate(c.createdAt) },
          { label: 'Notlar', value: <span className="font-normal whitespace-pre-line">{c.notes}</span>, hidden: !c.notes },
        ]}
      />
    </SectionCard>
  )
}

function dueText(dueDate: string | null, daysOverdue: number | null) {
  if (!dueDate) return { text: 'Vadesiz', tone: 'muted' as const }
  if (daysOverdue && daysOverdue > 0) return { text: `${daysOverdue} gün gecikti`, tone: 'danger' as const }
  const left = differenceInCalendarDays(parseISO(dueDate), new Date())
  if (left <= 0) return { text: 'Bugün', tone: 'warning' as const }
  return { text: `${left} gün kaldı`, tone: left <= 7 ? ('warning' as const) : ('muted' as const) }
}

function OpenInvoicesCard({ customer: c, onCollect }: { customer: CustomerDetail; onCollect?: () => void }) {
  const total = c.openInvoices.reduce((s, i) => s + i.remaining, 0)
  return (
    <SectionCard
      title="Açık faturalar"
      description={c.openInvoices.length > 0 ? `${c.openInvoices.length} belge · toplam açık ${formatMoney(total)}` : 'Ödenmemiş satış belgeleri'}
      actions={onCollect && c.openInvoices.length > 0 && <Button size="sm" variant="outline" onClick={onCollect}><HandCoins /> Tahsilat al</Button>}
      flush
    >
      {c.openInvoices.length === 0 ? (
        <EmptyState compact title="Açık fatura yok." description="Tüm satış belgeleri ödenmiş." />
      ) : (
        <ul className="divide-y">
          {c.openInvoices.map((i) => {
            const due = dueText(i.dueDate, i.daysOverdue)
            return (
              <li key={i.saleId}>
                <Link to={`/sales/${i.saleId}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/50">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {i.saleNo}
                      {i.orderNo && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{i.orderNo}</span>}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {formatDate(i.saleDate)}{i.dueDate && ` · vade ${formatDate(i.dueDate)}`}
                    </span>
                  </span>
                  <span className="text-right text-sm tabular">
                    <span className={cn('block font-medium', due.tone === 'danger' && 'text-danger')}>{formatMoney(i.remaining)}</span>
                    <span className={cn('block text-xs', due.tone === 'danger' ? 'text-danger' : due.tone === 'warning' ? 'text-warning' : 'text-muted-foreground')}>
                      {due.text}
                    </span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}

function TopProductsCard({ customer: c }: { customer: CustomerDetail }) {
  const { can } = useAuth()
  const canLink = can(P.ProductsView, P.StockView)
  // Varyanttan ürün sayfasına bağlantı için ürün kimliği (DTO'da yalnız varyant kimliği var).
  const variants = useQueries({
    queries: c.topProducts.map((p) => ({
      queryKey: [keys.variants, p.productVariantId],
      queryFn: () => variantsApi.get(p.productVariantId),
      enabled: canLink,
      staleTime: 5 * 60_000,
    })),
  })
  const max = Math.max(1, ...c.topProducts.map((p) => p.quantity))
  return (
    <SectionCard title="En çok aldığı ürünler" description="Adet · tüm zamanlar, iadeler düşülmüş">
      {c.topProducts.length === 0 ? (
        <EmptyState compact title="Henüz ürün alımı yok." />
      ) : (
        <ul className="space-y-3.5">
          {c.topProducts.map((p, i) => {
            const productId = variants[i]?.data?.productId
            return (
              <li key={p.productVariantId}>
                <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="w-4 shrink-0 text-xs text-muted-foreground tabular">{i + 1}</span>
                    {productId ? (
                      <Link to={`/products/${productId}`} className="truncate hover:underline">{p.displayName}</Link>
                    ) : (
                      <span className="truncate">{p.displayName}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-right tabular">
                    <span className="font-medium">{formatNumber(p.quantity)} adet</span>
                    <span className="ml-2 hidden text-xs text-muted-foreground sm:inline">{formatMoney(p.revenue, { compact: true })}</span>
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full" style={{ width: `${Math.max(3, (p.quantity / max) * 100)}%`, background: SERIES.blue }} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}

function RecentSalesCard({ customer: c }: { customer: CustomerDetail }) {
  return (
    <SectionCard title="Son satışlar" description="En yeni 10 belge" flush>
      {c.recentSales.length === 0 ? (
        <EmptyState compact title="Henüz satış yok." />
      ) : (
        <ul className="divide-y">
          {c.recentSales.map((s) => (
            <li key={s.id}>
              <Link to={`/sales/${s.id}`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-muted/50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{s.saleNo}</span>
                  <span className="block text-xs text-muted-foreground">{formatDateTime(s.saleDate)} · {channelLabels[s.channel]}</span>
                </span>
                <span className="hidden sm:block"><LabelBadge value={s.status} map={saleStatusLabels} /></span>
                <span className="text-right text-sm tabular">
                  <span className="block font-medium">{formatMoney(s.grandTotal)}</span>
                  {s.remaining > 0 ? (
                    <span className="block text-xs text-warning">açık {formatMoney(s.remaining, { whole: true })}</span>
                  ) : (
                    <span className="block text-xs text-muted-foreground">ödendi</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function RecentPaymentsCard({ customer: c, onPayment }: { customer: CustomerDetail; onPayment?: (id: number) => void }) {
  return (
    <SectionCard
      title="Son ödemeler"
      description="Tahsilatlar ve iade dekontları"
      flush
      actions={onPayment && <Button variant="ghost" size="sm" asChild><Link to={`/finance/collections?customerId=${c.id}`}>Tümü</Link></Button>}
    >
      {c.recentPayments.length === 0 ? (
        <EmptyState compact title="Henüz tahsilat yok." />
      ) : (
        <ul className="divide-y">
          {c.recentPayments.map((p) => {
            const body = (
              <>
                <span className="min-w-0 flex-1 text-left">
                  <span className={cn('block truncate text-sm font-medium', p.isCancelled && 'text-muted-foreground line-through')}>{p.paymentNo}</span>
                  <span className="block text-xs text-muted-foreground">
                    {formatDateTime(p.paymentDate)} · {p.isCreditNote ? 'İade dekontu' : paymentMethodLabels[p.method]}
                  </span>
                </span>
                {p.isCancelled && <StatusBadge tone="danger">İptal</StatusBadge>}
                <span className={cn('text-right text-sm font-medium tabular', p.isCancelled && 'text-muted-foreground line-through')}>{formatMoney(p.amount)}</span>
              </>
            )
            return (
              <li key={p.id}>
                {onPayment ? (
                  <button type="button" className="flex w-full items-center gap-3 px-5 py-2.5 hover:bg-muted/50" onClick={() => onPayment(p.id)}>
                    {body}
                  </button>
                ) : (
                  <div className="flex items-center gap-3 px-5 py-2.5">{body}</div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex items-center justify-between gap-3 border-t px-5 py-3 text-sm">
        <span className="text-muted-foreground">Güncel bakiye</span>
        <BalanceAmount type="Customer" balance={c.analytics.balance} overdue={c.analytics.overdueAmount} />
      </div>
    </SectionCard>
  )
}
