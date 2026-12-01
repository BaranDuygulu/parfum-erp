import {
  Banknote, Boxes, FileBarChart, FlaskConical, ShoppingBag, TrendingUp, Truck, Users, type LucideIcon,
} from 'lucide-react'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import type { ReportColumnType } from '@/types'

/** Rapor grubu → simge. Backend grup adları Türkçedir ("Satış", "Kâr", "Stok" ...). */
export const groupIcons: Record<string, LucideIcon> = {
  Satış: ShoppingBag,
  Kâr: TrendingUp,
  Stok: Boxes,
  Üretim: FlaskConical,
  Müşteri: Users,
  Tedarikçi: Truck,
  Finans: Banknote,
}

export const groupIcon = (group: string): LucideIcon => groupIcons[group] ?? FileBarChart

/** Rapor filtre anahtarlarının Türkçe adı (katalog kartında gösterilir). */
export const filterLabels: Record<string, string> = {
  date: 'Tarih aralığı',
  groupBy: 'Gruplama',
  channel: 'Kanal',
  category: 'Kategori',
  customer: 'Müşteri',
  product: 'Ürün',
  supplier: 'Tedarikçi',
}

export type ChartKind = 'time' | 'category'

export interface ChartMeta {
  kind: ChartKind
  value: string
  value2?: string
  format: 'money' | 'number'
  /** Değer maliyetten türetiliyorsa (stok değeri, tüketim maliyeti) grafik yalnız maliyet görme yetkisiyle gösterilir. */
  costBased?: boolean
}

/**
 * Backend rapor grafiği yalnızca {label, value, value2} döndürür; serilerin anlamı rapora göre değişir.
 * Bu tablo serileri adlandırır. Her iki seri de aynı birimdedir (tek eksen).
 */
export const chartMeta: Record<string, ChartMeta> = {
  'sales-summary': { kind: 'time', value: 'Ciro (KDV dahil)', value2: 'Brüt kâr', format: 'money' },
  'product-sales': { kind: 'category', value: 'Net satış', value2: 'Brüt kâr', format: 'money' },
  returns: { kind: 'category', value: 'İade tutarı', format: 'money' },
  'channel-split': { kind: 'time', value: 'Ana işletme net satış', value2: 'Aracı üzerinden', format: 'money' },
  intermediaries: { kind: 'category', value: 'Ana işletmeden alış', value2: 'Aracı son müşteri cirosu', format: 'money' },
  'card-payments': { kind: 'category', value: 'Tutar', format: 'money' },
  profit: { kind: 'time', value: 'Brüt kâr', value2: 'Faaliyet kârı', format: 'money' },
  'stock-valuation': { kind: 'category', value: 'Stok değeri', format: 'money', costBased: true },
  'material-consumption': { kind: 'category', value: 'Tüketim maliyeti', format: 'money', costBased: true },
  production: { kind: 'category', value: 'Üretilen adet', format: 'number' },
  customers: { kind: 'category', value: 'Ciro', format: 'money' },
  receivables: { kind: 'category', value: 'Alacak', format: 'money' },
  suppliers: { kind: 'category', value: 'Alış (KDV dahil)', format: 'money' },
  collections: { kind: 'category', value: 'Tahsilat', value2: "POS'ta satışla alınan", format: 'money' },
}

export const fallbackChartMeta: ChartMeta = { kind: 'category', value: 'Değer', value2: 'İkinci değer', format: 'money' }

/** Özet kartlarında gösterilecek toplamlar (sütun maliyet yetkisiyle kaldırılmışsa atlanır). */
export const highlightKeys: Record<string, string[]> = {
  'sales-summary': ['grand', 'net', 'profit', 'margin'],
  'product-sales': ['units', 'net', 'profit', 'margin'],
  returns: ['units', 'amount', 'cost'],
  profit: ['net', 'grossProfit', 'margin', 'operatingProfit'],
  'profit-by-sale': ['net', 'cost', 'profit', 'margin'],
  'stock-valuation': ['value'],
  'material-consumption': ['cost'],
  production: ['quantity', 'waste', 'totalCost'],
  customers: ['revenue', 'profit', 'balance', 'overdue'],
  receivables: ['total', 'current', 'd90plus'],
  suppliers: ['purchases', 'paid', 'balance'],
  collections: ['amount'],
}

export const numericTypes: ReportColumnType[] = ['Number', 'Money', 'Percent']

/** Rapor hücresindeki değeri sayıya çevirir (sayı olmayan / boş → null). */
export function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : null
}

/** Sütun tipine göre biçimlendirme: para / sayı / yüzde / tarih / metin. Boş değer "—". */
export function formatReportValue(value: unknown, type: ReportColumnType): string {
  if (value === null || value === undefined || value === '') return '—'
  switch (type) {
    case 'Money':
      return formatMoney(toNumber(value))
    case 'Number':
      return formatNumber(toNumber(value))
    case 'Percent':
      return formatPercent(toNumber(value), 1)
    case 'Date':
      return formatDate(String(value))
    case 'DateTime':
      return formatDateTime(String(value))
    default:
      return String(value)
  }
}

/** Grafik ekseni için kısa etiket: "01.09.2026 Sal" → "01.09", uzun adlar kısaltılır. */
export function shortLabel(label: string, max = 16): string {
  const day = /^(\d{2}\.\d{2})\.\d{4}/.exec(label)
  if (day) return day[1]
  return label.length > max ? `${label.slice(0, max - 1)}…` : label
}
