import { useMutation, useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, Banknote, CheckCircle2, ChevronRight, ClipboardCheck, Gift, Loader2, MoreHorizontal, PackageCheck, PackageOpen, Pencil, Phone,
  Plus, Printer, Truck, XCircle,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DetailList, MiniStat, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { CollectionDialog } from '@/components/finance/PaymentDialogs'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatCases, formatDate, formatDateTime, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { orderStatusLabels, paymentMethodLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { todayIso } from '@/pages/sales/components/list-params'
import { keys, ordersApi } from '@/services'
import type { WholesaleOrderDetail, WholesaleOrderItem, WholesaleOrderStatus } from '@/types'
import { OrderPrintView } from './components/OrderPrintView'
import { OrderTimeline } from './components/OrderTimeline'
import { ShipDialog } from './components/ShipDialog'
import { OPEN_STATUSES, isDeliveryLate, orderPaymentState, transitionAllowed, transitionLabels } from './components/order-utils'

export default function OrderDetailPage() {
  const { id } = useParams()
  const orderId = Number(id)
  const valid = Number.isInteger(orderId) && orderId > 0
  const query = useQuery({
    queryKey: [keys.orders, 'detail', orderId],
    queryFn: () => ordersApi.get(orderId),
    enabled: valid,
  })
  usePageTitle(query.data?.orderNo ?? 'Sipariş')

  if (!valid || query.isError) {
    return (
      <div>
        <PageHeader title="Sipariş" back={{ to: '/orders', label: 'Toptan siparişler' }} />
        <div className="rounded-xl border bg-card shadow-soft">
          <ErrorState message={valid ? errorMessage(query.error) : 'Geçersiz sipariş numarası.'} onRetry={valid ? () => void query.refetch() : undefined} />
        </div>
      </div>
    )
  }
  if (!query.data) return <PageSkeleton />
  return <OrderView order={query.data} />
}

const transitionIcons: Partial<Record<WholesaleOrderStatus, typeof CheckCircle2>> = {
  Confirmed: ClipboardCheck,
  Preparing: PackageOpen,
  Ready: PackageCheck,
  Delivered: CheckCircle2,
}

function OrderView({ order }: { order: WholesaleOrderDetail }) {
  const { can } = useAuth()
  const confirm = useConfirm()
  const [shipOpen, setShipOpen] = useState(false)
  const [collectOpen, setCollectOpen] = useState(false)
  const reasonRef = useRef('')
  const showCost = can(P.CostsView)
  const today = todayIso()
  const isOpen = OPEN_STATUSES.includes(order.status)
  const late = isDeliveryLate(order.status, order.requestedDeliveryDate, today)
  const shippedQty = order.items.reduce((s, i) => s + i.shippedQuantity, 0)
  const shippedPct = order.totalQuantity > 0 ? (shippedQty / order.totalQuantity) * 100 : 0

  const transitions = order.allowedTransitions.filter((t) => t !== 'Cancelled' && transitionAllowed(t, can))
  const canCancel = order.allowedTransitions.includes('Cancelled') && can(P.WholesaleManage)
  const canShip = order.canShip && can(P.WholesaleManage, P.WholesaleFulfill)
  const canEdit = order.canEdit && can(P.WholesaleManage)
  const canCollect = can(P.PaymentsManage) && (order.status !== 'Cancelled' || order.remainingAmount > 0)

  // Birincil (sıradaki) adım: onay → sevk → teslim.
  const primaryTransition: WholesaleOrderStatus | null = transitions.includes('Confirmed')
    ? 'Confirmed'
    : !canShip && transitions.includes('Delivered')
      ? 'Delivered'
      : null
  const secondaryTransitions = transitions.filter((t) => t !== primaryTransition)

  const statusMutation = useMutation({
    mutationFn: (target: WholesaleOrderStatus) => ordersApi.status(order.id, target),
    onSuccess: async (updated) => {
      toast.success(`${updated.orderNo}: ${orderStatusLabels[updated.status][0]}`)
      await invalidateBusinessData()
    },
    onError: (e) => {
      toast.error(errorMessage(e), {
        description: e instanceof ApiError && e.code === 'credit_limit' ? 'Tahsilat alarak ya da müşterinin kredi limitini güncelleyerek tekrar deneyin.' : undefined,
      })
    },
  })

  const cancelMutation = useMutation({
    mutationFn: (reason: string | undefined) => ordersApi.cancel(order.id, reason),
    onSuccess: async (updated) => {
      toast.success(`${updated.orderNo} iptal edildi`)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const runTransition = async (target: WholesaleOrderStatus) => {
    if (target === 'Confirmed') {
      const ok = await confirm({
        title: 'Sipariş onaylansın mı?',
        description: `${order.orderNo} onaylanınca taslağa geri dönmez. Müşterinin kredi limiti kontrol edilir (mevcut borç ${formatMoney(order.customerBalance)} + sipariş ${formatMoney(order.grandTotal)}).`,
        confirmText: 'Onayla',
      })
      if (!ok) return
    }
    if (target === 'Delivered') {
      const ok = await confirm({
        title: 'Teslim edildi olarak işaretlensin mi?',
        description: 'Sipariş kapanır; bu durum geri alınamaz.',
        confirmText: 'Teslim edildi',
      })
      if (!ok) return
    }
    statusMutation.mutate(target)
  }

  const runCancel = async () => {
    reasonRef.current = ''
    const ok = await confirm({
      title: `${order.orderNo} iptal edilsin mi?`,
      destructive: true,
      confirmText: 'Siparişi iptal et',
      cancelText: 'Vazgeç',
      description: (
        <span className="block space-y-3">
          <span className="block">Sipariş iptal edilir; henüz sevk edilmediği için stok ve cari etkilenmez. Bu işlem geri alınamaz.</span>
          <span className="block space-y-1.5 text-left">
            <span className="block text-xs font-medium text-foreground">İptal nedeni (isteğe bağlı)</span>
            <Textarea
              rows={2}
              maxLength={500}
              placeholder="Örn. Müşteri siparişi geri çekti"
              onChange={(e) => {
                reasonRef.current = e.target.value
              }}
            />
          </span>
        </span>
      ),
    })
    if (ok) cancelMutation.mutate(reasonRef.current.trim() || undefined)
  }

  const busy = statusMutation.isPending || cancelMutation.isPending
  const hasMenu = secondaryTransitions.length > 0 || canCancel

  return (
    <div>
      <div className="no-print">
        <PageHeader
          back={{ to: '/orders', label: 'Toptan siparişler' }}
          title={<span className="tabular">{order.orderNo}</span>}
          badge={
            <>
              <LabelBadge value={order.status} map={orderStatusLabels} />
              {order.isPartiallyShipped && <StatusBadge tone="warning">Kısmi sevk</StatusBadge>}
              {late && <StatusBadge tone="danger">Teslim gecikti</StatusBadge>}
            </>
          }
          description={`${order.customerName} · ${formatDateTime(order.orderDate)} · ${order.warehouseName}`}
          actions={
            <>
              <Button variant="outline" onClick={() => window.print()}>
                <Printer /> Yazdır
              </Button>
              {canEdit && (
                <Button variant="outline" asChild>
                  <Link to={`/orders/${order.id}/edit`}><Pencil /> Düzenle</Link>
                </Button>
              )}
              {canCollect && (
                <Button variant="outline" onClick={() => setCollectOpen(true)}>
                  <Banknote /> Tahsilat al
                </Button>
              )}
              {hasMenu && (
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" aria-label="Diğer işlemler" disabled={busy}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {secondaryTransitions.map((t) => {
                      const Icon = transitionIcons[t] ?? CheckCircle2
                      return (
                        <DropdownMenuItem key={t} onSelect={() => void runTransition(t)}>
                          <Icon /> {transitionLabels[t] ?? orderStatusLabels[t][0]} olarak işaretle
                        </DropdownMenuItem>
                      )
                    })}
                    {canCancel && secondaryTransitions.length > 0 && <DropdownMenuSeparator />}
                    {canCancel && (
                      <DropdownMenuItem variant="destructive" onSelect={() => void runCancel()}>
                        <XCircle /> Siparişi iptal et
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {primaryTransition && (
                <Button onClick={() => void runTransition(primaryTransition)} disabled={busy}>
                  {statusMutation.isPending ? <Loader2 className="animate-spin" /> : primaryTransition === 'Confirmed' ? <ClipboardCheck /> : <CheckCircle2 />}
                  {transitionLabels[primaryTransition]}
                </Button>
              )}
              {canShip && (
                <Button onClick={() => setShipOpen(true)} disabled={busy}>
                  <Truck /> Sevk et
                </Button>
              )}
            </>
          }
        />

        {order.status === 'Cancelled' && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
            <XCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              Bu sipariş {order.cancelledAt ? `${formatDateTime(order.cancelledAt)} tarihinde ` : ''}iptal edildi.
              {order.cancelReason && <span className="text-danger/80"> Neden: {order.cancelReason}</span>}
            </span>
          </div>
        )}

        <div className={cn('mb-4 grid grid-cols-2 gap-3 [&>*]:min-w-0', showCost ? 'lg:grid-cols-5' : 'lg:grid-cols-4')}>
          <MiniStat label="Sipariş tutarı" value={formatMoney(order.grandTotal)} />
          <MiniStat label={`Sevk edilen · ${formatPercent(shippedPct, 0)}`} value={formatMoney(order.shippedTotal)} />
          <MiniStat label="Tahsil edilen" value={formatMoney(order.paidAmount)} tone={order.paidAmount > 0 ? 'success' : 'default'} />
          <MiniStat label="Kalan" value={formatMoney(order.remainingAmount)} tone={order.remainingAmount > 0 ? 'gold' : 'default'} />
          {showCost && (
            <MiniStat
              label="Tahmini brüt kâr"
              value={formatMoney(order.estimatedProfit)}
              tone={order.estimatedProfit !== null && order.estimatedProfit < 0 ? 'danger' : 'success'}
              className="col-span-2 lg:col-span-1"
            />
          )}
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="min-w-0 space-y-4 lg:col-span-2">
            <LinesCard order={order} showCost={showCost} isOpen={isOpen} shippedQty={shippedQty} />
            <ShipmentsCard order={order} today={today} canShip={canShip} onShip={() => setShipOpen(true)} />
            <PaymentsCard order={order} canCollect={canCollect} onCollect={() => setCollectOpen(true)} />
          </div>
          <div className="min-w-0 space-y-4">
            <SectionCard title="Durum">
              <OrderTimeline order={order} />
            </SectionCard>
            <CustomerCard order={order} canNewOrder={can(P.WholesaleManage)} />
            <TotalsCard order={order} today={today} />
            {showCost && <ProfitCard order={order} />}
            <SectionCard title="Teslimat">
              <DetailList
                columns={1}
                items={[
                  {
                    label: 'İstenen teslim',
                    value: order.requestedDeliveryDate ? (
                      <span className={cn('tabular', late && 'text-danger')}>
                        {formatDate(order.requestedDeliveryDate)}
                        {late && ' · gecikti'}
                      </span>
                    ) : '—',
                  },
                  { label: 'Sevk deposu', value: order.warehouseName },
                  { label: 'Kargo', value: order.shippingCompany ?? '—' },
                  { label: 'Takip no', hidden: !order.trackingNumber, value: <span className="tabular">{order.trackingNumber}</span> },
                  { label: 'Teslimat adresi', value: <span className="font-normal whitespace-pre-line">{order.shippingAddress || '—'}</span> },
                  { label: 'Not', hidden: !order.notes, value: <span className="font-normal whitespace-pre-line">{order.notes}</span> },
                ]}
              />
            </SectionCard>
          </div>
        </div>
      </div>

      <OrderPrintView order={order} className="hidden print:block" />

      {canShip && <ShipDialog open={shipOpen} onOpenChange={setShipOpen} order={order} />}
      {canCollect && (
        <CollectionDialog
          open={collectOpen}
          onOpenChange={setCollectOpen}
          customerId={order.customerId}
          customerName={order.customerName}
          wholesaleOrderId={order.id}
          defaultAmount={order.remainingAmount > 0 ? order.remainingAmount : undefined}
        />
      )}
    </div>
  )
}

function ItemMeta({ item }: { item: WholesaleOrderItem }) {
  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span className="tabular">{item.sku}</span>
      {item.priceSource && <span className="truncate">· {item.priceSource}</span>}
      {item.isGift && (
        <StatusBadge tone="gold" dot={false} className="h-5 px-1.5">
          <Gift className="size-3" /> Hediye
        </StatusBadge>
      )}
    </div>
  )
}

function ShipCell({ item, isOpen }: { item: WholesaleOrderItem; isOpen: boolean }) {
  const pct = item.quantity > 0 ? Math.min(100, (item.shippedQuantity / item.quantity) * 100) : 0
  const stockShort = isOpen && item.remainingQuantity > 0 && item.availableStock < item.remainingQuantity
  return (
    <div className="min-w-28">
      <div className="text-sm tabular">
        {formatNumber(item.shippedQuantity)} <span className="text-muted-foreground">/ {formatNumber(item.quantity)}</span>
      </div>
      <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', pct >= 100 ? 'bg-success' : 'bg-gold')} style={{ width: `${pct}%` }} />
      </div>
      {item.remainingQuantity > 0 && (
        <div className={cn('mt-1 text-xs tabular', stockShort ? 'text-warning' : 'text-muted-foreground')}>
          kalan {formatNumber(item.remainingQuantity)}
          {isOpen && ` · stok ${formatNumber(item.availableStock)}`}
        </div>
      )}
    </div>
  )
}

function LinesCard({ order, showCost, isOpen, shippedQty }: { order: WholesaleOrderDetail; showCost: boolean; isOpen: boolean; shippedQty: number }) {
  const shortCount = isOpen ? order.items.filter((i) => i.remainingQuantity > 0 && i.availableStock < i.remainingQuantity).length : 0
  return (
    <SectionCard
      title="Satırlar"
      description={`${order.items.length} kalem · ${formatNumber(order.totalQuantity)} adet${order.totalCases > 0 ? ` · ${formatNumber(order.totalCases)} koli` : ''} · sevk edilen ${formatNumber(shippedQty)} adet · fiyatlar ${order.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'}`}
      flush
    >
      {shortCount > 0 && (
        <div className="flex items-start gap-2 border-b bg-warning-soft px-5 py-2.5 text-xs text-warning">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          {shortCount} kalemde {order.warehouseName} deposundaki stok kalan miktarı karşılamıyor. Kısmi sevk yapabilirsiniz.
        </div>
      )}
      <div className="hidden overflow-x-auto scrollbar-thin md:block">
        <table className="w-full text-sm">
          <thead className="bg-surface/70">
            <tr className="border-b text-xs tracking-wide text-muted-foreground uppercase">
              <th className="h-10 px-4 text-left font-medium">Ürün</th>
              <th className="h-10 px-3 text-left font-medium">Sipariş</th>
              <th className="h-10 px-3 text-left font-medium">Sevk</th>
              <th className="h-10 px-3 text-right font-medium">Birim fiyat</th>
              <th className="h-10 px-3 text-right font-medium">KDV</th>
              <th className="h-10 px-4 text-right font-medium">Tutar</th>
            </tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id} className="border-b align-top last:border-0">
                <td className="max-w-64 px-4 py-3">
                  <div className="font-medium">{item.productName}</div>
                  <ItemMeta item={item} />
                </td>
                <td className="px-3 py-3 text-sm tabular">
                  <div className="whitespace-nowrap">{formatNumber(item.quantity)} adet</div>
                  {item.caseSize > 0 && item.quantity >= item.caseSize && (
                    <div className="text-xs text-muted-foreground">{formatCases(item.quantity, item.caseSize).replace(/ \(.*\)$/, '')}</div>
                  )}
                </td>
                <td className="px-3 py-3"><ShipCell item={item} isOpen={isOpen} /></td>
                <td className="px-3 py-3 text-right whitespace-nowrap tabular">
                  <div>{formatMoney(item.unitPrice)}</div>
                  {item.discountPercent > 0 && !item.isGift && <div className="text-xs text-muted-foreground">−{formatPercent(item.discountPercent)} isk.</div>}
                </td>
                <td className="px-3 py-3 text-right whitespace-nowrap tabular">
                  <div>{formatMoney(item.vatAmount)}</div>
                  <div className="text-xs text-muted-foreground">{formatPercent(item.vatRate, 0)}</div>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap tabular">
                  <div className="font-medium">{formatMoney(item.lineTotal)}</div>
                  {showCost && item.estimatedProfit !== null && (
                    <div className={cn('text-xs', item.estimatedProfit < 0 ? 'text-danger' : 'text-muted-foreground')}>kâr {formatMoney(item.estimatedProfit)}</div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y md:hidden">
        {order.items.map((item) => (
          <li key={item.id} className="px-4 py-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium">{item.productName}</div>
                <ItemMeta item={item} />
              </div>
              <div className="shrink-0 text-right font-medium tabular">{formatMoney(item.lineTotal)}</div>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <div>
                <div className="text-muted-foreground">Sipariş</div>
                <div className="tabular">{formatCases(item.quantity, item.caseSize)}</div>
              </div>
              <div>
                <div className="text-muted-foreground">Birim fiyat</div>
                <div className="tabular">{formatMoney(item.unitPrice)}{item.discountPercent > 0 && !item.isGift && ` · −${formatPercent(item.discountPercent)}`}</div>
              </div>
              <div className="col-span-2">
                <div className="mb-0.5 text-muted-foreground">Sevk</div>
                <ShipCell item={item} isOpen={isOpen} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}

function ShipmentsCard({ order, today, canShip, onShip }: { order: WholesaleOrderDetail; today: string; canShip: boolean; onShip: () => void }) {
  return (
    <SectionCard
      title="Sevkiyatlar"
      description="Her sevkiyat bir toptan satış belgesi (fatura) oluşturur"
      flush
      actions={canShip && <Button variant="ghost" size="sm" onClick={onShip}><Truck /> Sevk et</Button>}
    >
      {order.shipments.length === 0 ? (
        <EmptyState
          compact
          icon={Truck}
          title="Henüz sevkiyat yok."
          description={canShip ? 'Sevk ettiğinizde stok düşer, fatura oluşur ve tutar müşterinin carisine vadeli yazılır.' : undefined}
        />
      ) : (
        <ul className="divide-y">
          {order.shipments.map((s) => {
            const overdue = s.remaining > 0 && !!s.dueDate && s.dueDate < today
            return (
              <li key={s.saleId}>
                <Link to={`/sales/${s.saleId}`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-muted-foreground">
                    <Truck className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium tabular">
                      {s.saleNo}
                      {s.invoiceNo && !s.invoiceNo.startsWith('DMO') && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">Fatura {s.invoiceNo}</span>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground tabular">
                      {formatDateTime(s.saleDate)} · {formatNumber(s.quantity)} adet
                      {s.dueDate && <span className={cn(overdue && 'font-medium text-danger')}> · vade {formatDate(s.dueDate)}</span>}
                    </span>
                  </span>
                  <span className="text-right text-sm tabular">
                    <span className="block font-medium">{formatMoney(s.grandTotal)}</span>
                    <span className={cn('block text-xs', s.remaining > 0 ? (overdue ? 'text-danger' : 'text-warning') : 'text-success')}>
                      {s.remaining > 0 ? `açık ${formatMoney(s.remaining)}` : 'ödendi'}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}

function PaymentsCard({ order, canCollect, onCollect }: { order: WholesaleOrderDetail; canCollect: boolean; onCollect: () => void }) {
  const [label, tone] = orderPaymentState({ status: order.status, paidAmount: order.paidAmount, remainingAmount: order.remainingAmount })
  return (
    <SectionCard
      title="Tahsilatlar"
      description={<span className="inline-flex items-center gap-2">Siparişe ve sevkiyat faturalarına yapılan ödemeler <StatusBadge tone={tone}>{label}</StatusBadge></span>}
      flush
      actions={canCollect && <Button variant="ghost" size="sm" onClick={onCollect}><Banknote /> Tahsilat al</Button>}
    >
      {order.payments.length === 0 ? (
        <EmptyState compact icon={Banknote} title="Henüz tahsilat yok." description={canCollect ? 'Peşinat / avans da alabilirsiniz; sevkiyatta faturaya mahsup edilir.' : undefined} />
      ) : (
        <ul className="divide-y">
          {order.payments.map((p) => (
            <li key={p.paymentId} className="flex items-center gap-3 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <span className="tabular">{p.paymentNo}</span>
                  {p.isCreditNote && <StatusBadge tone="info" dot={false} className="h-5 px-1.5">İade alacağı</StatusBadge>}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {formatDateTime(p.paymentDate)} · {p.isCreditNote ? 'Mahsup' : paymentMethodLabels[p.method]}
                </span>
              </span>
              <span className="text-sm font-medium tabular">{formatMoney(p.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function CustomerCard({ order, canNewOrder }: { order: WholesaleOrderDetail; canNewOrder: boolean }) {
  const over = order.customerCreditLimit > 0 && order.customerBalance > order.customerCreditLimit
  return (
    <SectionCard
      title="Müşteri"
      actions={
        canNewOrder && (
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/orders/new?customerId=${order.customerId}`}><Plus /> Yeni sipariş</Link>
          </Button>
        )
      }
    >
      <Link to={`/customers/${order.customerId}`} className="group -m-2 flex items-center gap-3 rounded-lg p-2 hover:bg-muted/60">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{order.customerName}</span>
          {order.customerPhone && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground"><Phone className="size-3" /> {order.customerPhone}</span>
          )}
        </span>
        <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </Link>
      <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">Cari bakiye</dt>
          <dd className={cn('font-medium tabular', order.customerBalance > 0 && 'text-warning')}>{formatMoney(order.customerBalance)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Kredi limiti</dt>
          <dd className={cn('font-medium tabular', over && 'text-danger')}>{order.customerCreditLimit > 0 ? formatMoney(order.customerCreditLimit, { whole: true }) : 'Limitsiz'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Fiyat listesi</dt>
          <dd className="truncate font-medium">{order.priceListName ?? 'Varsayılan'}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">Vade</dt>
          <dd className="font-medium tabular">{order.paymentTermDays} gün</dd>
        </div>
      </dl>
    </SectionCard>
  )
}

function Row({ label, value, strong, tone, hint }: { label: string; value: string; strong?: boolean; tone?: 'danger' | 'success' | 'warning'; hint?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3', strong && 'border-t pt-2.5 text-base font-semibold')}>
      <dt className={cn(!strong && 'text-muted-foreground')}>
        {label}
        {hint && <span className="ml-1 text-xs font-normal text-muted-foreground">{hint}</span>}
      </dt>
      <dd className={cn('tabular', tone === 'danger' && 'text-danger', tone === 'success' && 'text-success', tone === 'warning' && 'text-warning')}>{value}</dd>
    </div>
  )
}

function TotalsCard({ order, today }: { order: WholesaleOrderDetail; today: string }) {
  const overdue = order.remainingAmount > 0 && !!order.dueDate && order.dueDate < today
  return (
    <SectionCard title="Toplamlar">
      <dl className="space-y-2 text-sm">
        <Row label="Ara toplam" hint={order.pricesIncludeVat ? '(KDV dahil)' : '(KDV hariç)'} value={formatMoney(order.grossAmount)} />
        {order.discountTotal > 0 && <Row label="İskonto" value={`−${formatMoney(order.discountTotal)}`} />}
        <Row label="KDV hariç tutar" value={formatMoney(order.netTotal)} />
        <Row label="KDV" value={formatMoney(order.vatTotal)} />
        <Row label="Genel toplam" value={formatMoney(order.grandTotal)} strong />
        <Row label="Sevk edilen (faturalanan)" value={formatMoney(order.shippedTotal)} />
        <Row label="Tahsil edilen" value={formatMoney(order.paidAmount)} tone={order.paidAmount > 0 ? 'success' : undefined} />
        <Row label="Kalan" value={formatMoney(order.remainingAmount)} tone={order.remainingAmount > 0 ? (overdue ? 'danger' : 'warning') : undefined} />
        {order.dueDate && <Row label="İlk vade" value={formatDate(order.dueDate)} tone={overdue ? 'danger' : undefined} hint={overdue ? '(geçti)' : undefined} />}
      </dl>
    </SectionCard>
  )
}

function ProfitCard({ order }: { order: WholesaleOrderDetail }) {
  const margin = order.estimatedProfit !== null && order.netTotal > 0 ? (order.estimatedProfit / order.netTotal) * 100 : null
  return (
    <SectionCard title="Tahmini kârlılık" description="Güncel birim maliyete göre tahmin">
      <dl className="space-y-2 text-sm">
        <Row label="Net satış" value={formatMoney(order.netTotal)} />
        <Row label="Tahmini maliyet" value={formatMoney(order.estimatedCost)} />
        <Row
          label="Tahmini brüt kâr"
          value={formatMoney(order.estimatedProfit)}
          strong
          tone={order.estimatedProfit !== null && order.estimatedProfit < 0 ? 'danger' : 'success'}
        />
        <Row label="Marj" value={formatPercent(margin)} />
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">Kesin kâr, sevkiyat faturalarında düşülen lotların gerçek maliyetinden hesaplanır.</p>
    </SectionCard>
  )
}
