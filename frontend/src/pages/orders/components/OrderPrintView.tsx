import { useQuery } from '@tanstack/react-query'
import { formatCases, formatDate, formatDateTime, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { orderStatusLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { keys, settingsApi } from '@/services'
import type { WholesaleOrderDetail } from '@/types'

/**
 * Yazdırma dostu sipariş formu (A4). Ekranda gizlidir; window.print() ile yalnız bu görünüm basılır
 * (sayfanın ekran içeriği "no-print" ile gizlenir). Bilgi belgesidir, fatura yerine geçmez.
 */
export function OrderPrintView({ order, className }: { order: WholesaleOrderDetail; className?: string }) {
  const { data: settings } = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  return (
    <div className={cn('bg-white text-[12px] leading-snug text-black', className)}>
      <div className="flex items-start justify-between gap-6 border-b border-black/70 pb-3">
        <div>
          <div className="text-lg font-bold">{settings?.companyLegalName || settings?.companyName || 'Altaylı Parfüme'}</div>
          {settings?.companyAddress && <div>{settings.companyAddress}</div>}
          {settings?.companyPhone && <div>Tel: {settings.companyPhone}</div>}
          {(settings?.companyTaxOffice || settings?.companyTaxNumber) && (
            <div>
              {settings?.companyTaxOffice && `${settings.companyTaxOffice} V.D.`} {settings?.companyTaxNumber && `VKN ${settings.companyTaxNumber}`}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-xl font-bold tracking-wide">SİPARİŞ FORMU</div>
          <div className="mt-1">No: <span className="font-semibold">{order.orderNo}</span></div>
          <div>Tarih: {formatDate(order.orderDate)}</div>
          <div>Durum: {orderStatusLabels[order.status][0]}</div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-6">
        <div>
          <div className="text-[10px] font-semibold tracking-wider uppercase">Müşteri</div>
          <div className="font-semibold">{order.customerName}</div>
          {order.customerPhone && <div>Tel: {order.customerPhone}</div>}
          {order.shippingAddress && <div className="whitespace-pre-line">{order.shippingAddress}</div>}
        </div>
        <div className="space-y-0.5">
          <Row label="İstenen teslim" value={formatDate(order.requestedDeliveryDate)} />
          <Row label="Vade" value={`${order.paymentTermDays} gün`} />
          <Row label="Sevk deposu" value={order.warehouseName} />
          {order.priceListName && <Row label="Fiyat listesi" value={order.priceListName} />}
          {order.shippingCompany && <Row label="Kargo" value={`${order.shippingCompany}${order.trackingNumber ? ` · ${order.trackingNumber}` : ''}`} />}
        </div>
      </div>

      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="border-y border-black/70 text-left text-[10px] tracking-wide uppercase">
            <th className="py-1.5 pr-2">#</th>
            <th className="py-1.5 pr-2">Ürün</th>
            <th className="py-1.5 pr-2">Miktar</th>
            <th className="py-1.5 pr-2 text-right">Birim fiyat</th>
            <th className="py-1.5 pr-2 text-right">İsk.</th>
            <th className="py-1.5 pr-2 text-right">KDV</th>
            <th className="py-1.5 text-right">Tutar</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((i, idx) => (
            <tr key={i.id} className="border-b border-black/20 align-top">
              <td className="py-1.5 pr-2">{idx + 1}</td>
              <td className="py-1.5 pr-2">
                <div className="font-medium">{i.productName}{i.isGift && ' (Hediye)'}</div>
                <div className="text-[10px]">{i.sku}</div>
              </td>
              <td className="py-1.5 pr-2">{formatCases(i.quantity, i.caseSize)}</td>
              <td className="py-1.5 pr-2 text-right tabular-nums">{formatMoney(i.unitPrice)}</td>
              <td className="py-1.5 pr-2 text-right tabular-nums">{i.discountPercent > 0 ? formatPercent(i.discountPercent) : '—'}</td>
              <td className="py-1.5 pr-2 text-right tabular-nums">{formatPercent(i.vatRate, 0)}</td>
              <td className="py-1.5 text-right tabular-nums">{formatMoney(i.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 flex justify-between gap-6">
        <div className="text-[11px]">
          Toplam {formatNumber(order.totalQuantity)} adet{order.totalCases > 0 && ` · ${formatNumber(order.totalCases)} koli`} · fiyatlar {order.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'}
        </div>
        <div className="w-64 space-y-0.5">
          <Row label="Ara toplam" value={formatMoney(order.grossAmount)} />
          {order.discountTotal > 0 && <Row label="İskonto" value={`−${formatMoney(order.discountTotal)}`} />}
          <Row label="KDV hariç" value={formatMoney(order.netTotal)} />
          <Row label="KDV" value={formatMoney(order.vatTotal)} />
          <div className="flex justify-between border-t border-black/70 pt-1 text-sm font-bold">
            <span>GENEL TOPLAM</span>
            <span className="tabular-nums">{formatMoney(order.grandTotal)}</span>
          </div>
        </div>
      </div>

      {order.notes && (
        <div className="mt-4">
          <div className="text-[10px] font-semibold tracking-wider uppercase">Notlar</div>
          <div className="whitespace-pre-line">{order.notes}</div>
        </div>
      )}

      <div className="mt-10 grid grid-cols-2 gap-10 text-center text-[11px]">
        <div className="border-t border-black/60 pt-1">Hazırlayan / Teslim eden</div>
        <div className="border-t border-black/60 pt-1">Teslim alan (kaşe / imza)</div>
      </div>
      <div className="mt-6 text-center text-[10px]">
        Bu belge sipariş bilgi formudur, fatura yerine geçmez. Yazdırılma: {formatDateTime(new Date())}
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <span>{label}</span>
      <span className="text-right tabular-nums">{value}</span>
    </div>
  )
}
