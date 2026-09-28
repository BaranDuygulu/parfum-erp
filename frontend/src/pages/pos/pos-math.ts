/**
 * POS sepeti ön hesaplaması. Backend'deki DocumentCalculator'ın (KDV dahil fiyat) birebir aynısıdır; ekranda anlık toplam
 * göstermek içindir. Satışın kesin tutarını her zaman sunucu hesaplar ve fiş sunucunun döndürdüğü belgeden basılır.
 */

/** Kuruşa yuvarlama, .5 sıfırdan uzağa (C# MidpointRounding.AwayFromZero). */
export function round2(value: number): number {
  const sign = value < 0 ? -1 : 1
  return (sign * Math.round((Math.abs(value) + Number.EPSILON) * 100)) / 100
}

export interface CalcLineInput {
  quantity: number
  unitPrice: number
  discountPercent: number
  vatRate: number
}

export interface CalcLineResult {
  gross: number
  discount: number
  net: number
  vat: number
  total: number
}

export interface CalcResult {
  lines: CalcLineResult[]
  gross: number
  discountTotal: number
  lineDiscountTotal: number
  cartDiscount: number
  net: number
  vat: number
  total: number
  vatByRate: { rate: number; vat: number; net: number }[]
  /** Belge iskontosu sepetten büyükse hata metni. */
  error: string | null
}

function calcLine(line: CalcLineInput, extraDiscount = 0): CalcLineResult {
  const gross = round2(line.quantity * line.unitPrice)
  const lineDiscount = round2((gross * line.discountPercent) / 100)
  const discount = Math.min(gross, lineDiscount + round2(extraDiscount))
  const total = round2(gross - discount)
  const net = round2(total / (1 + line.vatRate / 100))
  return { gross, discount, net, vat: round2(total - net), total }
}

/** KDV dahil fiyatlı belge; belge iskontosu tutar ya da yüzde olarak satırlara oransal dağıtılır. */
export function calculateRetail(lines: CalcLineInput[], cartDiscountAmount: number, cartDiscountPercent: number): CalcResult {
  const base = lines.map((l) => calcLine(l))
  const afterLine = base.map((r) => round2(r.gross - r.discount))
  const subtotal = round2(afterLine.reduce((s, v) => s + v, 0))
  const lineDiscountTotal = round2(base.reduce((s, r) => s + r.discount, 0))

  let docDiscount = cartDiscountAmount > 0 ? round2(cartDiscountAmount) : round2((subtotal * cartDiscountPercent) / 100)
  let error: string | null = null
  if (docDiscount > subtotal) {
    error = 'İndirim tutarı sepet toplamından büyük olamaz.'
    docDiscount = 0
  }

  let results = base
  if (docDiscount > 0 && subtotal > 0) {
    const shares = afterLine.map((v) => round2((docDiscount * v) / subtotal))
    const diff = round2(docDiscount - shares.reduce((s, v) => s + v, 0))
    if (diff !== 0) {
      const largest = afterLine.indexOf(Math.max(...afterLine))
      shares[largest] = round2(shares[largest] + diff)
    }
    results = lines.map((l, i) => calcLine(l, shares[i]))
  }

  const sum = (pick: (r: CalcLineResult) => number) => round2(results.reduce((s, r) => s + pick(r), 0))
  const byRate = new Map<number, { vat: number; net: number }>()
  results.forEach((r, i) => {
    const rate = lines[i].vatRate
    const entry = byRate.get(rate) ?? { vat: 0, net: 0 }
    entry.vat = round2(entry.vat + r.vat)
    entry.net = round2(entry.net + r.net)
    byRate.set(rate, entry)
  })

  return {
    lines: results,
    gross: sum((r) => r.gross),
    discountTotal: sum((r) => r.discount),
    lineDiscountTotal,
    cartDiscount: docDiscount,
    net: sum((r) => r.net),
    vat: sum((r) => r.vat),
    total: sum((r) => r.total),
    vatByRate: [...byRate.entries()].sort((a, b) => a[0] - b[0]).map(([rate, v]) => ({ rate, ...v })),
    error,
  }
}

/** Nakit için hızlı "alınan para" önerileri: tam tutar + bir sonraki yuvarlak banknot tutarları. */
export function cashSuggestions(total: number): number[] {
  if (total <= 0) return []
  const result = new Set<number>([round2(total)])
  for (const step of [10, 50, 100, 200, 500, 1000]) {
    const next = Math.ceil(total / step) * step
    if (next > total) result.add(next)
    if (result.size >= 5) break
  }
  return [...result].sort((a, b) => a - b).slice(0, 5)
}

/** "3*8690000000012" biçimindeki çarpanlı barkod girişini ayırır. */
export function parseScan(text: string): { quantity: number; code: string } {
  const match = /^(\d{1,4})\s*[*xX]\s*(.+)$/.exec(text.trim())
  if (match) return { quantity: Math.max(1, Number(match[1])), code: match[2].trim() }
  return { quantity: 1, code: text.trim() }
}
