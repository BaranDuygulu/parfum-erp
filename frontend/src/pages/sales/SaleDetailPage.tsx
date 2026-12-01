import { useQuery } from '@tanstack/react-query'
import { Ban, Banknote, Building2, ChevronRight, Gift, Phone, Printer, RotateCcw, Store, User } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DetailList, MiniStat, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { CollectionDialog } from '@/components/finance/PaymentDialogs'
import { SaleReceiptPrintPortal, printSaleReceipt } from '@/components/sales/SaleReceipt'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatCases, formatDate, formatDateTime, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { channelLabels, paymentMethodLabels, saleStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, salesApi } from '@/services'
import type { SaleDetail, SaleItem } from '@/types'
import { CancelSaleDialog } from './components/CancelSaleDialog'
import { EDocumentCard } from './components/EDocumentCard'
import { ReturnDialog } from './components/ReturnDialog'
import { refundMethodLabel, todayIso } from './components/list-params'
import { canCancelSale, canReturnSale, isDemoInvoiceNo, returnableQuantity } from './components/return-rules'

export default function SaleDetailPage() {
  const { id } = useParams()
  const saleId = Number(id)
  const valid = Number.isInteger(saleId) && saleId > 0
  const query = useQuery({
    queryKey: [keys.sales, 'detail', saleId],
    queryFn: () => salesApi.get(saleId),
    enabled: valid,
  })
  usePageTitle(query.data?.saleNo ?? 'Satış')

  if (!valid || query.isError) {
    return (
      <div>
        <PageHeader title="Satış belgesi" back={{ to: '/sales/retail', label: 'Satışlar' }} />
        <div className="rounded-xl border bg-card shadow-soft">
          <ErrorState
            message={valid ? errorMessage(query.error) : 'Geçersiz belge numarası.'}
            onRetry={valid ? () => void query.refetch() : undefined}
          />
        </div>
      </div>
    )
  }
  if (!query.data) return <PageSkeleton />
  return <SaleView sale={query.data} />
}

