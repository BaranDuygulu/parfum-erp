import type { QuoteLine, VariantLookup, WholesaleOrderItem } from '@/types'
import { calcLine, type CalcResult } from './order-utils'

/** Sipariş formundaki bir satır (ekran durumu). Miktar her zaman adet olarak tutulur; koli yalnız giriş biçimidir. */
export interface OrderLine {
  key: string
  variantId: number
  name: string
  sku: string
  caseSize: number
  vatRate: number
  /** Toptan minimum satış miktarı (varyant kartından). */
  minQty: number | null
  units: number | null
  mode: 'units' | 'cases'
  /** Elle girilen birim fiyat (yalnız "fiyat değiştirme" yetkisiyle); null → sunucunun fiyatı. */
  priceOverride: number | null
  discountPercent: number | null
  isGift: boolean
  /** Düzenlemede: yetki olmadığı için liste fiyatına dönecek elle girilmiş eski fiyat. */
  droppedManualPrice?: number
}

let seq = 0
const nextKey = () => `line-${++seq}`

export function lineFromVariant(v: VariantLookup): OrderLine {
  const caseSize = v.caseSize > 0 ? v.caseSize : 0
  const min = v.minWholesaleQuantity > 0 ? v.minWholesaleQuantity : 1
  // Varsayılan: 1 koli (minimumdan azsa minimum).
  const units = caseSize > 0 ? Math.max(caseSize, min) : min
  return {
    key: nextKey(),
    variantId: v.id,
    name: v.displayName,
    sku: v.sku,
    caseSize,
    vatRate: v.vatRate,
    minQty: v.minWholesaleQuantity > 0 ? v.minWholesaleQuantity : null,
    units,
    mode: caseSize > 0 && units % caseSize === 0 ? 'cases' : 'units',
    priceOverride: null,
    discountPercent: 0,
    isGift: false,
  }
}

export function lineFromItem(item: WholesaleOrderItem, canOverride: boolean): OrderLine {
  const manual = item.priceSource === 'Elle girilen fiyat'
  return {
    key: nextKey(),
    variantId: item.productVariantId,
    name: item.productName,
    sku: item.sku,
    caseSize: item.caseSize,
    vatRate: item.vatRate,
    minQty: null,
    units: item.quantity,
    mode: item.caseSize > 0 && item.quantity >= item.caseSize ? 'cases' : 'units',
    priceOverride: manual && canOverride ? item.unitPrice : null,
    discountPercent: item.isGift ? 0 : item.discountPercent,
    isGift: item.isGift,
    droppedManualPrice: manual && !canOverride ? item.unitPrice : undefined,
  }
}

export interface ComputedLine {
  line: OrderLine
  quote: QuoteLine | undefined
  unitPrice: number | null
  calc: CalcResult | null
}

export function computeLine(line: OrderLine, quote: QuoteLine | undefined, pricesIncludeVat: boolean): ComputedLine {
  const unitPrice = line.priceOverride ?? quote?.unitPrice ?? null
  const qty = line.units ?? 0
  const calc =
    unitPrice !== null && qty > 0
      ? calcLine({ quantity: qty, unitPrice, discountPercent: line.isGift ? 100 : Math.min(100, Math.max(0, line.discountPercent ?? 0)), vatRate: line.vatRate }, pricesIncludeVat)
      : null
  return { line, quote, unitPrice, calc }
}

/** Satır doğrulaması (sunucu kurallarıyla aynı: WholesaleLineInputValidator + minimum toptan miktarı). */
export function validateLine(line: OrderLine): string | null {
  const qty = line.units
  if (!qty || qty <= 0) return 'Miktar (adet veya koli) girilmeli.'
  if (!Number.isInteger(qty)) return 'Adet tam sayı olmalı.'
  if (!line.isGift && line.minQty && qty < line.minQty) return `Bu ürün için minimum toptan satış miktarı ${line.minQty} adet.`
  const d = line.discountPercent ?? 0
  if (d < 0 || d > 100) return 'İskonto 0–100 arasında olmalı.'
  if (line.priceOverride !== null && line.priceOverride < 0) return 'Birim fiyat negatif olamaz.'
  return null
}
