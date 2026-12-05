import {
  BarChart3, Boxes, Droplets, Factory, Handshake, HandCoins, Landmark, LayoutDashboard, type LucideIcon, Barcode, ClipboardList,
  Receipt, RotateCcw, ScanBarcode, Settings2, ShoppingCart, Sparkles, Truck, UserCog, Users, Wrench,
} from 'lucide-react'
import { P } from '@/lib/permissions'

/** Tek bir ekran (rota). Menü öğesinin altındaki sekmelerden biri olarak görünür. */
export interface NavPage {
  label: string
  to: string
  permissions?: string[]
  /** Yalnız tam adreste etkin (ör. /stock, /stock/critical ile karışmasın). */
  end?: boolean
  keywords?: string
  /** Yalnız Ayarlar → Sistem → "Gelişmiş modüller" açıkken görünür (sayfa ve veri her durumda korunur). */
  advanced?: boolean
}

/**
 * Menü öğesi: kenar çubuğunda tek satır. Birden çok ekranı varsa bu ekranlar içerik alanının üstünde sekme olarak gösterilir;
 * böylece menü kısa kalır, hiçbir ekran kaybolmaz.
 */
export interface NavItem {
  label: string
  icon: LucideIcon
  pages: NavPage[]
  shortcut?: string
  /** Sekme olmayan ama bu öğeye ait detay adresleri (ör. /sales/123). */
  match?: RegExp
  advanced?: boolean
}

export interface NavSection {
  /** Başlıksız grup her zaman açıktır (Ana Sayfa, POS, Raporlar). */
  title?: string
  items: NavItem[]
}

