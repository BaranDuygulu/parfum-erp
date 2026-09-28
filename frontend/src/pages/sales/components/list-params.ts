import { endOfMonth, startOfMonth, startOfWeek, startOfYear, subDays, subMonths } from 'date-fns'
import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { formatDate, toIsoDate } from '@/lib/format'
import { paymentMethodLabels } from '@/lib/labels'
import type { DatePreset, IsoDate, PaymentMethod } from '@/types'

/**
 * Satış / iade / sipariş listelerinin ortak filtre yardımcıları.
 * Bu uç noktalar hazır dönem (preset) değil yalnızca from/to aldığından dönem burada iş takvimine göre çözülür
 * (backend BusinessClock.Resolve ile aynı kural: hafta pazartesi başlar).
 */

export type PeriodPreset = DatePreset | 'All'

export interface PeriodValue {
  preset: PeriodPreset
  from?: IsoDate
  to?: IsoDate
}

const knownPresets: PeriodPreset[] = ['All', 'Today', 'Yesterday', 'ThisWeek', 'LastWeek', 'ThisMonth', 'LastMonth', 'Last30Days', 'ThisYear', 'Custom']

export function resolvePeriod(value: PeriodValue, now = new Date()): { from?: IsoDate; to?: IsoDate } {
  const today = toIsoDate(now)
  const monday = startOfWeek(now, { weekStartsOn: 1 })
  switch (value.preset) {
    case 'All':
      return {}
    case 'Today':
      return { from: today, to: today }
    case 'Yesterday': {
      const y = toIsoDate(subDays(now, 1))
      return { from: y, to: y }
    }
    case 'ThisWeek':
      return { from: toIsoDate(monday), to: today }
    case 'LastWeek':
      return { from: toIsoDate(subDays(monday, 7)), to: toIsoDate(subDays(monday, 1)) }
    case 'ThisMonth':
      return { from: toIsoDate(startOfMonth(now)), to: today }
    case 'LastMonth': {
      const prev = subMonths(now, 1)
      return { from: toIsoDate(startOfMonth(prev)), to: toIsoDate(endOfMonth(prev)) }
    }
    case 'Last30Days':
      return { from: toIsoDate(subDays(now, 29)), to: today }
    case 'ThisYear':
      return { from: toIsoDate(startOfYear(now)), to: today }
    case 'Custom':
      return value.from ? { from: value.from, to: value.to ?? value.from } : {}
  }
}

/** Dönem filtresini URL'de (period, from, to) tutar. */
export function usePeriodParam(defaultPreset: PeriodPreset) {
  const [params, setParams] = useSearchParams()
  const raw = params.get('period') as PeriodPreset | null
  const preset: PeriodPreset = raw && knownPresets.includes(raw) ? raw : defaultPreset
  const from = params.get('from') ?? undefined
  const to = params.get('to') ?? undefined

  const value = useMemo<PeriodValue>(() => ({ preset, from, to }), [preset, from, to])
  const range = useMemo(() => resolvePeriod(value), [value])

  const set = useCallback(
    (next: PeriodValue) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev)
          p.set('period', next.preset)
          if (next.preset === 'Custom' && next.from) {
            p.set('from', next.from)
            p.set('to', next.to ?? next.from)
          } else {
            p.delete('from')
            p.delete('to')
          }
          p.delete('page')
          return p
        },
        { replace: true },
      )
    },
    [setParams],
  )

  return { value, range, set }
}

/** Birden çok URL filtresini tek seferde değiştirir (ör. müşteri kimliği + adı). Sayfa 1'e döner. */
export function useSetFilters() {
  const [, setParams] = useSearchParams()
  return useCallback(
    (changes: Record<string, string | number | boolean | null | undefined>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === undefined || value === '' || value === false) next.delete(key)
            else next.set(key, String(value))
          }
          next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )
}

/** "01.09.2026 – 28.09.2026" / "Tüm zamanlar" */
export function periodLabel(range: { from?: string; to?: string }): string {
  if (!range.from) return 'Tüm zamanlar'
  if (range.from === range.to) return formatDate(range.from)
  return `${formatDate(range.from)} – ${formatDate(range.to)}`
}

/** İade ödeme şekli: açık hesap iadede "cari alacak" anlamına gelir. */
export function refundMethodLabel(method: PaymentMethod): string {
  return method === 'OnAccount' ? 'Cari alacak' : paymentMethodLabels[method]
}

/** Kuruş yuvarlaması (backend Money.Round ile aynı: 2 hane, sıfırdan uzağa). */
export function round2(value: number): number {
  const sign = value < 0 ? -1 : 1
  return (sign * Math.round(Math.abs(value) * 100 + Number.EPSILON)) / 100
}

/** Bugünün yerel tarihi (yyyy-MM-dd). */
export function todayIso(): IsoDate {
  return toIsoDate(new Date())
}

/** Nesneden anahtarları çıkarır (hata sözlüğü temizliği için). */
export function omitKeys<T extends Record<string, unknown>>(obj: T, ...keysToOmit: string[]): T {
  const next = { ...obj }
  for (const k of keysToOmit) delete next[k]
  return next
}
