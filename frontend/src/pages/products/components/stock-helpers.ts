import { addDays } from 'date-fns'
import { formatDate, formatNumber } from '@/lib/format'
import type { Tone } from '@/lib/labels'
import { P } from '@/lib/permissions'
import type { StockStatus } from '@/types'

/** Sunucudaki StockStatus.Of ile aynı kural: stok ≤ 0 tükendi, kritik seviyenin altı kritik. */
export function stockStatusOf(quantity: number, minStock: number): StockStatus {
  return quantity <= 0 ? 'out' : quantity < minStock ? 'low' : 'ok'
}

/** "≈ 14 gün" — geçmiş tüketim/satış hızına dayalı tahmin. */
export function coverText(days: number | null | undefined): string {
  if (days === null || days === undefined) return '—'
  if (days < 1) return '1 günden az'
  if (days > 999) return '999+ gün'
  return `≈ ${formatNumber(Math.round(days), 0)} gün`
}

/** Tahmini bitiş tarihi (bugün + gün). */
export function coverDate(days: number | null | undefined): string | null {
  if (days === null || days === undefined || days > 999) return null
  return formatDate(addDays(new Date(), Math.floor(days)))
}

/** Tahmini yeterlilik rengi: 14 gün altı uyarı, 7 gün altı tehlike. */
export function coverTone(days: number | null | undefined): Tone {
  if (days === null || days === undefined) return 'muted'
  if (days < 7) return 'danger'
  if (days < 14) return 'warning'
  return 'success'
}

/** SKT rengi: geçmiş/30 gün içinde kırmızı, 90 gün içinde turuncu. */
export function expiryTone(daysToExpiry: number | null | undefined, isExpired?: boolean): Tone {
  if (isExpired || (daysToExpiry !== null && daysToExpiry !== undefined && daysToExpiry < 0)) return 'danger'
  if (daysToExpiry === null || daysToExpiry === undefined) return 'muted'
  if (daysToExpiry <= 30) return 'danger'
  if (daysToExpiry <= 90) return 'warning'
  return 'success'
}

export function expiryText(daysToExpiry: number | null | undefined, isExpired?: boolean): string {
  if (daysToExpiry === null || daysToExpiry === undefined) return isExpired ? 'Süresi geçti' : 'SKT yok'
  if (daysToExpiry < 0 || isExpired) return `${formatNumber(Math.abs(daysToExpiry), 0)} gün geçti`
  if (daysToExpiry === 0) return 'Bugün doluyor'
  return `${formatNumber(daysToExpiry, 0)} gün kaldı`
}

/** Bugünden SKT'ye kalan gün (yyyy-MM-dd). */
export function daysUntil(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null
  const target = new Date(`${isoDate}T00:00:00`)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return Math.round((target.getTime() - today.getTime()) / 86_400_000)
}

/** Stok hareketinin kaynak belgesine bağlantı (detay sayfası olan belgeler için). */
export function movementSourceLink(
  sourceType: string,
  sourceId: number | null,
  can: (...permissions: string[]) => boolean,
): string | null {
  if (!sourceId) return null
  if (sourceType === 'Sale' && can(P.SalesView, P.PosUse)) return `/sales/${sourceId}`
  if (sourceType === 'ProductionOrder' && can(P.ProductionView)) return `/production/orders/${sourceId}`
  return null
}
