import { useQuery } from '@tanstack/react-query'
import {
  addDays, endOfMonth, endOfWeek, endOfYear, startOfMonth, startOfWeek, startOfYear, subDays, subMonths, subWeeks,
} from 'date-fns'
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form'
import type { DateFilterValue } from '@/components/data/DateRangeFilter'
import { ApiError } from '@/lib/api'
import { toIsoDate } from '@/lib/format'
import { keys, settingsApi } from '@/services'

/** Hazır dönemi (Bu ay, Geçen ay…) API'nin beklediği yyyy-MM-dd aralığına çevirir. Pazartesi hafta başıdır. */
export function presetToRange(value: DateFilterValue): { from?: string; to?: string } {
  const today = new Date()
  const week = { weekStartsOn: 1 as const }
  switch (value.preset) {
    case 'Today':
      return { from: toIsoDate(today), to: toIsoDate(today) }
    case 'Yesterday': {
      const d = subDays(today, 1)
      return { from: toIsoDate(d), to: toIsoDate(d) }
    }
    case 'ThisWeek':
      return { from: toIsoDate(startOfWeek(today, week)), to: toIsoDate(endOfWeek(today, week)) }
    case 'LastWeek': {
      const d = subWeeks(today, 1)
      return { from: toIsoDate(startOfWeek(d, week)), to: toIsoDate(endOfWeek(d, week)) }
    }
    case 'ThisMonth':
      return { from: toIsoDate(startOfMonth(today)), to: toIsoDate(endOfMonth(today)) }
    case 'LastMonth': {
      const d = subMonths(today, 1)
      return { from: toIsoDate(startOfMonth(d)), to: toIsoDate(endOfMonth(d)) }
    }
    case 'Last30Days':
      return { from: toIsoDate(subDays(today, 29)), to: toIsoDate(today) }
    case 'ThisYear':
      return { from: toIsoDate(startOfYear(today)), to: toIsoDate(endOfYear(today)) }
    case 'Custom':
      return { from: value.from, to: value.to }
  }
}

/** Bugünden itibaren gün ekleyerek yyyy-MM-dd üretir (raf ömrü → SKT önerisi). */
export function isoDaysFromToday(days: number): string {
  return toIsoDate(addDays(new Date(), days))
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** Satır tutarı önizlemesi (iskontosuz): net, KDV, toplam. Nihai tutarı sunucu hesaplar. */
export function lineAmounts(quantity: number | null | undefined, unitPrice: number | null | undefined, vatRate: number | null | undefined) {
  const net = round2((quantity ?? 0) * (unitPrice ?? 0))
  const vat = round2((net * (vatRate ?? 0)) / 100)
  return { net, vat, total: round2(net + vat) }
}

export function sumAmounts(lines: { net: number; vat: number; total: number }[]) {
  return lines.reduce((s, l) => ({ net: round2(s.net + l.net), vat: round2(s.vat + l.vat), total: round2(s.total + l.total) }), { net: 0, vat: 0, total: 0 })
}

/** Fiyat farkı yüzdesi (yeni / eski − 1). Eski fiyat yoksa null. */
export function priceChangePercent(previous: number | null | undefined, current: number | null | undefined): number | null {
  if (!previous || current === null || current === undefined) return null
  return ((current - previous) / previous) * 100
}

/**
 * Sunucunun alan bazlı doğrulama hatalarını (`lines[0].quantity`) forma yazar.
 * En az bir alan hatası yazıldıysa true döner.
 */
export function applyServerErrors<T extends FieldValues>(form: UseFormReturn<T>, error: unknown): boolean {
  if (!(error instanceof ApiError) || !error.errors) return false
  let applied = false
  for (const [key, messages] of Object.entries(error.errors)) {
    if (!key || !messages?.length) continue
    const path = key
      .replace(/\[(\d+)\]/g, '.$1')
      .split('.')
      .map((segment) => (segment ? segment.charAt(0).toLowerCase() + segment.slice(1) : segment))
      .join('.')
    form.setError(path as Path<T>, { type: 'server', message: messages[0] })
    applied = true
  }
  return applied
}

/** KDV oranları ve varsayılan oran (sistem ayarlarından). */
export function useVatSettings() {
  const { data } = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  const rates = data?.vatRates?.length ? data.vatRates : [0, 1, 10, 20]
  const defaultRate = data?.defaultVatRate ?? 20
  return { rates: rates.includes(defaultRate) ? rates : [...rates, defaultRate].sort((a, b) => a - b), defaultRate }
}