/** Ekranların kısa açıklamaları (sayfa rehberi ve arama). */
export const navDescriptions: Record<string, string> = {
  '/dashboard': 'Satış, kâr, stok, tahsilat ve yaklaşan işleri tek ekranda izleyin.',
  '/pos': 'Barkod veya ürün aramasıyla perakende satışı oluşturup ödeme alın.',
  '/sales/retail': 'POS üzerinden tamamlanan perakende satışları ve fişleri inceleyin.',
  '/sales/wholesale': 'Toptan sevkiyat ve satış belgelerini, tutarlarıyla takip edin.',
  '/orders': 'Toptan müşterilerin siparişlerini hazırlayın, sevk edin ve durumlarını yönetin.',
  '/returns': 'Satış iadelerini kaydedin; sağlam ürünleri stoğa, hasarlıları fireye alın.',
  '/products': 'Parfüm çeşitlerini, hacim varyantlarını, fiyatları ve barkodları yönetin.',
  '/materials/raw': 'Esans, alkol ve diğer üretim hammaddelerinin stok ve lotlarını izleyin.',
  '/materials/packaging': 'Şişe, kapak, kutu ve etiket gibi ambalaj stoklarını yönetin.',
  '/catalog/categories': 'Ürünleri rapor ve filtrelerde kullanılacak kategorilere ayırın.',
  '/catalog/brands': 'Ürünlerde kullanılacak marka kayıtlarını yönetin.',
  '/production/orders': 'Reçeteye göre üretim emri oluşturun, ihtiyaçları kontrol edip üretimi tamamlayın.',
  '/production/recipes': 'Ürün bileşenlerini ve reçete sürümlerini tanımlayın.',
  '/production/history': 'Tamamlanan ve iptal edilen üretim emirlerinin geçmişini inceleyin.',
  '/production/batches': 'Üretim partilerini, kullanılan hammaddeleri ve izlenebilirliği takip edin.',
  '/stock': 'Merkez depodaki ürün ve malzeme miktarlarını görün.',
  '/stock/movements': 'Üretim, satış, satın alma ve düzeltmelerden doğan stok hareketlerini inceleyin.',
  '/stock/critical': 'Minimum seviyenin altındaki veya kritik seviyeye yaklaşan stokları görün.',
  '/stock/lots': 'Lot numaralarını ve son kullanma tarihlerini izleyin.',
  '/stock/documents': 'Stok açılışı, sayım düzeltmesi, fire, numune ve hediye kaydedin.',
  '/customers/retail': 'Perakende müşterilerini, alışveriş geçmişlerini ve iletişim bilgilerini yönetin.',
  '/customers/wholesale': 'Bayi ve toptan müşterileri, özel fiyatları ve risk bilgilerini yönetin.',
  '/accounts': 'Müşteri ve tedarikçi cari bakiyelerini ve belge bakiyelerini takip edin.',
  '/suppliers': 'Tedarikçi kartlarını, iletişim bilgilerini ve cari durumlarını yönetin.',
  '/purchasing': 'Satın alma siparişi açın ve gelen malzemeleri stoklara kabul edin.',
  '/purchasing/receipts': 'Geçmiş mal kabullerini, lotları ve satın alma belgelerini inceleyin.',
  '/finance/collections': 'Müşteri tahsilatlarını kaydedip açık bakiyelere dağıtın.',
  '/finance/payments': 'Tedarikçi ödemelerini kaydedip cari bakiyeleri güncelleyin.',
  '/finance/cash': 'Kasa ve banka hesaplarındaki gelir, gider ve virmanları izleyin.',
  '/sales/edocuments': 'Satışlara bağlı e-Fatura / e-Arşiv taslaklarının ve gönderim durumlarının listesi.',
  '/finance/card-payments': 'Kart çekimlerini ve banka POS cihazından yapılması gereken kart iadelerini takip edin.',
  '/finance/transactions': 'Cari hesaplarda oluşan satış, ödeme ve düzeltme hareketlerini inceleyin.',
  '/reports/sales-summary': 'Seçilen dönemin satışlarını kanal ve tarih bazında özetleyin.',
  '/reports/profit': 'Satışların kârını ve ürün kârlılığını, ürün kartındaki alış maliyetine göre raporlayın.',
  '/reports/stock-valuation': 'Eldeki stok miktarını ve stok değerini inceleyin.',
  '/reports/production': 'Üretim miktarlarını ve tüketimleri raporlayın.',
  '/reports/customers': 'Müşteri cirosu, sipariş sıklığı ve bakiye analizlerini görün.',
  '/reports/suppliers': 'Tedarikçi satın alma ve ödeme hareketlerini raporlayın.',
  '/reports/intermediaries': 'Aracı satıcı bazında ana işletme cirosu, aracının satışları, fiyat farkı ve borç.',
  '/reports': 'Satış, kâr, stok, üretim, cari, aracı ve tahsilat raporlarını açın ve dışa aktarın.',
  '/assistant': 'Gerçek işletme verilerine dayalı sorular sorun; asistan bilmediğini belirtir.',
  '/tools/price-calculator': 'Elle girilen maliyet ve marjla fiyat senaryosu hesaplayın (ürünlere otomatik uygulanmaz).',
  '/settings/users': 'Kullanıcı hesaplarını, durumlarını ve rol atamalarını yönetin.',
  '/settings/roles': 'Rollere göre ekran ve işlem yetkilerini düzenleyin.',
  '/settings/price-lists': 'Toptan fiyat kademelerini ve fiyat listelerini tanımlayın.',
  '/settings/system': 'Firma bilgisi, KDV, stok, POS ve yazıcı tercihlerini ayarlayın.',
  '/settings/audit': 'Kullanıcıların önemli değişikliklerini ve önceki/yeni değerleri inceleyin.',
  '/barcodes/labels': 'Barkod etiketlerini önizleyip etiket yazıcısından basın; ölçü ve kalibrasyonu ayarlayın.',
  '/barcodes/import': 'Eski barkodlarınızı Excel/CSV dosyasından kontrol ederek ürünlere bağlayın.',
  '/sales/intermediary': 'Aracıya ürün satın (fiyat elle), aracıların elindeki ürünleri, kendi satışlarını ve borçlarını izleyin.',
  '/settings/mobile': 'Android uygulaması, bağlı telefonlar, senkronizasyon kayıtları, yerel ağ ve uzak erişim (Cloudflare) ayarları.',
  '/barcodes/lookup': 'Kamerayla ya da elle barkod okutup ürünün fiyatını ve stoğunu görün.',
  '/settings/backups': 'Veritabanını yedekleyin, yedeklerin sağlamlığını test edin, ek kopya konumlarını ve geri yüklemeyi yönetin.',
}

