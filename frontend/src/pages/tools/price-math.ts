/**
 * Fiyat hesaplama yardımcıları. Formüller backend'deki ParfumErp.Domain.Calculations.MarginMath ile birebir aynıdır:
 *   marj hedefi   : fiyat = maliyet ÷ (1 − marj)
 *   markup hedefi : fiyat = maliyet × (1 + oran)
 *   marj %        : (net − maliyet) ÷ net × 100
 *   markup %      : (net − maliyet) ÷ maliyet × 100
 *   KDV ekle/çıkar: net × (1 + kdv) / brüt ÷ (1 + kdv)
 * Tutarlar kuruşa (2 hane), oranlar 2 haneye "sıfırdan uzağa" yuvarlanır (Money.Round / MidpointRounding.AwayFromZero).
 * Bu dosya hiçbir fiyatı kaydetmez; yalnızca öneri üretir.
 */

/** Ondalık kayması olmadan, sıfırdan uzağa yuvarlama (1,005 → 1,01). */
export function roundTo(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return value
  const factor = 10 ** digits
  const scaled = Number((Math.abs(value) * factor).toPrecision(15))
  return (Math.sign(value) * Math.round(scaled)) / factor
}

/** Türk lirası: kuruşa yuvarla. */
export const money = (value: number) => roundTo(value, 2)

export function priceForMargin(cost: number, marginPercent: number): number | null {
  if (marginPercent < 0 || marginPercent >= 100) return null
  return money(cost / (1 - marginPercent / 100))
}

export function priceForMarkup(cost: number, markupPercent: number): number {
  return money(cost * (1 + markupPercent / 100))
}

export function marginPercent(netPrice: number, cost: number): number | null {
  return netPrice === 0 ? null : roundTo(((netPrice - cost) / netPrice) * 100, 2)
}

export function markupPercent(netPrice: number, cost: number): number | null {
  return cost === 0 ? null : roundTo(((netPrice - cost) / cost) * 100, 2)
}

export const addVat = (net: number, vatRate: number) => money(net * (1 + vatRate / 100))
export const removeVat = (gross: number, vatRate: number) => money(gross / (1 + vatRate / 100))

// ---------------- Genişletilmiş model: ek giderler + komisyon ----------------

export type TargetMode = 'margin' | 'markup'
export type Rounding = 'none' | '90' | '99' | 'whole'
export type RoundingBase = 'gross' | 'net'

export interface PriceInputs {
  /** Birim maliyet (KDV hariç). */
  cost: number
  /** Birim başına ek gider — kargo, ambalaj vb. (KDV hariç, ₺). */
  extraCost: number
  /** Satış komisyonu, KDV dahil satış fiyatı üzerinden % (pazaryeri / sanal POS gibi). */
  commissionPercent: number
  vatRate: number
  mode: TargetMode
  targetPercent: number
  rounding: Rounding
  roundingBase: RoundingBase
}

export interface PriceBreakdown {
  /** KDV hariç satış fiyatı. */
  net: number
  /** KDV dahil satış fiyatı. */
  gross: number
  vat: number
  commission: number
  /** Maliyet + ek gider + komisyon. */
  totalCost: number
  profit: number
  margin: number | null
  markup: number | null
}

/**
 * Hedefe göre yuvarlanmamış KDV hariç fiyat.
 * Komisyon k (brüt fiyat üzerinden), KDV v, maliyet C, ek gider E, net fiyat P için:
 *   marj m   : (P − C − E − k(1+v)P) ÷ P = m          → P = (C+E) ÷ (1 − m − k(1+v))
 *   markup u : P − T = u·T,  T = C + E + k(1+v)P       → P = (1+u)(C+E) ÷ (1 − (1+u)k(1+v))
 * k = 0 ve E = 0 iken backend formüllerine (maliyet ÷ (1 − m), maliyet × (1 + u)) indirgenir.
 * Hedefe ulaşılamıyorsa (payda ≤ 0) null döner.
 */
export function rawNetPrice(input: Pick<PriceInputs, 'cost' | 'extraCost' | 'commissionPercent' | 'vatRate' | 'mode' | 'targetPercent'>): number | null {
  const base = input.cost + input.extraCost
  const k = input.commissionPercent / 100
  const v = input.vatRate / 100
  if (input.mode === 'margin') {
    const m = input.targetPercent / 100
    if (m >= 1) return null
    const denominator = 1 - m - k * (1 + v)
    return denominator > 0 ? base / denominator : null
  }
  const u = input.targetPercent / 100
  if (u <= -1) return null
  const denominator = 1 - (1 + u) * k * (1 + v)
  return denominator > 0 ? ((1 + u) * base) / denominator : null
}

/** Yukarı yuvarlama (hedef marjın altına düşmemek için): ,90 / ,99 / tam sayı. */
export function applyRounding(price: number, rounding: Rounding): number {
  if (rounding === 'none') return money(price)
  const p = money(price)
  if (rounding === 'whole') return Math.ceil(p - 1e-9)
  const ending = rounding === '90' ? 0.9 : 0.99
  return money(Math.ceil(money(p - ending) - 1e-9) + ending)
}

/** Verilen KDV hariç fiyat için kâr kırılımı (komisyon ve ek giderler dahil). */
export function breakdownForNet(net: number, input: Pick<PriceInputs, 'cost' | 'extraCost' | 'commissionPercent' | 'vatRate'>): PriceBreakdown {
  const gross = addVat(net, input.vatRate)
  const commission = money(gross * (input.commissionPercent / 100))
  const totalCost = money(input.cost + input.extraCost + commission)
  const profit = money(net - totalCost)
  return {
    net: money(net),
    gross,
    vat: money(gross - net),
    commission,
    totalCost,
    profit,
    margin: marginPercent(net, totalCost),
    markup: markupPercent(net, totalCost),
  }
}

/** KDV dahil fiyattan kırılım (perakende etiket fiyatı gibi). */
export function breakdownForGross(gross: number, input: Pick<PriceInputs, 'cost' | 'extraCost' | 'commissionPercent' | 'vatRate'>): PriceBreakdown {
  // Brüt fiyat esastır (etiket fiyatı); net ondan geri hesaplanır, kuruş farkı brüte yansıtılmaz.
  const g = money(gross)
  const net = removeVat(g, input.vatRate)
  const commission = money(g * (input.commissionPercent / 100))
  const totalCost = money(input.cost + input.extraCost + commission)
  const profit = money(net - totalCost)
  return {
    net, gross: g, vat: money(g - net), commission, totalCost, profit,
    margin: marginPercent(net, totalCost), markup: markupPercent(net, totalCost),
  }
}

/** Hedefe göre önerilen fiyat (yuvarlama uygulanmış). */
export function suggestPrice(input: PriceInputs): PriceBreakdown | null {
  const raw = rawNetPrice(input)
  if (raw === null || !Number.isFinite(raw) || raw < 0) return null
  if (input.rounding !== 'none' && input.roundingBase === 'gross') {
    const gross = applyRounding(raw * (1 + input.vatRate / 100), input.rounding)
    return breakdownForGross(gross, input)
  }
  return breakdownForNet(applyRounding(raw, input.rounding), input)
}
