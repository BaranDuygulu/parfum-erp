import type { Tone } from '@/lib/labels'
import { P } from '@/lib/permissions'
import type { IsoDate, WholesaleOrderStatus } from '@/types'
import { round2 } from '@/pages/sales/components/list-params'

/** Açık (henüz tamamen sevk edilmemiş, iptal edilmemiş) sipariş durumları — backend OpenStatuses ile aynı. */
export const OPEN_STATUSES: WholesaleOrderStatus[] = ['Draft', 'Confirmed', 'Preparing', 'Ready']

export const ALL_STATUSES: WholesaleOrderStatus[] = ['Draft', 'Confirmed', 'Preparing', 'Ready', 'Shipped', 'Delivered', 'Cancelled']

/** İstenen teslim tarihi geçmiş ve sipariş hâlâ açık mı? */
export function isDeliveryLate(status: WholesaleOrderStatus, requested: IsoDate | null, today: IsoDate): boolean {
  return !!requested && requested < today && OPEN_STATUSES.includes(status)
}

/** Sipariş ödeme durumu rozeti. */
export function orderPaymentState(o: { status: WholesaleOrderStatus; paidAmount: number; remainingAmount: number; isOverdue?: boolean }): [string, Tone] {
  if (o.status === 'Cancelled' && o.paidAmount <= 0 && o.remainingAmount <= 0) return ['—', 'muted']
  if (o.isOverdue) return ['Vadesi geçti', 'danger']
  if (o.remainingAmount <= 0 && o.paidAmount > 0) return ['Ödendi', 'success']
  if (o.paidAmount > 0) return ['Kısmi ödendi', 'warning']
  return ['Ödenmedi', 'muted']
}

/** Durum geçişi düğme metinleri. */
export const transitionLabels: Partial<Record<WholesaleOrderStatus, string>> = {
  Confirmed: 'Onayla',
  Preparing: 'Hazırlanıyor',
  Ready: 'Hazır',
  Delivered: 'Teslim edildi',
}

/** Geçiş için gereken yetki: onay ve iptal yönetici işi; hazırlık/teslim depo işi (backend ChangeStatusAsync / CancelAsync). */
export function transitionAllowed(target: WholesaleOrderStatus, can: (...permissions: string[]) => boolean): boolean {
  if (target === 'Cancelled' || target === 'Confirmed') return can(P.WholesaleManage)
  return can(P.WholesaleManage, P.WholesaleFulfill)
}

export interface CalcLine {
  quantity: number
  unitPrice: number
  discountPercent: number
  vatRate: number
}

export interface CalcResult {
  gross: number
  discount: number
  net: number
  vat: number
  total: number
}

/**
 * Satır hesabı — backend DocumentCalculator.CalculateLine ile aynı kural (ekranda anlık önizleme için; nihai tutarı sunucu hesaplar).
 * KDV dahil fiyatta: toplam = fiyat × miktar − iskonto; net = toplam ÷ (1 + KDV). KDV hariçte: net = fiyat × miktar − iskonto; KDV = net × oran.
 */
export function calcLine(line: CalcLine, pricesIncludeVat: boolean): CalcResult {
  const gross = round2(line.quantity * line.unitPrice)
  const discount = Math.min(gross, round2((gross * line.discountPercent) / 100))
  const after = gross - discount
  if (pricesIncludeVat) {
    const net = round2(after / (1 + line.vatRate / 100))
    return { gross, discount, net, vat: round2(after - net), total: after }
  }
  const vat = round2((after * line.vatRate) / 100)
  return { gross, discount, net: after, vat, total: round2(after + vat) }
}

export function sumCalc(results: CalcResult[]): CalcResult {
  return results.reduce(
    (s, r) => ({ gross: s.gross + r.gross, discount: s.discount + r.discount, net: s.net + r.net, vat: s.vat + r.vat, total: s.total + r.total }),
    { gross: 0, discount: 0, net: 0, vat: 0, total: 0 },
  )
}

export type PriceSourceKind = 'special' | 'tier' | 'base' | 'manual' | 'gift'

/** Sunucunun fiyat kaynağı metnini (PricingService.QuoteAsync) sınıflandırır. */
export function classifyPriceSource(source: string | null | undefined, tierRange?: string | null): PriceSourceKind {
  if (!source) return 'base'
  if (source === 'Hediye') return 'gift'
  if (source === 'Elle girilen fiyat') return 'manual'
  if (source === 'Müşteri özel fiyatı') return 'special'
  if (tierRange || /\(\s*[\d.]+\s*(–|-|\+)/.test(source)) return 'tier'
  return 'base'
}
