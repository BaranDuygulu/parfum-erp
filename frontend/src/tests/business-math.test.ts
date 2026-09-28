import { describe, expect, it } from 'vitest'
import { parseDecimal } from '@/components/forms/fields'
import { formatCases, formatMoney, formatNumber } from '@/lib/format'
import { calculateRetail, cashSuggestions, parseScan, round2 } from '@/pages/pos/pos-math'
import { ean13CheckDigit, isValidEan13 } from '@/pages/products/components/ean13'
import { addVat, marginPercent, markupPercent, priceForMargin, priceForMarkup, removeVat } from '@/pages/tools/price-math'

/**
 * Ön yüzdeki hesapların backend ile aynı sonucu verdiğini doğrular (backend DocumentCalculatorTests / MarginMathTests
 * ile aynı örnekler). Ekrandaki anlık toplam ile sunucunun kestiği fiş tutarı farklı olmamalı.
 */
describe('POS sepet hesabı (backend DocumentCalculator ile aynı)', () => {
  it('KDV dahil fiyatta net ve KDV ayrılır', () => {
    const r = calculateRetail([{ quantity: 2, unitPrice: 600, discountPercent: 0, vatRate: 20 }], 0, 0)
    expect(r.total).toBe(1200)
    expect(r.net).toBe(1000)
    expect(r.vat).toBe(200)
  })

  it('belge iskontosu satırlara oransal dağıtılır', () => {
    const r = calculateRetail(
      [
        { quantity: 1, unitPrice: 300, discountPercent: 0, vatRate: 20 },
        { quantity: 1, unitPrice: 100, discountPercent: 0, vatRate: 20 },
      ],
      40,
      0,
    )
    expect(r.discountTotal).toBe(40)
    expect(r.total).toBe(360)
    expect(r.lines[0].discount).toBe(30)
    expect(r.lines[1].discount).toBe(10)
    expect(round2(r.net + r.vat)).toBe(r.total)
  })

  it('yuvarlama farkı en büyük satıra yazılır', () => {
    const line = { quantity: 1, unitPrice: 10, discountPercent: 0, vatRate: 20 }
    const r = calculateRetail([line, line, line], 10, 0)
    expect(r.discountTotal).toBe(10)
    expect(r.total).toBe(20)
  })

  it('yüzde iskonto satır iskontosundan sonra uygulanır; hediye satırı sıfırdır', () => {
    expect(calculateRetail([{ quantity: 1, unitPrice: 200, discountPercent: 50, vatRate: 20 }], 0, 10).total).toBe(90)
    expect(calculateRetail([{ quantity: 1, unitPrice: 449, discountPercent: 100, vatRate: 20 }], 0, 0).total).toBe(0)
  })

  it('sepetten büyük indirim hata verir', () => {
    expect(calculateRetail([{ quantity: 1, unitPrice: 100, discountPercent: 0, vatRate: 20 }], 150, 0).error).toMatch(/büyük olamaz/)
  })

  it('kuruş yuvarlaması .5 sıfırdan uzağa', () => {
    expect(round2(0.125)).toBe(0.13)
    expect(round2(-0.125)).toBe(-0.13)
  })

  it('nakit önerileri tam tutarla başlar ve artan sıradadır', () => {
    expect(cashSuggestions(1697)).toEqual([1697, 1700, 1800, 2000])
  })

  it('barkod çarpanı ayrıştırılır', () => {
    expect(parseScan('3*8690001000134')).toEqual({ quantity: 3, code: '8690001000134' })
    expect(parseScan(' 8690001000134 ')).toEqual({ quantity: 1, code: '8690001000134' })
  })
})

describe('Türkçe sayı girişi ve biçimleme', () => {
  it('virgüllü ondalık ve binlik noktası', () => {
    expect(parseDecimal('1.234,50')).toBe(1234.5)
    expect(parseDecimal('12,5')).toBe(12.5)
    expect(parseDecimal('')).toBeNull()
    expect(parseDecimal('abc')).toBeNull()
  })

  it('para ve sayı biçimi', () => {
    expect(formatMoney(1234.5)).toMatch(/^₺1\.234,50$/)
    expect(formatMoney(null)).toBe('—')
    expect(formatNumber(1234.567)).toBe('1.234,57')
  })

  it('koli gösterimi', () => {
    expect(formatCases(130, 24)).toMatch(/5 koli.*10 adet/)
  })
})

describe('EAN-13', () => {
  it('kontrol hanesi ve doğrulama', () => {
    expect(ean13CheckDigit('869000100013')).toBe(4)
    expect(isValidEan13('8690001000134')).toBe(true)
    expect(isValidEan13('8690001000135')).toBe(false)
    expect(isValidEan13('4006381333931')).toBe(true)
  })
})

describe('Fiyat hesaplayıcı (backend MarginMath ile aynı)', () => {
  it('marj ve markup', () => {
    expect(priceForMargin(100, 50)).toBe(200)
    expect(priceForMargin(100, 20)).toBe(125)
    expect(priceForMarkup(100, 50)).toBe(150)
    expect(marginPercent(200, 100)).toBe(50)
    expect(markupPercent(200, 100)).toBe(100)
  })

  it('KDV ekleme / çıkarma', () => {
    expect(addVat(100, 20)).toBe(120)
    expect(removeVat(120, 20)).toBe(100)
  })
})
