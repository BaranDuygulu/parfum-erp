import { addDays, endOfMonth, endOfWeek, startOfMonth, startOfWeek, startOfYear, subDays, subMonths, subWeeks } from 'date-fns'
import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { formatDate, toIsoDate } from '@/lib/format'

/**
 * Liste sayfalarındaki dönem filtresi. Tahsilat/ödeme/kasa/cari hareket uç noktaları yalnızca from/to (yyyy-MM-dd) alır;
 * hazır dönemler burada tarih aralığına çevrilir. "all" = tarih filtresi yok.
 */
export type PeriodKey =
  | 'all' | 'Today' | 'Yesterday' | 'ThisWeek' | 'LastWeek' | 'ThisMonth' | 'LastMonth' | 'Last30Days' | 'Last3Months' | 'Last12Months' | 'ThisYear'
  | 'Custom'

export const periodLabels: Record<PeriodKey, string> = {
  all: 'Tüm zamanlar',
  Today: 'Bugün',
  Yesterday: 'Dün',
  ThisWeek: 'Bu hafta',
  LastWeek: 'Geçen hafta',
  ThisMonth: 'Bu ay',
  LastMonth: 'Geçen ay',
  Last30Days: 'Son 30 gün',
  Last3Months: 'Son 3 ay',
  Last12Months: 'Son 12 ay',
  ThisYear: 'Bu yıl',
  Custom: 'Özel aralık',
}

export const periodOrder: PeriodKey[] = [
  'all', 'Today', 'Yesterday', 'ThisWeek', 'LastWeek', 'ThisMonth', 'LastMonth', 'Last30Days', 'Last3Months', 'Last12Months', 'ThisYear', 'Custom',
]

export function periodRange(key: PeriodKey, customFrom?: string, customTo?: string, now = new Date()): { from?: string; to?: string } {
  const week = { weekStartsOn: 1 as const }
  switch (key) {
    case 'Today':
      return { from: toIsoDate(now), to: toIsoDate(now) }
    case 'Yesterday': {
      const d = subDays(now, 1)
      return { from: toIsoDate(d), to: toIsoDate(d) }
    }
    case 'ThisWeek':
      return { from: toIsoDate(startOfWeek(now, week)), to: toIsoDate(now) }
    case 'LastWeek': {
      const d = subWeeks(now, 1)
      return { from: toIsoDate(startOfWeek(d, week)), to: toIsoDate(endOfWeek(d, week)) }
    }
    case 'ThisMonth':
      return { from: toIsoDate(startOfMonth(now)), to: toIsoDate(now) }
    case 'LastMonth': {
      const d = subMonths(now, 1)
      return { from: toIsoDate(startOfMonth(d)), to: toIsoDate(endOfMonth(d)) }
    }
    case 'Last30Days':
      return { from: toIsoDate(subDays(now, 29)), to: toIsoDate(now) }
    case 'Last3Months':
      return { from: toIsoDate(addDays(subMonths(now, 3), 1)), to: toIsoDate(now) }
    case 'Last12Months':
      return { from: toIsoDate(addDays(subMonths(now, 12), 1)), to: toIsoDate(now) }
    case 'ThisYear':
      return { from: toIsoDate(startOfYear(now)), to: toIsoDate(now) }
    case 'Custom':
      return { from: customFrom, to: customTo }
    default:
      return {}
  }
}

/** "01.09.2026 – 28.09.2026" / "Tüm zamanlar" */
export function describePeriod(key: PeriodKey, from?: string, to?: string) {
  if (key === 'all' || (!from && !to)) return periodLabels.all
  if (key !== 'Custom') return periodLabels[key]
  if (from && to) return from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`
  return from ? `${formatDate(from)} sonrası` : `${formatDate(to)} öncesi`
}

const isPeriodKey = (value: string | null): value is PeriodKey => !!value && value in periodLabels

/**
 * Dönem filtresini URL'de tutar (period, from, to). Birden çok parametre tek seferde güncellenir; sayfa 1'e döner.
 * defaultPeriod: URL'de dönem yokken kullanılacak değer.
 */
export function usePeriodParams(defaultPeriod: PeriodKey = 'ThisMonth') {
  const [params, setParams] = useSearchParams()
  const raw = params.get('period')
  const period: PeriodKey = isPeriodKey(raw) ? raw : defaultPeriod
  const customFrom = params.get('from') ?? undefined
  const customTo = params.get('to') ?? undefined

  const range = useMemo(() => periodRange(period, customFrom, customTo), [period, customFrom, customTo])

  const setPeriod = useCallback(
    (next: PeriodKey, from?: string, to?: string) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev)
          p.set('period', next)
          if (next === 'Custom' && from) p.set('from', from)
          else p.delete('from')
          if (next === 'Custom' && to) p.set('to', to)
          else p.delete('to')
          p.delete('page')
          return p
        },
        { replace: true },
      )
    },
    [setParams],
  )

  return { period, from: range.from, to: range.to, customFrom, customTo, setPeriod, label: describePeriod(period, range.from, range.to) }
}
