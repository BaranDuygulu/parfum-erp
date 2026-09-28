import { format, formatDistanceToNowStrict, isValid, parseISO } from 'date-fns'
import { tr } from 'date-fns/locale'

const LOCALE = 'tr-TR'

const moneyFormatter = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'TRY', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const moneyWholeFormatter = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'TRY', maximumFractionDigits: 0 })
const compactMoneyFormatter = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'TRY', notation: 'compact', maximumFractionDigits: 1 })

/** ₺1.234,56 */
export function formatMoney(value: number | null | undefined, options: { whole?: boolean; compact?: boolean } = {}): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  if (options.compact && Math.abs(value) >= 10_000) return compactMoneyFormatter.format(value)
  return (options.whole ? moneyWholeFormatter : moneyFormatter).format(value)
}

/** 1.234,5 */
export function formatNumber(value: number | null | undefined, maxFractionDigits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: maxFractionDigits }).format(value)
}

/** %12,5 — değer yüzde cinsindendir (12.5 → %12,5). */
export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  return new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(value / 100)
}

export function formatSignedPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return '—'
  const text = formatPercent(Math.abs(value), digits)
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text
}

function toDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null
  const date = typeof value === 'string' ? parseISO(value) : value
  return isValid(date) ? date : null
}

/** 28.09.2026 */
export function formatDate(value: string | Date | null | undefined): string {
  const date = toDate(value)
  return date ? format(date, 'dd.MM.yyyy', { locale: tr }) : '—'
}

/** 28.09.2026 14:35 */
export function formatDateTime(value: string | Date | null | undefined): string {
  const date = toDate(value)
  return date ? format(date, 'dd.MM.yyyy HH:mm', { locale: tr }) : '—'
}

/** 28 Eyl 2026 */
export function formatDateShort(value: string | Date | null | undefined): string {
  const date = toDate(value)
  return date ? format(date, 'd MMM yyyy', { locale: tr }) : '—'
}

/** "3 gün önce" */
export function formatRelative(value: string | Date | null | undefined): string {
  const date = toDate(value)
  return date ? `${formatDistanceToNowStrict(date, { locale: tr })} önce` : '—'
}

/** Yerel tarihi API'nin beklediği yyyy-MM-dd biçimine çevirir. */
export function toIsoDate(date: Date): string {
  return format(date, 'yyyy-MM-dd')
}

export function formatQuantity(value: number | null | undefined, unit?: string): string {
  const text = formatNumber(value, 3)
  return unit ? `${text} ${unit}` : text
}

/** "5 koli (120 adet)" / "5 koli + 10 adet (130 adet)" / "12 adet" */
export function formatCases(units: number, caseSize: number): string {
  if (caseSize <= 0) return `${formatNumber(units)} adet`
  const cases = Math.floor(units / caseSize)
  const loose = units - cases * caseSize
  if (cases === 0) return `${formatNumber(units)} adet`
  return loose === 0
    ? `${cases} koli (${formatNumber(units)} adet)`
    : `${cases} koli + ${formatNumber(loose)} adet (${formatNumber(units)} adet)`
}

export function initials(name: string): string {
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toLocaleUpperCase('tr-TR'))
    .join('')
}
