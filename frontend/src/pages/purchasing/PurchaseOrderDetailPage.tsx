import { useMutation, useQuery } from '@tanstack/react-query'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import { AlertTriangle, Ban, FileText, Info, Loader2, PackageCheck, Pencil, Printer, Send } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { DetailList, MiniStat, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatQuantity } from '@/lib/format'
import { purchaseStatusLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, purchasingApi } from '@/services'
import type { PurchaseOrderDetail, PurchaseOrderItem } from '@/types'
import { PurchaseOrderDialog } from './components/PurchaseOrderDialog'
import { PurchaseOrderPrint } from './components/PurchaseOrderPrint'
import { ReceivedBar } from './components/PurchaseOrdersTable'
import { ReceiptSheet } from './components/ReceiptSheet'
import { ReceiveDialog } from './components/ReceiveDialog'

export default function PurchaseOrderDetailPage() {
  const { id } = useParams()
  const orderId = Number(id)
  const query = useQuery({
    queryKey: [keys.purchasing, 'order', orderId],
    queryFn: () => purchasingApi.order(orderId),
    enabled: Number.isFinite(orderId) && orderId > 0,
  })
  usePageTitle(query.data ? query.data.orderNo : 'Satın alma siparişi')

  if (!Number.isFinite(orderId) || orderId <= 0 || query.isError) {
    const notFound = !Number.isFinite(orderId) || (query.error instanceof ApiError && query.error.status === 404)
    return (
      <div>
        <PageHeader title="Satın alma siparişi" back={{ to: '/purchasing', label: 'Satın alma' }} />
        <div className="rounded-xl border bg-card shadow-soft">
          {notFound ? (
            <EmptyState title="Sipariş bulunamadı." description="Sipariş silinmiş ya da bağlantı hatalı olabilir." action={<Button asChild size="sm" variant="outline"><Link to="/purchasing">Siparişlere dön</Link></Button>} />
          ) : (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          )}
        </div>
      </div>
    )
  }
  if (!query.data) return <PageSkeleton />
  return <OrderView order={query.data} />
}

