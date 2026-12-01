const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

/**
 * Satır tutarları (net, KDV, toplam). Backend'deki belge kuralıyla aynı: fiyat KDV dahilse KDV içinden ayrılır, hariçse üstüne eklenir.
 * Yalnız ekranda önizleme içindir; kayıttaki tutarları sunucu hesaplar.
 */
export function lineAmounts(quantity: number, unitPrice: number, vatRate: number, includesVat: boolean) {
  const entered = round2(quantity * unitPrice)
  const net = includesVat && vatRate > 0 ? round2(entered / (1 + vatRate / 100)) : entered
  const vat = includesVat ? round2(entered - net) : round2((net * vatRate) / 100)
  return { net, vat, total: round2(net + vat) }
}