/**
 * Ana menü. 4 kategori + başlıksız üst grup; her ekran tek yerde. Bir öğenin birden çok ekranı içerikte sekme olarak görünür.
 */
export const navSections: NavSection[] = [
  {
    items: [
      { label: 'Ana Sayfa', icon: LayoutDashboard, pages: [{ label: 'Ana Sayfa', to: '/dashboard', permissions: [P.DashboardView], keywords: 'dashboard özet ciro' }] },
      { label: 'Satış Yap (POS)', icon: ScanBarcode, shortcut: 'F1', pages: [{ label: 'Satış Yap (POS)', to: '/pos', permissions: [P.PosUse], keywords: 'pos kasa satış barkod hızlı' }] },
      {
        label: 'Raporlar',
        icon: BarChart3,
        pages: [
          { label: 'Tüm Raporlar', to: '/reports', permissions: [P.ReportsView, P.ReportsFinancial], end: true, keywords: 'rapor excel pdf' },
          { label: 'Satış', to: '/reports/sales-summary', permissions: [P.ReportsView] },
          { label: 'Kâr', to: '/reports/profit', permissions: [P.ReportsFinancial] },
          { label: 'Stok', to: '/reports/stock-valuation', permissions: [P.ReportsView], keywords: 'stok değeri' },
          { label: 'Aracı', to: '/reports/intermediaries', permissions: [P.ReportsFinancial], keywords: 'aracı satıcı raporu' },
          { label: 'Müşteri', to: '/reports/customers', permissions: [P.ReportsFinancial] },
          { label: 'Tedarikçi', to: '/reports/suppliers', permissions: [P.ReportsFinancial] },
          { label: 'Üretim', to: '/reports/production', permissions: [P.ReportsView], advanced: true },
        ],
      },
    ],
  },
  {
    title: 'Satış',
    items: [
      {
        label: 'Satış Geçmişi',
        icon: Receipt,
        match: /^\/sales\/\d+/,
        pages: [
          { label: 'Perakende', to: '/sales/retail', permissions: [P.SalesView], keywords: 'perakende satışlar fiş' },
          { label: 'Toptan', to: '/sales/wholesale', permissions: [P.SalesView], keywords: 'toptan satışlar sevkiyat fatura' },
          { label: 'e-Fatura / e-Arşiv', to: '/sales/edocuments', permissions: [P.SalesView], keywords: 'efatura earşiv ettn gib' },
        ],
      },
      { label: 'Toptan Siparişler', icon: ClipboardList, pages: [{ label: 'Toptan Siparişler', to: '/orders', permissions: [P.WholesaleView], keywords: 'sipariş bayi' }] },
      {
        label: 'Aracılı Satış',
        icon: Handshake,
        match: /^\/intermediaries/,
        pages: [{ label: 'Aracılı Satış', to: '/sales/intermediary', permissions: [P.IntermediariesManage], keywords: 'aracı bayi komisyoncu mobil emanet' }],
      },
      { label: 'İadeler', icon: RotateCcw, pages: [{ label: 'İadeler', to: '/returns', permissions: [P.ReturnsManage, P.SalesView], keywords: 'iade' }] },
    ],
  },
  {
    title: 'Ürün ve Stok',
    items: [
      {
        label: 'Ürünler',
        icon: Sparkles,
        pages: [
          { label: 'Ürünler', to: '/products', permissions: [P.ProductsView], keywords: 'parfüm sku barkod' },
          { label: 'Kategoriler', to: '/catalog/categories', permissions: [P.ProductsView] },
          { label: 'Markalar', to: '/catalog/brands', permissions: [P.ProductsView] },
        ],
      },
      {
        label: 'Barkod ve Etiket',
        icon: Barcode,
        pages: [
          { label: 'Etiket Yazdırma', to: '/barcodes/labels', permissions: [P.ProductsView], keywords: 'etiket barkod yazıcı xprinter' },
          { label: 'Barkod İçe Aktarma', to: '/barcodes/import', permissions: [P.ProductsManage], keywords: 'excel csv eski barkod' },
          { label: 'Barkod Sorgula', to: '/barcodes/lookup', permissions: [P.ProductsView, P.StockView, P.PosUse], keywords: 'barkod kamera okut sorgu fiyat stok' },
        ],
      },
      {
        label: 'Stok',
        icon: Boxes,
        pages: [
          { label: 'Stok Durumu', to: '/stock', permissions: [P.StockView], end: true, keywords: 'stok miktar' },
          { label: 'Hareketler', to: '/stock/movements', permissions: [P.StockView], keywords: 'stok hareketleri defter' },
          { label: 'Kritik Stok', to: '/stock/critical', permissions: [P.StockView], keywords: 'kritik minimum' },
          { label: 'Lot / SKT', to: '/stock/lots', permissions: [P.StockView], keywords: 'son kullanma parti lot' },
          { label: 'Sayım / Fire / Numune', to: '/stock/documents', permissions: [P.StockView], keywords: 'sayım fire numune hediye açılış' },
        ],
      },
      {
        label: 'Satın Alma',
        icon: ShoppingCart,
        pages: [
          { label: 'Satın Alma Siparişleri', to: '/purchasing', permissions: [P.PurchasingView], end: true, keywords: 'satın alma mal kabul' },
          { label: 'Alış Geçmişi', to: '/purchasing/receipts', permissions: [P.PurchasingView], keywords: 'mal kabul alış' },
        ],
      },
      {
        label: 'Üretim ve Reçeteler',
        icon: Factory,
        advanced: true,
        pages: [
          { label: 'Üretim Emirleri', to: '/production/orders', permissions: [P.ProductionView], keywords: 'üretim emri' },
          { label: 'Reçeteler', to: '/production/recipes', permissions: [P.RecipesView], keywords: 'reçete bom formül' },
          { label: 'Üretim Geçmişi', to: '/production/history', permissions: [P.ProductionView] },
          { label: 'Partiler', to: '/production/batches', permissions: [P.ProductionView], keywords: 'batch lot prf parti' },
        ],
      },
      {
        label: 'Hammadde ve Ambalaj',
        icon: Droplets,
        advanced: true,
        match: /^\/materials\/\d+/,
        pages: [
          { label: 'Hammaddeler', to: '/materials/raw', permissions: [P.MaterialsView], keywords: 'hammadde esans alkol' },
          { label: 'Ambalajlar', to: '/materials/packaging', permissions: [P.MaterialsView], keywords: 'ambalaj şişe kapak kutu etiket' },
        ],
      },
    ],
  },
  {
    title: 'Cari ve Finans',
    items: [
      {
        label: 'Müşteriler',
        icon: Users,
        match: /^\/customers\/\d+/,
        pages: [
          { label: 'Perakende', to: '/customers/retail', permissions: [P.CustomersView], keywords: 'perakende müşteriler' },
          { label: 'Toptan / Bayi', to: '/customers/wholesale', permissions: [P.CustomersView], keywords: 'toptan müşteriler bayi' },
        ],
      },
      { label: 'Tedarikçiler', icon: Truck, pages: [{ label: 'Tedarikçiler', to: '/suppliers', permissions: [P.SuppliersView, P.PurchasingView], keywords: 'tedarikçi' }] },
      {
        label: 'Cari Hesaplar',
        icon: Landmark,
        pages: [
          { label: 'Cari Hesaplar', to: '/accounts', permissions: [P.AccountsView], keywords: 'bakiye borç alacak cari' },
          { label: 'Cari Hareketler', to: '/finance/transactions', permissions: [P.AccountsView], keywords: 'cari hareketler ekstre' },
        ],
      },
      {
        label: 'Kasa, Tahsilat, Ödeme',
        icon: HandCoins,
        pages: [
          { label: 'Tahsilatlar', to: '/finance/collections', permissions: [P.AccountsView, P.PaymentsManage], keywords: 'tahsilat' },
          { label: 'Ödemeler', to: '/finance/payments', permissions: [P.AccountsView, P.PaymentsManage], keywords: 'tedarikçi ödeme' },
          { label: 'Kasa ve Banka', to: '/finance/cash', permissions: [P.CashView], keywords: 'kasa banka gider virman' },
          { label: 'Kart İşlemleri', to: '/finance/card-payments', permissions: [P.SalesView], keywords: 'kart pos slip provizyon iade' },
        ],
      },
    ],
  },
  {
    title: 'Yönetim',
    items: [
      {
        label: 'Kullanıcılar ve Yetkiler',
        icon: UserCog,
        pages: [
          { label: 'Kullanıcılar', to: '/settings/users', permissions: [P.UsersManage], keywords: 'kullanıcı' },
          { label: 'Mobil ve Senkronizasyon', to: '/settings/mobile', permissions: [P.UsersManage], keywords: 'mobil telefon android apk uygulama senkron oturum cihaz uzak erişim cloudflare wifi qr' },
          { label: 'Roller ve Yetkiler', to: '/settings/roles', permissions: [P.UsersManage], keywords: 'rol yetki' },
        ],
      },
      {
        label: 'Ayarlar',
        icon: Settings2,
        pages: [
          { label: 'Şirket ve Sistem', to: '/settings/system', permissions: [P.SettingsManage], keywords: 'firma şirket kdv pos yazıcı ayar' },
          { label: 'Fiyat Listeleri', to: '/settings/price-lists', permissions: [P.PricingManage], keywords: 'kademe toptan fiyat' },
          { label: 'Yedekleme', to: '/settings/backups', permissions: [P.BackupsManage], keywords: 'yedek geri yükleme backup kopya' },
          { label: 'Denetim Kaydı', to: '/settings/audit', permissions: [P.AuditView], keywords: 'denetim kayıt audit log geçmiş' },
        ],
      },
      {
        label: 'Araçlar',
        icon: Wrench,
        advanced: true,
        pages: [
          { label: 'AI Asistan', to: '/assistant', permissions: [P.AssistantUse], keywords: 'soru yapay zeka asistan' },
          { label: 'Fiyat Hesaplama', to: '/tools/price-calculator', permissions: [P.CostsView], keywords: 'fiyat senaryo' },
        ],
      },
    ],
  },
]

