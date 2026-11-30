import { useQuery } from '@tanstack/react-query'
import { createPortal } from 'react-dom'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { paymentMethodLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { keys, settingsApi } from '@/services'
import type { SaleDetail } from '@/types'

/**
 * Satış fişi (80 mm termal yazıcı genişliğinde). Sunucunun döndürdüğü satış belgesinden basılır.
 * Mali belge değildir: e-Arşiv / e-Fatura entegrasyonu demo modundadır, fişte bu açıkça yazar.
 */
export function SaleReceipt({ sale, changeAmount, className }: { sale: SaleDetail; changeAmount?: number; className?: string }) {
  const { data: settings } = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  const vatByRate = new Map<number, number>()
  for (const item of sale.items) vatByRate.set(item.vatRate, (vatByRate.get(item.vatRate) ?? 0) + item.vatAmount)
  const change = changeAmount ?? 0

  return (
    <div className={cn('mx-auto w-full max-w-[80mm] bg-white p-3 font-mono text-[11px] leading-snug text-black', className)}>
      <div className="text-center">
        <div className="text-sm font-bold uppercase">{settings?.companyLegalName || settings?.companyName || 'Altaylı Parfüme'}</div>
        {settings?.companyAddress && <div>{settings.companyAddress}</div>}
        {settings?.companyPhone && <div>Tel: {settings.companyPhone}</div>}
        {(settings?.companyTaxOffice || settings?.companyTaxNumber) && (
          <div>
            {settings?.companyTaxOffice} {settings?.companyTaxNumber && `VKN: ${settings.companyTaxNumber}`}
          </div>
        )}
      </div>
      <Divider />
      <Row left={`Fiş: ${sale.saleNo}`} right={formatDateTime(sale.saleDate)} />
      {sale.createdBy && <Row left="Kasiyer" right={sale.createdBy} />}
      {sale.customerId && <Row left="Müşteri" right={sale.customerName} />}
      <Divider />
      {sale.items.map((item) => (
        <div key={item.id} className="mb-1">
          <div className="truncate">{item.productName}</div>
          <Row
            left={`${formatNumber(item.quantity)} x ${formatMoney(item.unitPrice)}${item.isGift ? ' (Hediye)' : ''}`}
            right={formatMoney(item.lineTotal)}
          />
          {item.discountAmount > 0 && !item.isGift && <Row left="  İndirim" right={`-${formatMoney(item.discountAmount)}`} />}
        </div>
      ))}
      <Divider />
      <Row left="Ara toplam" right={formatMoney(sale.grossAmount)} />
      {sale.discountTotal > 0 && <Row left="İndirim" right={`-${formatMoney(sale.discountTotal)}`} />}
      {[...vatByRate.entries()].sort((a, b) => a[0] - b[0]).map(([rate, vat]) => (
        <Row key={rate} left={`KDV %${formatNumber(rate)}`} right={formatMoney(vat)} />
      ))}
      <div className="mt-1 flex justify-between text-sm font-bold">
        <span>TOPLAM</span>
        <span>{formatMoney(sale.grandTotal)}</span>
      </div>
      <Divider />
      {sale.payments.map((p, i) => (
        <Row key={i} left={paymentMethodLabels[p.method]} right={formatMoney(p.method === 'Cash' ? p.amount + change : p.amount)} />
      ))}
      {change > 0 && <Row left="Para üstü" right={formatMoney(change)} />}
      {sale.remainingAmount > 0 && <Row left="Açık hesaba yazılan" right={formatMoney(sale.remainingAmount)} />}
      <Divider />
      {settings?.posReceiptFooter && <div className="text-center whitespace-pre-line">{settings.posReceiptFooter}</div>}
      <div className="mt-1 text-center text-[10px]">Bu belge bilgi fişidir, mali değeri yoktur.</div>
    </div>
  )
}

function Row({ left, right }: { left: string; right: string }) {
  return (
    <div className="flex justify-between gap-2">
      <span className="min-w-0 truncate">{left}</span>
      <span className="shrink-0 tabular-nums">{right}</span>
    </div>
  )
}

function Divider() {
  return <div className="my-1.5 border-t border-dashed border-black/60" />
}

/** Fişi ekranda göstermeden yazdırma için body altına yerleştirir (yalnız yazdırırken görünür). */
export function SaleReceiptPrintPortal({ sale, changeAmount }: { sale: SaleDetail | null; changeAmount?: number }) {
  if (!sale) return null
  return createPortal(
    <div className="receipt-print">
      <SaleReceipt sale={sale} changeAmount={changeAmount} />
    </div>,
    document.body,
  )
}

/** SaleReceiptPrintPortal ekrandayken çağrılır: yalnız fiş yazdırılır. */
// eslint-disable-next-line react-refresh/only-export-components
export function printSaleReceipt() {
  document.body.classList.add('print-receipt')
  const cleanup = () => {
    document.body.classList.remove('print-receipt')
    window.removeEventListener('afterprint', cleanup)
  }
  window.addEventListener('afterprint', cleanup)
  // Portal'ın DOM'a yerleşmesi için bir kare bekle.
  requestAnimationFrame(() => {
    window.print()
    // Bazı tarayıcılar afterprint göndermez.
    setTimeout(cleanup, 1000)
  })
}
