import { describe, expect, it } from 'vitest'
import { lineAmounts } from '@/pages/intermediaries/intermediary-math'
import { navSections } from '@/components/layout/nav'

describe('aracılı satış ekran hesapları', () => {
  it('KDV hariç fiyat: KDV üstüne eklenir', () => {
    expect(lineAmounts(1, 450, 20, false)).toEqual({ net: 450, vat: 90, total: 540 })
  })

  it('KDV dahil fiyat: KDV içinden ayrılır', () => {
    expect(lineAmounts(1, 720, 20, true)).toEqual({ net: 600, vat: 120, total: 720 })
    expect(lineAmounts(3, 99.99, 20, true)).toEqual({ net: 249.98, vat: 49.99, total: 299.97 })
  })

  it('KDV oranı sıfırsa net = toplam', () => {
    expect(lineAmounts(2, 100, 0, true)).toEqual({ net: 200, vat: 0, total: 200 })
  })
})

describe('menü', () => {
  it('Aracılı Satış yalnız Satış kategorisinde ve tek kez bulunur', () => {
    const all = navSections.flatMap((s) => s.items.flatMap((i) => i.pages.map((p) => ({ section: s.title, item: i.label, ...p }))))
    const matches = all.filter((p) => p.to === '/sales/intermediary' || p.to === '/intermediaries')
    expect(matches).toHaveLength(1)
    expect(matches[0].section).toBe('Satış')
    expect(matches[0].item).toBe('Aracılı Satış')
  })
})
