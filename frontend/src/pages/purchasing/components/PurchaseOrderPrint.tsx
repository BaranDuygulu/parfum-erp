import { useQuery } from '@tanstack/react-query'
import { formatDate, formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { purchaseStatusLabels, unitLabels } from '@/lib/labels'
import { keys, settingsApi, suppliersApi } from '@/services'
import type { PurchaseOrderDetail } from '@/types'

/**
 * Yazdırılabilir satın alma sipariş formu. Ekranda görünmez; yalnızca yazdırırken (Ctrl+P / "Yazdır") basılır.
 * Kâğıtta koyu tema renkleri kullanılamayacağı için yalnızca bu blokta siyah/gri sabit tonlar kullanılır.
 */
export function PurchaseOrderPrint({ order, showPrices }: { order: PurchaseOrderDetail; showPrices: boolean }) {
  const settings = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  const supplier = useQuery({ queryKey: [keys.suppliers, order.supplierId], queryFn: () => suppliersApi.get(order.supplierId), staleTime: 60_000 })
  const company = settings.data
  const s = supplier.data

  return (
    <div className="hidden bg-white text-[12px] leading-snug text-black print:block">
      <div className="flex items-start justify-between gap-6 border-b border-black/30 pb-3">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold">{company?.companyLegalName || company?.companyName}</div>
          {company?.companyAddress && <div>{company.companyAddress}</div>}
          <div>
            {[company?.companyPhone && `Tel: ${company.companyPhone}`, company?.companyTaxOffice && `V.D.: ${company.companyTaxOffice}`, company?.companyTaxNumber && `V.No: ${company.companyTaxNumber}`]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[16px] font-bold tracking-wide">SATIN ALMA SİPARİŞİ</div>
          <table className="ml-auto mt-1">
            <tbody>
              <tr><td className="pr-2 text-black/60">Sipariş no</td><td className="font-semibold">{order.orderNo}</td></tr>
              <tr><td className="pr-2 text-black/60">Tarih</td><td>{formatDate(order.orderDate)}</td></tr>
              <tr><td className="pr-2 text-black/60">Beklenen teslim</td><td>{formatDate(order.expectedDate)}</td></tr>
              <tr><td className="pr-2 text-black/60">Durum</td><td>{purchaseStatusLabels[order.status][0]}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-4">
        <div className="rounded border border-black/30 p-2.5">
          <div className="mb-1 text-[10px] font-semibold tracking-wider text-black/60 uppercase">Tedarikçi</div>
          <div className="font-semibold">{order.supplierName}</div>
          {s?.contactName && <div>Yetkili: {s.contactName}</div>}
          {(s?.address || s?.city) && <div>{[s?.address, s?.city].filter(Boolean).join(', ')}</div>}
          {(s?.phone || s?.email) && <div>{[s?.phone, s?.email].filter(Boolean).join(' · ')}</div>}
          {(s?.taxOffice || s?.taxNumber) && <div>{[s?.taxOffice && `V.D.: ${s.taxOffice}`, s?.taxNumber && `V.No: ${s.taxNumber}`].filter(Boolean).join(' · ')}</div>}
        </div>
        <div className="rounded border border-black/30 p-2.5">
          <div className="mb-1 text-[10px] font-semibold tracking-wider text-black/60 uppercase">Teslimat</div>
          <div className="font-semibold">{order.warehouseName}</div>
          {company?.companyAddress && <div>{company.companyAddress}</div>}
          {s && <div>Ödeme vadesi: {s.paymentTermDays} gün</div>}
        </div>
      </div>

      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="border-y border-black/40 text-left text-[10px] tracking-wider uppercase">
            <th className="py-1.5 pr-2">#</th>
            <th className="py-1.5 pr-2">Kod</th>
            <th className="py-1.5 pr-2">Malzeme</th>
            <th className="py-1.5 pr-2 text-right">Miktar</th>
            {showPrices && (
              <>
                <th className="py-1.5 pr-2 text-right">Birim fiyat</th>
                <th className="py-1.5 pr-2 text-right">KDV</th>
                <th className="py-1.5 text-right">Tutar</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {order.items.map((i, index) => (
            <tr key={i.id} className="border-b border-black/15">
              <td className="py-1.5 pr-2">{index + 1}</td>
              <td className="py-1.5 pr-2">{i.materialCode}</td>
              <td className="py-1.5 pr-2">{i.materialName}</td>
              <td className="py-1.5 pr-2 text-right tabular">{formatNumber(i.quantity, 3)} {unitLabels[i.unit]}</td>
              {showPrices && (
                <>
                  <td className="py-1.5 pr-2 text-right tabular">{formatMoney(i.unitPrice)}</td>
                  <td className="py-1.5 pr-2 text-right tabular">%{formatNumber(i.vatRate)}</td>
                  <td className="py-1.5 text-right tabular">{formatMoney(i.lineTotal)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      {showPrices && (
        <div className="mt-2 ml-auto w-64">
          <div className="flex justify-between py-0.5"><span>Ara toplam</span><span className="tabular">{formatMoney(order.netTotal)}</span></div>
          <div className="flex justify-between py-0.5"><span>KDV</span><span className="tabular">{formatMoney(order.vatTotal)}</span></div>
          <div className="flex justify-between border-t border-black/40 py-1 text-[13px] font-semibold"><span>Genel toplam</span><span className="tabular">{formatMoney(order.grandTotal)}</span></div>
        </div>
      )}

      {order.notes && (
        <div className="mt-4 rounded border border-black/30 p-2.5">
          <div className="mb-1 text-[10px] font-semibold tracking-wider text-black/60 uppercase">Not</div>
          <div className="whitespace-pre-wrap">{order.notes}</div>
        </div>
      )}

      <div className="mt-12 grid grid-cols-3 gap-6 text-center">
        {['Hazırlayan', 'Onaylayan', 'Tedarikçi onayı'].map((label) => (
          <div key={label}>
            <div className="h-12 border-b border-black/40" />
            <div className="mt-1 text-black/70">{label}</div>
          </div>
        ))}
      </div>
      <div className="mt-6 text-[10px] text-black/50">
        {order.createdBy ? `${order.createdBy} tarafından oluşturuldu · ` : ''}Basım: {formatDateTime(new Date())}
      </div>
    </div>
  )
}
