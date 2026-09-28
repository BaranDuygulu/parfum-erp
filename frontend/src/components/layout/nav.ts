import {
  ArrowLeftRight, BadgePercent, BarChart3, Boxes, Building2, Calculator, ClipboardList, Coins, Factory, FileClock, FlaskConical, FolderTree,
  HandCoins, History, LayoutDashboard, Layers, ListChecks, type LucideIcon, Package, PackageOpen, Receipt, ReceiptText, RotateCcw, ScanBarcode,
  ScrollText, Settings2, ShieldCheck, ShoppingBag, ShoppingCart, Sparkles, Tags, TrendingUp, Truck, UserCog, Users, Wallet, Warehouse,
  AlertTriangle, CalendarClock, Landmark, Beaker, Droplets,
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