function OrderView({ order }: { order: PurchaseOrderDetail }) {
  const { can } = useAuth()
  const confirm = useConfirm()
  const canManage = can(P.PurchasingManage)
  // Alış fiyatları satın alma belgesinin parçasıdır: satın alma yetkilisi görür (ürün maliyeti/kâr ayrı yetkidir).
  const showCost = can(P.CostsView, P.PurchasingView)
  const [editOpen, setEditOpen] = useState(false)
  const [receiveOpen, setReceiveOpen] = useState(false)
  const [receiptId, setReceiptId] = useState<number | null>(null)

  const place = useMutation({
    mutationFn: () => purchasingApi.place(order.id),
    onSuccess: async (o) => {
      toast.success(`${o.orderNo} siparişi verildi.`, { description: 'Tedarikçiye iletmek için sipariş formunu yazdırabilirsiniz.' })
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const cancel = useMutation({
    mutationFn: () => purchasingApi.cancel(order.id),
    onSuccess: async (o) => {
      toast.success(`${o.orderNo} iptal edildi.`)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const today = new Date()
  const open = order.status === 'Ordered' || order.status === 'PartiallyReceived'
  const lateDays = open && order.expectedDate ? differenceInCalendarDays(today, parseISO(order.expectedDate)) : 0
  const totalQty = order.items.reduce((s, i) => s + i.quantity, 0)
  const receivedQty = order.items.reduce((s, i) => s + Math.min(i.receivedQuantity, i.quantity), 0)
  const receivedPercent = totalQty > 0 ? (receivedQty / totalQty) * 100 : 0
  const canCancel = canManage && order.receipts.length === 0 && order.status !== 'Received' && order.status !== 'Cancelled'
  // Maliyet yetkisi olmayan kullanıcıya fiyatlar 0 gelir; düzenlerse fiyatlar sıfırlanır. Bu yüzden düzenleme maliyet yetkisi ister.
  const canEdit = canManage && order.canEdit && showCost
  const canReceive = canManage && order.canReceive
  const busy = place.isPending || cancel.isPending

  const onPlace = async () => {
    const ok = await confirm({
      title: 'Sipariş verilsin mi?',
      description: `${order.orderNo} tedarikçiye verilmiş olarak işaretlenecek ve teslimat beklenmeye başlanacak. Sistem tedarikçiye otomatik ileti göndermez; sipariş formunu yazdırıp iletebilirsiniz.`,
      confirmText: 'Siparişi ver',
    })
    if (ok) place.mutate()
  }
  const onCancel = async () => {
    const ok = await confirm({
      title: 'Sipariş iptal edilsin mi?',
      description: `${order.orderNo} iptal edilecek. Bu işlem geri alınamaz; gerekirse yeni sipariş açmanız gerekir.`,
      confirmText: 'Siparişi iptal et',
      destructive: true,
    })
    if (ok) cancel.mutate()
  }

  const columns: DataColumn<PurchaseOrderItem>[] = [
    {
      key: 'material',
      header: 'Malzeme',
      mobile: 'title',
      cell: (i) => (
        <div className="min-w-0">
          <Link to={`/materials/${i.materialId}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{i.materialName}</Link>
          <div className="text-xs text-muted-foreground">{i.materialCode}</div>
        </div>
      ),
    },
    { key: 'ordered', header: 'Sipariş', align: 'right', cell: (i) => <span className="tabular">{formatQuantity(i.quantity, unitLabels[i.unit])}</span> },
    {
      key: 'received',
      header: 'Teslim alınan',
      align: 'right',
      cell: (i) => (
        <span className={cn('tabular', i.receivedQuantity >= i.quantity ? 'text-success' : i.receivedQuantity > 0 && 'text-warning')}>
          {formatQuantity(i.receivedQuantity, unitLabels[i.unit])}
        </span>
      ),
    },
    {
      key: 'remaining',
      header: 'Kalan',
      align: 'right',
      cell: (i) => <span className={cn('tabular', i.remainingQuantity > 0 ? 'font-medium' : 'text-muted-foreground')}>{formatQuantity(i.remainingQuantity, unitLabels[i.unit])}</span>,
    },
    ...(showCost
      ? [
          { key: 'price', header: 'Birim fiyat', align: 'right' as const, hideBelow: 'lg' as const, cell: (i: PurchaseOrderItem) => <span className="tabular">{formatMoney(i.unitPrice)}</span> },
          { key: 'vat', header: 'KDV', align: 'right' as const, hideBelow: 'xl' as const, mobile: 'hidden' as const, cell: (i: PurchaseOrderItem) => <span className="tabular">%{formatNumber(i.vatRate)}</span> },
          { key: 'total', header: 'Tutar', align: 'right' as const, mobile: 'value' as const, cell: (i: PurchaseOrderItem) => <span className="font-medium tabular">{formatMoney(i.lineTotal)}</span> },
        ]
      : []),
  ]

  return (
    <>
      <div className="space-y-4 print:hidden">
        <PageHeader
          back={{ to: '/purchasing', label: 'Satın alma' }}
          title={order.orderNo}
          badge={
            <>
              <LabelBadge value={order.status} map={purchaseStatusLabels} />
              {lateDays > 0 && <StatusBadge tone="danger">Gecikti</StatusBadge>}
            </>
          }
          description={
            <>
              <Link to={`/suppliers/${order.supplierId}`} className="font-medium text-foreground hover:underline">{order.supplierName}</Link>
              {' · '}{formatDate(order.orderDate)} tarihli sipariş
            </>
          }
          actions={
            <>
              <Button variant="outline" onClick={() => window.print()}><Printer /> Yazdır</Button>
              {canEdit && <Button variant="outline" onClick={() => setEditOpen(true)} disabled={busy}><Pencil /> Düzenle</Button>}
              {canCancel && (
                <Button variant="destructive" onClick={() => void onCancel()} disabled={busy}>
                  {cancel.isPending ? <Loader2 className="animate-spin" /> : <Ban />} İptal et
                </Button>
              )}
              {canManage && order.status === 'Draft' && (
                <Button onClick={() => void onPlace()} disabled={busy}>
                  {place.isPending ? <Loader2 className="animate-spin" /> : <Send />} Siparişi ver
                </Button>
              )}
              {canReceive && order.status !== 'Draft' && (
                <Button onClick={() => setReceiveOpen(true)} disabled={busy}><PackageCheck /> Mal kabul</Button>
              )}
            </>
          }
        />

        {order.status === 'Draft' && (
          <Alert>
            <Info />
            <AlertTitle>Bu sipariş taslak.</AlertTitle>
            <AlertDescription>
              Kontrol edip “Siparişi ver” ile onaylayın. Malzeme sipariş verilmeden geldiyse{' '}
              {canReceive ? (
                <button type="button" className="font-medium text-foreground underline" onClick={() => setReceiveOpen(true)}>doğrudan mal kabul</button>
              ) : 'doğrudan mal kabul'}{' '}
              de yapabilirsiniz.
            </AlertDescription>
          </Alert>
        )}
        {lateDays > 0 && (
          <Alert className="border-danger/30 bg-danger-soft/40">
            <AlertTriangle className="text-danger" />
            <AlertTitle>Teslimat {lateDays} gün gecikti.</AlertTitle>
            <AlertDescription>Beklenen teslim tarihi {formatDate(order.expectedDate)} idi. Tedarikçiyle iletişime geçmeniz önerilir.</AlertDescription>
          </Alert>
        )}
        {order.status === 'PartiallyReceived' && (
          <Alert>
            <Info />
            <AlertDescription>Sipariş kısmen teslim alındı. Kalan kalemler geldikçe yeniden “Mal kabul” yapabilirsiniz.</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MiniStat label="Kalem" value={formatNumber(order.items.length)} />
          <div className="rounded-xl border bg-card px-4 py-3 shadow-soft">
            <div className="text-xs text-muted-foreground">Teslim alınan</div>
            <div className="mt-2"><ReceivedBar percent={receivedPercent} muted={order.status === 'Cancelled'} /></div>
          </div>
          <MiniStat label="Mal kabul" value={`${formatNumber(order.receipts.length)} belge`} />
          {showCost ? <MiniStat label="Genel toplam" value={formatMoney(order.grandTotal)} tone="gold" /> : <MiniStat label="Depo" value={order.warehouseName} />}
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="min-w-0 space-y-4 lg:col-span-2">
            <SectionCard title="Kalemler" description={`${order.items.length} malzeme · sipariş, teslim alınan ve kalan miktarlar`} flush>
              <DataTable columns={columns} data={order.items} getRowId={(i) => i.id} className="rounded-none border-0 shadow-none" />
              {showCost && (
                <div className="flex justify-end border-t px-4 py-3">
                  <dl className="w-full max-w-72 space-y-1 text-sm">
                    <div className="flex justify-between text-muted-foreground"><dt>Ara toplam</dt><dd className="text-foreground tabular">{formatMoney(order.netTotal)}</dd></div>
                    <div className="flex justify-between text-muted-foreground"><dt>KDV</dt><dd className="text-foreground tabular">{formatMoney(order.vatTotal)}</dd></div>
                    <div className="flex justify-between border-t pt-1.5 text-base font-semibold"><dt>Genel toplam</dt><dd className="tabular">{formatMoney(order.grandTotal)}</dd></div>
                  </dl>
                </div>
              )}
            </SectionCard>
          </div>

          <div className="min-w-0 space-y-4">
            <SectionCard title="Sipariş bilgileri">
              <DetailList
                columns={1}
                items={[
                  { label: 'Tedarikçi', value: <Link to={`/suppliers/${order.supplierId}`} className="hover:underline">{order.supplierName}</Link> },
                  { label: 'Teslim alınacak depo', value: order.warehouseName },
                  { label: 'Sipariş tarihi', value: formatDateTime(order.orderDate) },
                  {
                    label: 'Beklenen teslim',
                    value: (
                      <span className={cn(lateDays > 0 && 'text-danger')}>
                        {formatDate(order.expectedDate)}
                        {lateDays > 0 && ` · ${lateDays} gün gecikti`}
                      </span>
                    ),
                  },
                  { label: 'Oluşturan', value: order.createdBy ?? '—' },
                  { label: 'Not', value: <span className="whitespace-pre-wrap">{order.notes}</span>, hidden: !order.notes },
                ]}
              />
            </SectionCard>

            <SectionCard
              title="Mal kabuller"
              description="Bu siparişe bağlı teslimatlar"
              flush
              actions={canReceive && order.status !== 'Draft' ? <Button size="sm" variant="outline" onClick={() => setReceiveOpen(true)}><PackageCheck /> Mal kabul</Button> : undefined}
            >
              {order.receipts.length === 0 ? (
                <EmptyState compact icon={FileText} title="Henüz mal kabul yapılmadı." description={order.status === 'Cancelled' ? 'Sipariş iptal edildi.' : 'Malzeme geldiğinde “Mal kabul” ile stoğa alın.'} />
              ) : (
                <ul className="divide-y">
                  {order.receipts.map((r) => (
                    <li key={r.id}>
                      <button type="button" onClick={() => setReceiptId(r.id)} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-muted/50">
                        <div className="min-w-0">
                          <div className="font-medium tabular">{r.receiptNo}</div>
                          <div className="text-xs text-muted-foreground">
                            {formatDateTime(r.receiptDate)}{r.supplierInvoiceNo && ` · Fatura ${r.supplierInvoiceNo}`}
                          </div>
                        </div>
                        {showCost && <span className="shrink-0 font-medium tabular">{formatMoney(r.grandTotal)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      </div>

      <PurchaseOrderPrint order={order} showPrices={showCost} />

      {canEdit && <PurchaseOrderDialog open={editOpen} onOpenChange={setEditOpen} order={order} />}
      {canReceive && <ReceiveDialog open={receiveOpen} onOpenChange={setReceiveOpen} order={order} onDone={(r) => setReceiptId(r.id)} />}
      <ReceiptSheet receiptId={receiptId} onOpenChange={(o) => !o && setReceiptId(null)} />
    </>
  )
}