function SaleView({ sale }: { sale: SaleDetail }) {
  const { can } = useAuth()
  const [returnOpen, setReturnOpen] = useState(false)
  const [collectOpen, setCollectOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const canCancel = can(P.SalesCancel) && canCancelSale(sale)
  const retail = sale.channel === 'Retail'
  const showCost = can(P.CostsView)
  const canReturn = can(P.ReturnsManage) && canReturnSale(sale)
  const canCollect = can(P.PaymentsManage) && !!sale.customerId && sale.remainingAmount > 0 && sale.status !== 'Cancelled'
  const overdue = sale.remainingAmount > 0 && !!sale.dueDate && sale.dueDate < todayIso()
  const totalQty = sale.items.reduce((s, i) => s + i.quantity, 0)

  return (
    <div>
      <PageHeader
        back={{ to: retail ? '/sales/retail' : '/sales/wholesale', label: retail ? 'Perakende satışlar' : 'Toptan satışlar' }}
        title={<span className="tabular">{sale.saleNo}</span>}
        badge={
          <>
            <LabelBadge value={sale.status} map={saleStatusLabels} />
            <StatusBadge tone="muted" dot={false}>
              {retail ? <Store className="size-3" /> : <Building2 className="size-3" />}
              {channelLabels[sale.channel]}
            </StatusBadge>
          </>
        }
        description={`${formatDateTime(sale.saleDate)} · ${sale.warehouseName}${sale.createdBy ? ` · ${sale.createdBy}` : ''}`}
        actions={
          <>
            <Button variant="outline" onClick={printSaleReceipt}>
              <Printer /> Fişi yazdır
            </Button>
            {canCollect && (
              <Button variant="outline" onClick={() => setCollectOpen(true)}>
                <Banknote /> Tahsilat al
              </Button>
            )}
            {canCancel && (
              <Button variant="outline" className="text-danger" onClick={() => setCancelOpen(true)}>
                <Ban /> Satışı iptal et
              </Button>
            )}
            {canReturn && (
              <Button onClick={() => setReturnOpen(true)}>
                <RotateCcw /> İade al
              </Button>
            )}
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:min-w-0">
        <MiniStat label="Genel toplam" value={formatMoney(sale.grandTotal)} />
        <MiniStat label="Ödenen" value={formatMoney(sale.paidAmount)} tone={sale.paidAmount > 0 ? 'success' : 'default'} />
        <MiniStat
          label={overdue ? 'Kalan · vadesi geçti' : 'Kalan'}
          value={formatMoney(sale.remainingAmount)}
          tone={sale.remainingAmount > 0 ? (overdue ? 'danger' : 'gold') : 'default'}
        />
        {sale.returnedAmount > 0 ? (
          <MiniStat label="İade edilen" value={formatMoney(sale.returnedAmount)} tone="danger" />
        ) : (
          <MiniStat label="Ürün" value={`${formatNumber(totalQty)} adet`} />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <LinesCard sale={sale} showCost={showCost} />
          <PaymentsCard sale={sale} />
          <ReturnsCard sale={sale} canReturn={canReturn} onReturn={() => setReturnOpen(true)} />
        </div>

        <div className="min-w-0 space-y-4">
          <TotalsCard sale={sale} overdue={overdue} />
          <CustomerCard sale={sale} />
          <SectionCard title="Belge bilgileri">
            <DetailList
              columns={1}
              items={[
                { label: 'Kanal', value: channelLabels[sale.channel] },
                { label: 'Depo', value: sale.warehouseName },
                { label: retail ? 'Kasiyer' : 'Oluşturan', value: sale.createdBy ?? '—' },
                {
                  label: 'Bağlı sipariş',
                  hidden: !sale.wholesaleOrderId,
                  value: sale.wholesaleOrderId && (
                    <Link to={`/orders/${sale.wholesaleOrderId}`} className="text-foreground underline-offset-4 hover:underline">
                      {sale.orderNo ?? `#${sale.wholesaleOrderId}`}
                    </Link>
                  ),
                },
                {
                  label: 'Fatura no',
                  hidden: !sale.invoiceNo,
                  value: isDemoInvoiceNo(sale.invoiceNo) ? (
                    <span className="tabular text-muted-foreground line-through" title="Eski sürümün demo numarası; resmî fatura değildir.">
                      {sale.invoiceNo}
                    </span>
                  ) : (
                    <span className="tabular">{sale.invoiceNo}</span>
                  ),
                },
                { label: 'Fiyatlar', value: sale.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç' },
                { label: 'Not', hidden: !sale.notes, value: <span className="font-normal whitespace-pre-line">{sale.notes}</span> },
              ]}
            />
          </SectionCard>
          <EDocumentCard saleId={sale.id} />
          {showCost && <ProfitCard sale={sale} />}
        </div>
      </div>

      <SaleReceiptPrintPortal sale={sale} />
      <ReturnDialog open={returnOpen} onOpenChange={setReturnOpen} saleId={sale.id} />
      {canCancel && <CancelSaleDialog sale={sale} open={cancelOpen} onOpenChange={setCancelOpen} />}
      {canCollect && (
        <CollectionDialog
          open={collectOpen}
          onOpenChange={setCollectOpen}
          customerId={sale.customerId!}
          customerName={sale.customerName}
          wholesaleOrderId={sale.wholesaleOrderId ?? undefined}
          defaultAmount={sale.remainingAmount}
        />
      )}
    </div>
  )
}

function LineMeta({ item, wholesale }: { item: SaleItem; wholesale: boolean }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span className="tabular">{item.sku}</span>
      {wholesale && item.caseSize > 0 && item.quantity >= item.caseSize && <span>· {formatCases(item.quantity, item.caseSize)}</span>}
      {item.priceSource && <span className="truncate">· {item.priceSource}</span>}
      {item.referencePrice !== null && item.referencePrice !== item.unitPrice && (
        <span className="text-warning">· referans {formatMoney(item.referencePrice)}</span>
      )}
      {item.isGift && (
        <StatusBadge tone="gold" dot={false} className="h-5 px-1.5">
          <Gift className="size-3" /> Hediye
        </StatusBadge>
      )}
      {item.returnedQuantity > 0 && (
        <StatusBadge tone="danger" dot={false} className="h-5 px-1.5">
          {formatNumber(item.returnedQuantity)} iade
        </StatusBadge>
      )}
      {item.lots.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {item.lots.map((l) => (
            <span key={l.stockLotId} className="rounded border bg-surface px-1.5 py-px text-[11px] tabular" title="Stoktan düşülen lot">
              Lot {l.lotNo}
              {item.lots.length > 1 && <span className="text-muted-foreground"> ×{formatNumber(l.quantity)}</span>}
            </span>
          ))}
        </span>
      )}
    </div>
  )
}

function LinesCard({ sale, showCost }: { sale: SaleDetail; showCost: boolean }) {
  const wholesale = sale.channel === 'Wholesale'
  return (
    <SectionCard
      title="Satırlar"
      description={`${sale.items.length} kalem · birim fiyatlar ${sale.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'}`}
      flush
    >
      {/* Masaüstü: tablo */}
      <div className="hidden overflow-x-auto scrollbar-thin md:block">
        <table className="w-full text-sm">
          <thead className="bg-surface/70">
            <tr className="border-b text-xs tracking-wide text-muted-foreground uppercase">
              <th className="h-10 px-4 text-left font-medium">Ürün</th>
              <th className="h-10 px-3 text-right font-medium">Adet</th>
              <th className="h-10 px-3 text-right font-medium">Birim fiyat</th>
              <th className="h-10 px-3 text-right font-medium">İndirim</th>
              <th className="h-10 px-3 text-right font-medium">KDV</th>
              <th className="h-10 px-4 text-right font-medium">Tutar</th>
              {showCost && <th className="hidden h-10 px-4 text-right font-medium xl:table-cell">Kâr</th>}
            </tr>
          </thead>
          <tbody>
            {sale.items.map((item) => (
              <tr key={item.id} className="border-b align-top last:border-0">
                <td className="max-w-72 px-4 py-3">
                  <div className="font-medium">{item.productName}</div>
                  <LineMeta item={item} wholesale={wholesale} />
                </td>
                <td className="px-3 py-3 text-right whitespace-nowrap tabular">{formatNumber(item.quantity)}</td>
                <td className="px-3 py-3 text-right whitespace-nowrap tabular">{formatMoney(item.unitPrice)}</td>
                <td className="px-3 py-3 text-right whitespace-nowrap tabular">
                  {item.discountAmount > 0 ? (
                    <>
                      <div>−{formatMoney(item.discountAmount)}</div>
                      {item.discountPercent > 0 && <div className="text-xs text-muted-foreground">{formatPercent(item.discountPercent)}</div>}
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-3 text-right whitespace-nowrap tabular">
                  <div>{formatMoney(item.vatAmount)}</div>
                  <div className="text-xs text-muted-foreground">{formatPercent(item.vatRate, 0)}</div>
                </td>
                <td className="px-4 py-3 text-right font-medium whitespace-nowrap tabular">{formatMoney(item.lineTotal)}</td>
                {showCost && (
                  <td className="hidden px-4 py-3 text-right whitespace-nowrap tabular xl:table-cell">
                    <div className={cn(item.grossProfit !== null && item.grossProfit < 0 && 'text-danger')}>{formatMoney(item.grossProfit)}</div>
                    <div className="text-xs text-muted-foreground">maliyet {formatMoney(item.costTotal)}</div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobil: kartlar */}
      <ul className="divide-y md:hidden">
        {sale.items.map((item) => (
          <li key={item.id} className="px-4 py-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium">{item.productName}</div>
                <LineMeta item={item} wholesale={wholesale} />
              </div>
              <div className="shrink-0 text-right font-medium tabular">{formatMoney(item.lineTotal)}</div>
            </div>
            <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <div><dt className="text-muted-foreground">Adet × birim</dt><dd className="tabular">{formatNumber(item.quantity)} × {formatMoney(item.unitPrice)}</dd></div>
              <div><dt className="text-muted-foreground">İndirim</dt><dd className="tabular">{item.discountAmount > 0 ? `−${formatMoney(item.discountAmount)}` : '—'}</dd></div>
              <div><dt className="text-muted-foreground">KDV ({formatPercent(item.vatRate, 0)})</dt><dd className="tabular">{formatMoney(item.vatAmount)}</dd></div>
              {showCost && <div><dt className="text-muted-foreground">Brüt kâr</dt><dd className="tabular">{formatMoney(item.grossProfit)}</dd></div>}
              {item.returnedQuantity > 0 && (
                <div><dt className="text-muted-foreground">İade edilebilir</dt><dd className="tabular">{formatNumber(returnableQuantity(item))} adet</dd></div>
              )}
            </dl>
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}

function TotalRow({ label, value, strong, tone, hint }: { label: string; value: string; strong?: boolean; tone?: 'danger' | 'success' | 'warning'; hint?: string }) {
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

function TotalsCard({ sale, overdue }: { sale: SaleDetail; overdue: boolean }) {
  return (
    <SectionCard title="Toplamlar">
      <dl className="space-y-2 text-sm">
        <TotalRow label="Ara toplam" hint={sale.pricesIncludeVat ? '(KDV dahil)' : '(KDV hariç)'} value={formatMoney(sale.grossAmount)} />
        {sale.discountTotal > 0 && <TotalRow label="İndirim" value={`−${formatMoney(sale.discountTotal)}`} />}
        <TotalRow label="KDV hariç tutar" value={formatMoney(sale.netTotal)} />
        <TotalRow label="KDV" value={formatMoney(sale.vatTotal)} />
        <TotalRow label="Genel toplam" value={formatMoney(sale.grandTotal)} strong />
        {sale.returnedAmount > 0 && <TotalRow label="İade edilen" value={`−${formatMoney(sale.returnedAmount)}`} tone="danger" />}
        <TotalRow label="Ödenen" value={formatMoney(sale.paidAmount)} tone={sale.paidAmount > 0 ? 'success' : undefined} />
        <TotalRow label="Kalan" value={formatMoney(sale.remainingAmount)} tone={sale.remainingAmount > 0 ? (overdue ? 'danger' : 'warning') : undefined} />
        {sale.dueDate && (
          <TotalRow label="Vade" value={formatDate(sale.dueDate)} tone={overdue ? 'danger' : undefined} hint={overdue ? '(geçti)' : undefined} />
        )}
      </dl>
    </SectionCard>
  )
}

function CustomerCard({ sale }: { sale: SaleDetail }) {
  return (
    <SectionCard title="Müşteri">
      {sale.customerId ? (
        <Link to={`/customers/${sale.customerId}`} className="group -m-2 flex items-center gap-3 rounded-lg p-2 hover:bg-muted/60">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground">
            <User className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{sale.customerName}</span>
            {sale.customerPhone && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Phone className="size-3" /> {sale.customerPhone}
              </span>
            )}
          </span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Link>
      ) : (
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground">
            <User className="size-4" />
          </span>
          <span>
            <span className="block font-medium">{sale.customerName}</span>
            <span className="text-xs text-muted-foreground">Kayıtsız müşteri — cari hesap tutulmaz.</span>
          </span>
        </div>
      )}
    </SectionCard>
  )
}

function PaymentsCard({ sale }: { sale: SaleDetail }) {
  const empty = sale.payments.length === 0 && sale.allocations.length === 0
  return (
    <SectionCard title="Ödemeler" description="Satış anında alınan ödemeler ve sonradan yapılan tahsilat / mahsuplar" flush>
      {empty ? (
        <EmptyState
          compact
          icon={Banknote}
          title="Bu belgeye henüz ödeme yapılmadı."
          description={sale.remainingAmount > 0 ? 'Tutar müşterinin carisine vadeli borç olarak yazıldı.' : undefined}
        />
      ) : (
        <ul className="divide-y">
          {sale.payments.map((p, i) => (
            <li key={`p-${i}`} className="flex items-center gap-3 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{paymentMethodLabels[p.method]}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  Satış anında{p.cashAccountName && ` · ${p.cashAccountName}`}{p.reference && ` · ${p.reference}`}
                </span>
              </span>
              <span className="text-sm font-medium tabular">{formatMoney(p.amount)}</span>
            </li>
          ))}
          {sale.allocations.map((a) => (
            <li key={`a-${a.paymentId}`} className="flex items-center gap-3 px-5 py-3">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <span className="tabular">{a.paymentNo}</span>
                  {a.isCreditNote && <StatusBadge tone="info" dot={false} className="h-5 px-1.5">İade alacağı</StatusBadge>}
                </span>
                <span className="block text-xs text-muted-foreground">{a.isCreditNote ? 'Mahsup' : 'Tahsilat'} · {formatDateTime(a.paymentDate)}</span>
              </span>
              <span className="text-sm font-medium tabular">{formatMoney(a.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function ReturnsCard({ sale, canReturn, onReturn }: { sale: SaleDetail; canReturn: boolean; onReturn: () => void }) {
  return (
    <SectionCard
      title="İadeler"
      description={sale.returns.length > 0 ? `${sale.returns.length} iade · toplam ${formatMoney(sale.returnedAmount)}` : undefined}
      flush
      actions={
        canReturn && (
          <Button variant="ghost" size="sm" onClick={onReturn}>
            <RotateCcw /> İade al
          </Button>
        )
      }
    >
      {sale.returns.length === 0 ? (
        <EmptyState compact icon={RotateCcw} title="Bu satışa ait iade yok." />
      ) : (
        <ul className="divide-y">
          {sale.returns.map((r) => (
            <li key={r.id}>
              <Link to={`/returns?returnId=${r.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-muted/50">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-danger-soft text-danger">
                  <RotateCcw className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium tabular">{r.returnNo}</span>
                  <span className="block text-xs text-muted-foreground">{formatDateTime(r.returnDate)} · {refundMethodLabel(r.refundMethod)}</span>
                </span>
                <span className="text-sm font-medium tabular">{formatMoney(r.grandTotal)}</span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}

function ProfitCard({ sale }: { sale: SaleDetail }) {
  return (
    <SectionCard title="Maliyet ve kâr" description="KDV hariç net satış − düşülen lotların gerçek maliyeti">
      <dl className="space-y-2 text-sm">
        <TotalRow label="Net satış" value={formatMoney(sale.netTotal)} />
        <TotalRow label="Maliyet" value={formatMoney(sale.costTotal)} />
        <TotalRow
          label="Brüt kâr"
          value={formatMoney(sale.grossProfit)}
          strong
          tone={sale.grossProfit !== null && sale.grossProfit < 0 ? 'danger' : 'success'}
        />
        <TotalRow label="Marj" value={formatPercent(sale.marginPercent)} />
      </dl>
      {sale.returnedAmount > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">Satış anındaki değerlerdir; iadeler bu karta yansıtılmamıştır.</p>
      )}
    </SectionCard>
  )
}
