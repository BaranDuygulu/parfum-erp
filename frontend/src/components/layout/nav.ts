import {
  ArrowLeftRight, BadgePercent, BarChart3, Boxes, Building2, Calculator, ClipboardList, Coins, Factory, FileClock, FlaskConical, FolderTree,
  HandCoins, History, LayoutDashboard, Layers, ListChecks, type LucideIcon, Package, PackageOpen, Receipt, ReceiptText, RotateCcw, ScanBarcode,
  ScrollText, Settings2, ShieldCheck, ShoppingBag, ShoppingCart, Sparkles, Tags, TrendingUp, Truck, UserCog, Users, Wallet, Warehouse,
  AlertTriangle, CalendarClock, Landmark, Beaker, Droplets, DatabaseBackup,
} from 'lucide-react'
import { P } from '@/lib/permissions'

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  permissions?: string[]
  shortcut?: string
  end?: boolean
  keywords?: string
}

/** Kısa açıklamalar; menü rehberinde her ekranın amacı gösterilir. */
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
  '/production/recipes': 'Ürün bileşenlerini ve reçete sürümlerini tanımlayıp maliyeti hesaplayın.',
  '/production/history': 'Tamamlanan ve iptal edilen üretim emirlerinin geçmişini inceleyin.',
  '/production/batches': 'Üretim partilerini, kullanılan hammaddeleri ve izlenebilirliği takip edin.',
  '/stock': 'Ürün ve malzemelerin depo bazında mevcut miktarını görün.',
  '/stock/movements': 'Üretim, satış, satın alma ve düzeltmelerden doğan stok hareketlerini inceleyin.',
  '/stock/critical': 'Minimum seviyenin altındaki veya kritik seviyeye yaklaşan stokları görün.',
  '/stock/lots': 'Lot numaralarını ve son kullanma tarihlerini izleyin.',
  '/stock/documents': 'Stok açılışı, sayım, fire, numune, hediye ve depo transferi kaydedin.',
  '/stock/warehouses': 'Depoları tanımlayın ve depo bazındaki stokları düzenleyin.',
  '/customers/retail': 'Perakende müşterilerini, alışveriş geçmişlerini ve iletişim bilgilerini yönetin.',
  '/customers/wholesale': 'Bayi ve toptan müşterileri, özel fiyatları ve risk bilgilerini yönetin.',
  '/accounts': 'Müşteri ve tedarikçi cari bakiyelerini ve belge bakiyelerini takip edin.',
  '/suppliers': 'Tedarikçi kartlarını, iletişim bilgilerini ve cari durumlarını yönetin.',
  '/purchasing': 'Satın alma siparişi açın ve gelen malzemeleri stoklara kabul edin.',
  '/purchasing/receipts': 'Geçmiş mal kabullerini, lotları ve satın alma belgelerini inceleyin.',
  '/finance/collections': 'Müşteri tahsilatlarını kaydedip açık bakiyelere dağıtın.',
  '/finance/payments': 'Tedarikçi ödemelerini kaydedip cari bakiyeleri güncelleyin.',
  '/finance/cash': 'Kasa ve banka hesaplarındaki gelir, gider ve virmanları izleyin.',
  '/finance/transactions': 'Cari hesaplarda oluşan satış, ödeme ve düzeltme hareketlerini inceleyin.',
  '/reports/sales-summary': 'Seçilen dönemin satışlarını kanal ve tarih bazında özetleyin.',
  '/reports/profit': 'Satışların maliyet sonrası kârını ve ürün kârlılığını raporlayın.',
  '/reports/stock-valuation': 'Eldeki stok miktarını ve maliyet bazlı stok değerini inceleyin.',
  '/reports/production': 'Üretim miktarlarını, tüketimleri ve üretim maliyetlerini raporlayın.',
  '/reports/customers': 'Müşteri cirosu, sipariş sıklığı ve bakiye analizlerini görün.',
  '/reports/suppliers': 'Tedarikçi satın alma ve ödeme hareketlerini raporlayın.',
  '/reports': 'Satış, kâr, stok, üretim, cari ve tahsilat raporlarını açın ve dışa aktarın.',
  '/assistant': 'Gerçek işletme verilerine dayalı sorular sorun; asistan bilmediğini belirtir.',
  '/tools/price-calculator': 'Maliyet, hedef marj ve vergilerle fiyat senaryolarını hesaplayın.',
  '/settings/users': 'Kullanıcı hesaplarını, durumlarını ve rol atamalarını yönetin.',
  '/settings/roles': 'Rollere göre ekran ve işlem yetkilerini düzenleyin.',
  '/settings/price-lists': 'Toptan fiyat kademelerini ve fiyat listelerini tanımlayın.',
  '/settings/system': 'Firma bilgisi, para birimi, KDV, stok ve POS tercihlerini ayarlayın.',
  '/settings/audit': 'Kullanıcıların önemli değişikliklerini ve önceki/yeni değerleri inceleyin.',
  '/settings/backups': 'Veritabanını yedekleyin, yedeklerin sağlamlığını test edin, ek kopya konumlarını ve geri yüklemeyi yönetin.',
}

