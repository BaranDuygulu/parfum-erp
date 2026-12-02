import { useQuery } from '@tanstack/react-query'
import { differenceInCalendarDays, parseISO, startOfMonth, subDays, subMonths } from 'date-fns'
import { useCallback } from 'react'
import { useSearchParams } from 'react-router'
import type { DateFilterValue } from '@/components/data/DateRangeFilter'
import { formatQuantity, toIsoDate } from '@/lib/format'
import { unitLabels, type Tone } from '@/lib/labels'
import { keys, stockApi } from '@/services'
import type { DatePreset, IsoDate, StockDocumentType, StockItem, StockKind, StockMovement, StockMovementType, UnitOfMeasure } from '@/types'

/** "12,5 kg" — birimli miktar. */
export const qty = (value: number | null | undefined, unit: UnitOfMeasure) => formatQuantity(value, unitLabels[unit])

/** Miktarları 3 ondalığa yuvarlar (backend miktar hassasiyeti). */
export const roundQty = (value: number) => Math.round(value * 1000) / 1000

export const kindLabels: Record<StockKind, string> = { product: 'Mamul', material: 'Malzeme' }

export const movementTypeTones: Record<StockMovementType, Tone> = {
  Opening: 'neutral', Purchase: 'info', ProductionOutput: 'success', ProductionConsumption: 'neutral', RetailSale: 'neutral',
  WholesaleSale: 'neutral', SaleReturn: 'info', Waste: 'danger', Sample: 'muted', Gift: 'muted', AdjustmentIn: 'success',
  AdjustmentOut: 'warning', TransferIn: 'info', TransferOut: 'info',
}

export const documentTypeTones: Record<StockDocumentType, Tone> = {
  Opening: 'success', Transfer: 'info', Adjustment: 'warning', Waste: 'danger', Sample: 'muted', Gift: 'gold',
}

/** Tek merkez depo: oluşturulabilen belge türleri (depolar arası transfer yok). */
export type CreatableDocumentType = Exclude<StockDocumentType, 'Transfer'>
/** Belge türlerinin ekranda (ve filtrede) gösterilme sırası. 2.0 öncesi eski transfer belgeleri listede salt okunur görünür, filtrede yer almaz. */
export const documentTypeOrder: CreatableDocumentType[] = ['Opening', 'Adjustment', 'Waste', 'Sample', 'Gift']
export const creatableDocumentTypes: CreatableDocumentType[] = documentTypeOrder

export const isDocumentType = (value: string | undefined): value is CreatableDocumentType =>
  !!value && (documentTypeOrder as string[]).includes(value)

/** Hareketin kaynağı (backend SourceType değerleri: Sale, ProductionOrder, PurchaseReceipt, Return, StockDocument). */
export const sourceTypeLabels: Record<string, string> = {
  Sale: 'Satış',
  ProductionOrder: 'Üretim emri',
  PurchaseReceipt: 'Mal kabul',
  Return: 'İade',
  StockDocument: 'Stok belgesi',
}

/** Hareketin kaynak belgesine bağlantı; bilinmeyen kaynakta null (düz metin gösterilir). */
export function movementSourceLink(m: Pick<StockMovement, 'sourceType' | 'sourceId' | 'documentNo'>): string | null {
  const search = m.documentNo ? `?search=${encodeURIComponent(m.documentNo)}` : ''
  switch (m.sourceType) {
    case 'Sale':
      return m.sourceId ? `/sales/${m.sourceId}` : null
    case 'ProductionOrder':
      return m.sourceId ? `/production/orders/${m.sourceId}` : null
    case 'PurchaseReceipt':
      return `/purchasing/receipts${search}`
    case 'Return':
      return `/returns${search}`
    case 'StockDocument':
      return m.sourceId ? `/stock/documents?doc=${m.sourceId}` : null
    default:
      return null
  }
}

/** SKT'ye kalan gün (bugüne göre). Geçmişse negatif. */
export function daysUntil(date: IsoDate | null | undefined): number | null {
  if (!date) return null
  return differenceInCalendarDays(parseISO(date), new Date())
}

