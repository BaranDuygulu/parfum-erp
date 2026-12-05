import { describe, expect, it } from 'vitest'
import { allNavItems, homePath, isItemActive, navSections, visibleSections } from '@/components/layout/nav'
import { P } from '@/lib/permissions'

/** Uygulamadaki liste ekranları (detay/yeni kayıt sayfaları hariç). Hepsi menüden bir kez erişilebilir olmalı. */
const listRoutes = [
  '/dashboard', '/pos', '/sales/retail', '/sales/wholesale', '/sales/edocuments', '/returns', '/orders', '/products', '/catalog/categories',
  '/catalog/brands', '/materials/raw', '/materials/packaging', '/production/orders', '/production/history', '/production/recipes',
  '/production/batches', '/stock', '/stock/critical', '/stock/movements', '/stock/lots', '/stock/documents', '/customers/retail',
  '/customers/wholesale', '/accounts', '/barcodes/import', '/barcodes/labels', '/sales/intermediary', '/suppliers', '/purchasing',
  '/purchasing/receipts', '/finance/collections', '/finance/payments', '/finance/cash', '/finance/card-payments', '/finance/transactions',
  '/reports', '/assistant', '/tools/price-calculator', '/settings/users', '/settings/roles', '/settings/price-lists', '/settings/system',
  '/settings/audit', '/settings/backups',
]

const all = (perms: string[]) => (...p: string[]) => p.some((x) => perms.includes(x))
const everything = all(Object.values(P))

describe('menü yapısı', () => {
  it('her liste ekranı menüde tam bir kez bulunur, fazladan ekran yok', () => {
    const tos = allNavItems.map((i) => i.to)
    for (const route of listRoutes) expect(tos.filter((t) => t === route), route).toHaveLength(1)
    expect(new Set(tos).size).toBe(tos.length)
  })

  it('kategori sayısı ve üst seviye öğe sayısı kısa kalır', () => {
    const titled = navSections.filter((s) => s.title)
    expect(titled.map((s) => s.title)).toEqual(['Satış', 'Ürün ve Stok', 'Cari ve Finans', 'Yönetim'])
    const topLevel = visibleSections(everything, false).flatMap((s) => s.items)
    expect(topLevel.length).toBeLessThanOrEqual(17)
  })

  it('yalnız yedekleme yetkisi olan kullanıcı Ayarlar altında doğrudan Yedekleme ekranına gider', () => {
    const backupOnly = all([P.BackupsManage])
    const settings = visibleSections(backupOnly, false).flatMap((s) => s.items).find((i) => i.label === 'Ayarlar')!
    expect(settings.pages.map((p) => p.to)).toEqual(['/settings/backups'])
  })

  it('yetkisi olmayan ekran ve öğe gösterilmez', () => {
    const cashier = all([P.PosUse, P.SalesView, P.CustomersView, P.ProductsView])
    const labels = visibleSections(cashier, true).flatMap((s) => s.items.map((i) => i.label))
    expect(labels).toContain('Satış Yap (POS)')
    expect(labels).not.toContain('Ayarlar')
    expect(labels).not.toContain('Kullanıcılar ve Yetkiler')
    expect(labels).not.toContain('Raporlar')
    // Yetkisi olmayan alt ekran sekmelerde de görünmez (Barkod İçe Aktarma ürün yönetimi ister; Barkod Sorgula kasiyere açık).
    const products = visibleSections(cashier, true).flatMap((s) => s.items).find((i) => i.label === 'Barkod ve Etiket')!
    expect(products.pages.map((p) => p.to)).toEqual(['/barcodes/labels', '/barcodes/lookup'])
  })

  it('gelişmiş modüller yalnız ayar açıkken görünür', () => {
    const off = visibleSections(everything, false).flatMap((s) => s.items.map((i) => i.label))
    const on = visibleSections(everything, true).flatMap((s) => s.items.map((i) => i.label))
    expect(off).not.toContain('Üretim ve Reçeteler')
    expect(on).toContain('Üretim ve Reçeteler')
    expect(on).toContain('Hammadde ve Ambalaj')
  })

  it('depo transferine ait menü ya da metin yok', () => {
    const text = JSON.stringify(navSections.map((s) => ({ t: s.title, i: s.items.map((i) => ({ l: i.label, p: i.pages })) })))
    expect(text.toLocaleLowerCase('tr-TR')).not.toMatch(/transfer|depo seç/)
  })

  it('detay sayfaları doğru menü öğesini etkin gösterir', () => {
    const items = navSections.flatMap((s) => s.items)
    const owner = (path: string) => items.filter((i) => isItemActive(i, path)).map((i) => i.label)
    expect(owner('/sales/123')).toEqual(['Satış Geçmişi'])
    expect(owner('/sales/intermediary/4')).toEqual(['Aracılı Satış'])
    expect(owner('/stock/movements')).toEqual(['Stok'])
    expect(owner('/products/12/edit')).toEqual(['Ürünler'])
    expect(owner('/customers/7')).toEqual(['Müşteriler'])
    expect(owner('/reports/intermediaries')).toEqual(['Raporlar'])
  })

  it('giriş sonrası ilk sayfa yetkiye göre seçilir', () => {
    expect(homePath(everything)).toBe('/dashboard')
    expect(homePath(all([P.PosUse]))).toBe('/pos')
    expect(homePath(all([P.IntermediaryPortal]))).toBe('/portal')
  })
})