/** Bir ekranın düz listesi (arama, favoriler, alt menü, giriş sonrası yönlendirme). */
export interface NavEntry extends NavPage {
  icon: LucideIcon
  /** "Stok › Hareketler" gibi tam ad. */
  fullLabel: string
  shortcut?: string
}

export const allNavItems: NavEntry[] = navSections.flatMap((s) =>
  s.items.flatMap((item) =>
    item.pages.map((p) => ({
      ...p,
      advanced: p.advanced || item.advanced,
      icon: item.icon,
      shortcut: item.shortcut,
      fullLabel: item.pages.length > 1 && p.label !== item.label ? `${item.label} › ${p.label}` : p.label,
    })),
  ),
)

type Can = (...p: string[]) => boolean
const allowed = (can: Can, p: NavPage) => !p.permissions || can(...p.permissions)

/** Yetkiye ve "Gelişmiş modüller" ayarına göre görünen menü (her öğede yalnız erişilebilen ekranlar). */
export function visibleSections(can: Can, showAdvanced = false): NavSection[] {
  return navSections
    .map((s) => ({
      ...s,
      items: s.items
        .filter((i) => !i.advanced || showAdvanced)
        .map((i) => ({ ...i, pages: i.pages.filter((p) => allowed(can, p) && (!p.advanced || showAdvanced)) }))
        .filter((i) => i.pages.length > 0),
    }))
    .filter((s) => s.items.length > 0)
}

/** Ekran bu adreste etkin mi? */
export function isPageActive(page: NavPage, pathname: string) {
  return page.end ? pathname === page.to : pathname === page.to || pathname.startsWith(page.to + '/')
}

/** Menü öğesi bu adreste etkin mi (sekmelerinden biri ya da detay sayfası)? */
export function isItemActive(item: NavItem, pathname: string) {
  return item.pages.some((p) => pathname === p.to || pathname.startsWith(p.to + '/')) || (item.match?.test(pathname) ?? false)
}

/** Kullanıcının ilk erişebildiği sayfa (giriş sonrası yönlendirme). */
export function homePath(can: Can): string {
  const first = allNavItems.find((i) => !i.advanced && allowed(can, i))?.to
  // Yalnız aracı portalı yetkisi olan hesap (Aracı Satıcı) doğrudan portala gider.
  if (!first && can(P.IntermediaryPortal)) return '/portal'
  return first ?? '/profile'
}