// ---------------- Tarih filtresi (URL: period / from / to) ----------------

/**
 * Stok uç noktaları dönem adı (preset) değil yalnızca from/to kabul eder; dönem burada backend'in
 * BusinessClock.Resolve kuralıyla aynı biçimde tarihe çevrilir (hafta pazartesi başlar).
 */
export function resolvePeriod(value: DateFilterValue | null): { from?: IsoDate; to?: IsoDate } {
  if (!value) return {}
  const today = new Date()
  const iso = toIsoDate
  const monday = subDays(today, (today.getDay() + 6) % 7)
  const monthStart = startOfMonth(today)
  switch (value.preset) {
    case 'Today':
      return { from: iso(today), to: iso(today) }
    case 'Yesterday':
      return { from: iso(subDays(today, 1)), to: iso(subDays(today, 1)) }
    case 'ThisWeek':
      return { from: iso(monday), to: iso(today) }
    case 'LastWeek':
      return { from: iso(subDays(monday, 7)), to: iso(subDays(monday, 1)) }
    case 'ThisMonth':
      return { from: iso(monthStart), to: iso(today) }
    case 'LastMonth':
      return { from: iso(subMonths(monthStart, 1)), to: iso(subDays(monthStart, 1)) }
    case 'Last30Days':
      return { from: iso(subDays(today, 29)), to: iso(today) }
    case 'ThisYear':
      return { from: iso(new Date(today.getFullYear(), 0, 1)), to: iso(today) }
    case 'Custom':
      return { from: value.from, to: value.to }
    default:
      return {}
  }
}

const periodPresets: DatePreset[] = ['Today', 'Yesterday', 'ThisWeek', 'LastWeek', 'ThisMonth', 'LastMonth', 'Last30Days', 'ThisYear', 'Custom']

/** URL'deki period/from/to değerlerinden filtre değeri (yoksa null = tüm tarihler). */
export function readPeriod(get: (key: string) => string | undefined): DateFilterValue | null {
  const preset = get('period') as DatePreset | undefined
  if (!preset || !periodPresets.includes(preset)) return null
  if (preset === 'Custom') {
    const from = get('from')
    const to = get('to')
    return from && to ? { preset, from, to } : null
  }
  return { preset }
}

export function periodParams(value: DateFilterValue | null) {
  return {
    period: value?.preset ?? null,
    from: value?.preset === 'Custom' ? value.from ?? null : null,
    to: value?.preset === 'Custom' ? value.to ?? null : null,
  }
}

// ---------------- URL yardımcıları ----------------

type ParamValue = string | number | boolean | null | undefined

/**
 * Birden çok URL parametresini TEK güncellemede değiştirir (useListParams.setFilter art arda çağrılınca
 * birbirinin üzerine yazabilir). resetPage=false: sayfa numarası korunur (örn. detay paneli açarken).
 */
export function useParamUpdater() {
  const [, setParams] = useSearchParams()
  return useCallback(
    (changes: Record<string, ParamValue>, options: { resetPage?: boolean } = {}) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === undefined || value === '' || value === false) next.delete(key)
            else next.set(key, String(value))
          }
          if (options.resetPage !== false) next.delete('page')
          return next
        },
        { replace: true },
      )
    },
    [setParams],
  )
}

// ---------------- Sorgular ----------------

export const stockItemKey = (kind: StockKind, itemId: number) => `${kind}:${itemId}`

/** Tüm kalemlerin güncel miktarı (tek merkez depo; sayım ve çıkış kontrolü için). Liste 200'lük sayfalarla okunur. */
export function useStockMap() {
  return useQuery({
    queryKey: [keys.stock, 'stock-map'],
    staleTime: 15_000,
    queryFn: async () => {
      const map = new Map<string, StockItem>()
      const pageSize = 200
      for (let page = 1; page <= 25; page++) {
        const result = await stockApi.list({ page, pageSize })
        for (const item of result.items) map.set(stockItemKey(item.kind, item.itemId), item)
        if (page >= result.totalPages) break
      }
      return map
    },
  })
}
