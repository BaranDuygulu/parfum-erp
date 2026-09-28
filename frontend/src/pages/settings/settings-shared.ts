import { formatDate, formatDateTime, formatNumber } from '@/lib/format'

/** Backend SystemRoles sabitleri (rol teknik adları). */
export const ADMIN_ROLE = 'Admin'
export const CASHIER_ROLE = 'Cashier'

/** Şifre politikasına uyan (en az 8 karakter, harf + rakam) okunaklı geçici şifre üretir. */
export function generatePassword(length = 10): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ'
  const digits = '23456789'
  const all = letters + digits
  const random = new Uint32Array(length * 2)
  crypto.getRandomValues(random)
  const pick = (set: string, n: number) => set[n % set.length]
  // En az bir harf ve bir rakam garanti; kalanlar karışık.
  const chars = [pick(letters, random[0]), pick(digits, random[1])]
  for (let i = 2; i < length; i++) chars.push(pick(all, random[i]))
  for (let i = chars.length - 1; i > 0; i--) {
    const j = random[length + i] % (i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** Denetim kaydındaki varlık türü (C# sınıf adı) → Türkçe. Bilinmeyen tür olduğu gibi gösterilir. */
export const entityTypeLabels: Record<string, string> = {
  User: 'Kullanıcı',
  Role: 'Rol',
  Brand: 'Marka',
  Category: 'Kategori',
  Product: 'Ürün',
  ProductVariant: 'Ürün varyantı',
  Material: 'Malzeme',
  PriceList: 'Fiyat listesi',
  PriceListItem: 'Fiyat kademesi',
  CustomerPriceListItem: 'Müşteri özel fiyatı',
  Warehouse: 'Depo',
  Recipe: 'Reçete',
  ProductionOrder: 'Üretim emri',
  ProductionBatch: 'Üretim partisi',
  Customer: 'Müşteri',
  Supplier: 'Tedarikçi',
  WholesaleOrder: 'Toptan sipariş',
  PurchaseOrder: 'Satın alma siparişi',
  PurchaseReceipt: 'Mal kabul',
  CashAccount: 'Kasa / banka hesabı',
  CashTransaction: 'Kasa hareketi',
  Payment: 'Tahsilat / ödeme',
  StockDocument: 'Stok belgesi',
  Sale: 'Satış',
  Return: 'İade',
  Setting: 'Sistem ayarı',
}

export const entityTypeLabel = (type: string | null) => (type ? entityTypeLabels[type] ?? type : '—')

/** Denetim kaydı alan adları (C# özellik adı) → Türkçe. */
const propertyLabels: Record<string, string> = {
  Name: 'Ad',
  FullName: 'Ad soyad',
  DisplayName: 'Görünen ad',
  Description: 'Açıklama',
  Email: 'E-posta',
  Phone: 'Telefon',
  Address: 'Adres',
  City: 'Şehir',
  District: 'İlçe',
  IsActive: 'Aktif',
  IsDeleted: 'Silindi',
  IsDefault: 'Varsayılan',
  IsSystem: 'Sistem kaydı',
  IsSample: 'Numune',
  MustChangePassword: 'Şifre değiştirme zorunlu',
  PasswordHash: 'Şifre',
  RetailPrice: 'Perakende fiyatı',
  WholesalePrice: 'Toptan fiyatı',
  UnitCost: 'Birim maliyet',
  UnitPrice: 'Birim fiyat',
  MinQuantity: 'Kademe başlangıcı',
  MinStock: 'Minimum stok',
  MinWholesaleQuantity: 'Minimum toptan miktarı',
  CaseSize: 'Koli içi adet',
  VatRate: 'KDV oranı',
  Barcode: 'Barkod',
  Sku: 'SKU',
  VolumeMl: 'Hacim (ml)',
  CreditLimit: 'Risk limiti',
  PaymentTermDays: 'Vade (gün)',
  PriceListId: 'Fiyat listesi',
  PricesIncludeVat: 'Fiyatlar KDV dahil',
  Type: 'Tür',
  Status: 'Durum',
  Code: 'Kod',
  CompanyName: 'Firma adı',
  ContactName: 'Yetkili',
  TaxNumber: 'Vergi no',
  TaxOffice: 'Vergi dairesi',
  Iban: 'IBAN',
  Currency: 'Para birimi',
  LastPurchasePrice: 'Son alış fiyatı',
  GrandTotal: 'Genel toplam',
  NetTotal: 'Net toplam',
  VatTotal: 'KDV toplamı',
  GrossAmount: 'Brüt tutar',
  DiscountTotal: 'İndirim toplamı',
  Amount: 'Tutar',
  Notes: 'Notlar',
  Note: 'Not',
  ValidUntil: 'Geçerlilik',
  ProductId: 'Ürün',
  ProductVariantId: 'Ürün varyantı',
  CustomerId: 'Müşteri',
  SupplierId: 'Tedarikçi',
  WarehouseId: 'Depo',
  CategoryId: 'Kategori',
  BrandId: 'Marka',
  ParentId: 'Üst kategori',
  Gender: 'Cinsiyet',
  FragranceFamily: 'Koku ailesi',
  ImageUrl: 'Görsel',
  Unit: 'Birim',
  Kind: 'Tür',
  Density: 'Yoğunluk',
  ShelfLifeDays: 'Raf ömrü (gün)',
  DefaultSupplierId: 'Varsayılan tedarikçi',
  Quantity: 'Miktar',
  PlannedQuantity: 'Planlanan miktar',
  RequestedDeliveryDate: 'İstenen teslim tarihi',
}

export const propertyLabel = (key: string) => propertyLabels[key] ?? key

/** Denetim kaydındaki bir alan değerini okunur metne çevirir. */
export function formatAuditValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Evet' : 'Hayır'
  if (typeof value === 'number') return formatNumber(value, 4)
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value)
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return formatDateTime(value.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`)
    return value
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** JSON metnini nesneye çevirir; nesne değilse / çözümlenemezse null. */
export function parseAuditJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}