export interface NavSection {
  title?: string
  items: NavItem[]
}

export const navSections: NavSection[] = [
  {
    items: [{ label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, permissions: [P.DashboardView], keywords: 'ana sayfa özet' }],
  },
  {
    title: 'Satış',
    items: [
      { label: 'POS', to: '/pos', icon: ScanBarcode, permissions: [P.PosUse], shortcut: 'F1', keywords: 'kasa satış barkod' },
      { label: 'Perakende Satışlar', to: '/sales/retail', icon: Receipt, permissions: [P.SalesView], keywords: 'fiş' },
      { label: 'Toptan Satışlar', to: '/sales/wholesale', icon: ReceiptText, permissions: [P.SalesView], keywords: 'sevkiyat fatura' },
      { label: 'Siparişler', to: '/orders', icon: ClipboardList, permissions: [P.WholesaleView], keywords: 'toptan sipariş' },
      { label: 'İadeler', to: '/returns', icon: RotateCcw, permissions: [P.ReturnsManage, P.SalesView] },
    ],
  },
  {
    title: 'Ürünler',
    items: [
      { label: 'Parfümler', to: '/products', icon: Sparkles, permissions: [P.ProductsView], keywords: 'ürün sku barkod' },
      { label: 'Hammaddeler', to: '/materials/raw', icon: Droplets, permissions: [P.MaterialsView], keywords: 'esans alkol' },
      { label: 'Ambalajlar', to: '/materials/packaging', icon: PackageOpen, permissions: [P.MaterialsView], keywords: 'şişe kapak kutu etiket' },
      { label: 'Kategoriler', to: '/catalog/categories', icon: FolderTree, permissions: [P.ProductsView] },
      { label: 'Markalar', to: '/catalog/brands', icon: Tags, permissions: [P.ProductsView] },
    ],
  },
  {
    title: 'Üretim',
    items: [
      { label: 'Üretim Emirleri', to: '/production/orders', icon: Factory, permissions: [P.ProductionView] },
      { label: 'Reçeteler', to: '/production/recipes', icon: FlaskConical, permissions: [P.RecipesView], keywords: 'bom formül' },
      { label: 'Üretim Geçmişi', to: '/production/history', icon: History, permissions: [P.ProductionView] },
      { label: 'Partiler', to: '/production/batches', icon: Layers, permissions: [P.ProductionView], keywords: 'batch lot prf' },
    ],
  },
  {
    title: 'Stok',
    items: [
      { label: 'Stok Durumu', to: '/stock', icon: Boxes, permissions: [P.StockView], end: true },
      { label: 'Stok Hareketleri', to: '/stock/movements', icon: ArrowLeftRight, permissions: [P.StockView] },
      { label: 'Kritik Stoklar', to: '/stock/critical', icon: AlertTriangle, permissions: [P.StockView] },
      { label: 'Lot / SKT', to: '/stock/lots', icon: CalendarClock, permissions: [P.StockView], keywords: 'son kullanma parti' },
      { label: 'Fire / Transfer', to: '/stock/documents', icon: ListChecks, permissions: [P.StockView], keywords: 'numune hediye sayım' },
      { label: 'Depolar', to: '/stock/warehouses', icon: Warehouse, permissions: [P.StockView] },
    ],
  },
  {
    title: 'Müşteriler',
    items: [
      { label: 'Perakende', to: '/customers/retail', icon: Users, permissions: [P.CustomersView] },
      { label: 'Toptan', to: '/customers/wholesale', icon: Building2, permissions: [P.CustomersView], keywords: 'bayi' },
      { label: 'Cari Hesaplar', to: '/accounts', icon: Landmark, permissions: [P.AccountsView], keywords: 'bakiye borç alacak' },
    ],
  },
  {
    title: 'Tedarik',
    items: [
      { label: 'Tedarikçiler', to: '/suppliers', icon: Truck, permissions: [P.SuppliersView] },
      { label: 'Satın Alma', to: '/purchasing', icon: ShoppingCart, permissions: [P.PurchasingView], end: true },
      { label: 'Alış Geçmişi', to: '/purchasing/receipts', icon: FileClock, permissions: [P.PurchasingView], keywords: 'mal kabul' },
    ],
  },
  {
    title: 'Finans',
    items: [
      { label: 'Tahsilatlar', to: '/finance/collections', icon: HandCoins, permissions: [P.AccountsView, P.PaymentsManage] },
      { label: 'Ödemeler', to: '/finance/payments', icon: Coins, permissions: [P.AccountsView, P.PaymentsManage], keywords: 'tedarikçi ödeme' },
      { label: 'Kasa', to: '/finance/cash', icon: Wallet, permissions: [P.CashView], keywords: 'banka gider' },
      { label: 'Cari Hareketler', to: '/finance/transactions', icon: ScrollText, permissions: [P.AccountsView] },
    ],
  },
  {
    title: 'Raporlar',
    items: [
      { label: 'Satış', to: '/reports/sales-summary', icon: BarChart3, permissions: [P.ReportsView] },
      { label: 'Kâr', to: '/reports/profit', icon: TrendingUp, permissions: [P.ReportsFinancial] },
      { label: 'Stok', to: '/reports/stock-valuation', icon: Package, permissions: [P.ReportsView] },
      { label: 'Üretim', to: '/reports/production', icon: Beaker, permissions: [P.ReportsView] },
      { label: 'Müşteri', to: '/reports/customers', icon: Users, permissions: [P.ReportsFinancial] },
      { label: 'Tedarikçi', to: '/reports/suppliers', icon: Truck, permissions: [P.ReportsFinancial] },
      { label: 'Tüm raporlar', to: '/reports', icon: ShoppingBag, permissions: [P.ReportsView, P.ReportsFinancial], end: true },
    ],
  },
  {
    title: 'Araçlar',
    items: [
      { label: 'AI Asistan', to: '/assistant', icon: Sparkles, permissions: [P.AssistantUse], keywords: 'soru yapay zeka' },
      { label: 'Fiyat Hesaplama', to: '/tools/price-calculator', icon: Calculator, permissions: [P.CostsView], keywords: 'marj kar' },
    ],
  },
  {
    title: 'Ayarlar',
    items: [
      { label: 'Kullanıcılar', to: '/settings/users', icon: UserCog, permissions: [P.UsersManage] },
      { label: 'Roller', to: '/settings/roles', icon: ShieldCheck, permissions: [P.UsersManage], keywords: 'yetki' },
      { label: 'Fiyat Listeleri', to: '/settings/price-lists', icon: BadgePercent, permissions: [P.PricingManage], keywords: 'kademe toptan fiyat' },
      { label: 'Sistem Ayarları', to: '/settings/system', icon: Settings2, permissions: [P.SettingsManage], keywords: 'firma kdv pos' },
      { label: 'Denetim Kaydı', to: '/settings/audit', icon: FileClock, permissions: [P.AuditView], keywords: 'denetim kayıt audit log geçmiş' },
      { label: 'Yedekleme', to: '/settings/backups', icon: DatabaseBackup, permissions: [P.BackupsManage], keywords: 'yedek geri yükleme backup kopya bulut' },
    ],
  },
]

export const allNavItems = navSections.flatMap((s) => s.items)

export function visibleSections(can: (...p: string[]) => boolean): NavSection[] {
  return navSections
    .map((s) => ({ ...s, items: s.items.filter((i) => !i.permissions || can(...i.permissions)) }))
    .filter((s) => s.items.length > 0)
}

/** Kullanıcının ilk erişebildiği sayfa (giriş sonrası yönlendirme). */
export function homePath(can: (...p: string[]) => boolean): string {
  return allNavItems.find((i) => !i.permissions || can(...i.permissions))?.to ?? '/profile'
}
