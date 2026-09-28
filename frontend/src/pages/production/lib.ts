import { useQuery } from '@tanstack/react-query'
import {
  differenceInCalendarDays, endOfMonth, endOfWeek, endOfYear, isValid, parseISO, startOfMonth, startOfWeek, startOfYear, subDays, subMonths,
} from 'date-fns'
import type { DateFilterValue } from '@/components/data/DateRangeFilter'
import { useAuth } from '@/lib/auth'
import { toIsoDate } from '@/lib/format'
import { packagingMaterialTypes, rawMaterialTypes } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { keys, materialsApi, settingsApi, variantsApi } from '@/services'
import type {
  DatePreset, IsoDate, MaterialKind, MaterialType, ProductionOrderStatus, RecipeCostLine, RecipeItemInput, UnitOfMeasure,
} from '@/types'

// ---------------- Üretim emri durumları ----------------

/** Açık emirler ekranı (planlandı/üretimde) ve geçmiş ekranı (tamamlandı/iptal) hangi durumları kapsar. */
export const MODE_STATUSES: Record<'orders' | 'history', ProductionOrderStatus[]> = {
  orders: ['Planned', 'InProgress'],
  history: ['Completed', 'Cancelled'],
}

export const isOpenStatus = (status: ProductionOrderStatus) => status === 'Planned' || status === 'InProgress'

// ---------------- Tarih filtresi (URL'de tek parametre) ----------------

const PRESETS: DatePreset[] = ['Today', 'Yesterday', 'ThisWeek', 'LastWeek', 'ThisMonth', 'LastMonth', 'Last30Days', 'ThisYear']

/** URL "date" parametresi: hazır dönem adı ("ThisMonth") ya da "Custom:2026-09-01:2026-09-30". */
export function parseDateParam(raw: string | undefined): DateFilterValue | null {
  if (!raw) return null
  if (raw.startsWith('Custom:')) {
    const [, from, to] = raw.split(':')
    if (from && to && isValid(parseISO(from)) && isValid(parseISO(to))) return { preset: 'Custom', from, to }
    return null
  }
  return PRESETS.includes(raw as DatePreset) ? { preset: raw as DatePreset } : null
}

export function serializeDateFilter(value: DateFilterValue | null): string | null {
  if (!value) return null
  if (value.preset === 'Custom') return value.from && value.to ? `Custom:${value.from}:${value.to}` : null
  return value.preset
}

/**
 * Hazır dönemi tarih aralığına çevirir. Üretim planı ileri tarihli olabildiği için "bu hafta / bu ay / bu yıl"
 * dönemin tamamını kapsar (bugünle sınırlı değildir). Hafta pazartesi başlar (backend ile aynı).
 */
export function resolveDateRange(value: DateFilterValue | null): { from?: IsoDate; to?: IsoDate } {
  if (!value) return {}
  const today = new Date()
  const range = (from: Date, to: Date) => ({ from: toIsoDate(from), to: toIsoDate(to) })
  switch (value.preset) {
    case 'Today':
      return range(today, today)
    case 'Yesterday':
      return range(subDays(today, 1), subDays(today, 1))
    case 'ThisWeek':
      return range(startOfWeek(today, { weekStartsOn: 1 }), endOfWeek(today, { weekStartsOn: 1 }))
    case 'LastWeek': {
      const lastWeek = subDays(startOfWeek(today, { weekStartsOn: 1 }), 7)
      return range(lastWeek, endOfWeek(lastWeek, { weekStartsOn: 1 }))
    }
    case 'ThisMonth':
      return range(startOfMonth(today), endOfMonth(today))
    case 'LastMonth': {
      const last = subMonths(today, 1)
      return range(startOfMonth(last), endOfMonth(last))
    }
    case 'Last30Days':
      return range(subDays(today, 29), today)
    case 'ThisYear':
      return range(startOfYear(today), endOfYear(today))
    case 'Custom':
      return { from: value.from, to: value.to }
    default:
      return {}
  }
}

// ---------------- Son kullanma tarihi ----------------

export interface ExpiryInfo { days: number; tone: 'danger' | 'warning' | 'muted'; label: string }

/** SKT'ye kalan gün ve ton: geçmiş → kırmızı, uyarı süresi içinde → sarı. */
export function expiryInfo(expiry: IsoDate | null | undefined, warningDays: number): ExpiryInfo | null {
  if (!expiry) return null
  const date = parseISO(expiry)
  if (!isValid(date)) return null
  const days = differenceInCalendarDays(date, new Date())
  if (days < 0) return { days, tone: 'danger', label: `${-days} gün geçti` }
  if (days === 0) return { days, tone: 'danger', label: 'bugün doluyor' }
  if (days <= warningDays) return { days, tone: 'warning', label: `${days} gün kaldı` }
  return { days, tone: 'muted', label: days > 365 ? `${Math.floor(days / 30)} ay kaldı` : `${days} gün kaldı` }
}

// ---------------- Sistem ayarları (yalnız okunabiliyorsa) ----------------

/**
 * Üretimle ilgili sistem ayarları. /settings yalnız ayar yetkisi olanlara açıktır; diğer kullanıcılar için backend'in
 * varsayılanları kullanılır (SKT uyarısı 60 gün, ürün raf ömrü 36 ay).
 */
export function useProductionSettings() {
  const { can } = useAuth()
  const enabled = can(P.SettingsManage)
  const { data } = useQuery({ queryKey: [keys.settings], queryFn: settingsApi.get, enabled, staleTime: 5 * 60_000 })
  return {
    expiryWarningDays: data?.expiryWarningDays ?? 60,
    shelfLifeMonths: data?.productShelfLifeMonths ?? 36,
    known: !!data,
  }
}

// ---------------- Varyant / malzeme yardımcıları ----------------

/** Varyant özeti (ad, ürün id'si). Ürün sayfasına bağlantı ve seçici etiketi için. */
export function useVariant(variantId: number | null | undefined) {
  return useQuery({
    queryKey: [keys.variants, 'one', variantId],
    queryFn: () => variantsApi.get(variantId!),
    enabled: !!variantId,
    staleTime: 5 * 60_000,
  })
}

/** Malzeme id → tür (hammadde/ambalaj). "Diğer" tipli malzemelerin türü yalnız malzeme kartında yazar. */
export function useMaterialKinds() {
  const { data } = useQuery({
    queryKey: [keys.materials, 'kinds'],
    queryFn: () => materialsApi.list({ pageSize: 200 }),
    staleTime: 5 * 60_000,
  })
  const map = new Map<number, MaterialKind>()
  data?.items.forEach((m) => map.set(m.id, m.kind))
  return (materialId: number, type: MaterialType): MaterialKind | null => map.get(materialId) ?? kindOfType(type)
}

export function kindOfType(type: MaterialType): MaterialKind | null {
  if (type === 'Other') return null
  if (rawMaterialTypes.includes(type)) return 'Raw'
  if (packagingMaterialTypes.includes(type)) return 'Packaging'
  return null
}

// ---------------- Birimler ----------------

type Dimension = 'count' | 'volume' | 'mass'

export function dimensionOf(unit: UnitOfMeasure): Dimension {
  if (unit === 'Milliliter' || unit === 'Liter') return 'volume'
  if (unit === 'Gram' || unit === 'Kilogram') return 'mass'
  return 'count'
}

/** Reçetede malzeme için seçilebilecek birimler. Hacim ↔ kütle çevrimi malzemenin yoğunluğuyla yapılır. */
export function recipeUnitOptions(materialUnit: UnitOfMeasure | null | undefined): UnitOfMeasure[] {
  if (!materialUnit) return ['Milliliter', 'Gram', 'Piece']
  if (dimensionOf(materialUnit) === 'count') return ['Piece']
  return ['Milliliter', 'Liter', 'Gram', 'Kilogram']
}

/** Yeni satırda varsayılan birim: adet → adet; hacim/kütle → küçük birim (ml / g). */
export function defaultRecipeUnit(materialUnit: UnitOfMeasure): UnitOfMeasure {
  const dim = dimensionOf(materialUnit)
  return dim === 'count' ? 'Piece' : dim === 'volume' ? 'Milliliter' : 'Gram'
}

// ---------------- Reçete editörü modeli ----------------

export interface EditorLine {
  key: string
  materialId: number | null
  materialName: string | null
  materialCode: string | null
  materialType: MaterialType | null
  materialKind: MaterialKind | null
  materialUnit: UnitOfMeasure | null
  quantity: number | null
  unit: UnitOfMeasure
  note: string | null
}

let lineSeq = 0
const nextKey = () => `line-${++lineSeq}`

export function emptyLine(): EditorLine {
  return {
    key: nextKey(), materialId: null, materialName: null, materialCode: null, materialType: null, materialKind: null, materialUnit: null,
    quantity: null, unit: 'Milliliter', note: null,
  }
}

/** Mevcut bir versiyonun kalemlerinden düzenlenebilir satırlar (yeni versiyon = kopya + değişiklik). */
export function linesFromCost(lines: RecipeCostLine[]): EditorLine[] {
  return lines.map((l) => ({
    key: nextKey(), materialId: l.materialId, materialName: l.materialName, materialCode: l.materialCode, materialType: l.materialType,
    materialKind: kindOfType(l.materialType), materialUnit: l.materialUnit, quantity: l.quantity, unit: l.unit, note: l.note,
  }))
}

export function toItemInputs(lines: EditorLine[]): RecipeItemInput[] {
  return lines
    .filter((l) => l.materialId && l.quantity && l.quantity > 0)
    .map((l) => ({ materialId: l.materialId!, quantity: l.quantity!, unit: l.unit, note: l.note }))
}

/** Satır doğrulaması (kaydetmeden önce). Anahtar: satır key'i. */
export function validateLines(lines: EditorLine[]): Record<string, string> {
  const errors: Record<string, string> = {}
  const seen = new Set<number>()
  for (const line of lines) {
    if (!line.materialId) errors[line.key] = 'Malzeme seçin.'
    else if (seen.has(line.materialId)) errors[line.key] = 'Bu malzeme reçetede zaten var.'
    else if (!line.quantity || line.quantity <= 0) errors[line.key] = 'Miktar sıfırdan büyük olmalı.'
    if (line.materialId) seen.add(line.materialId)
  }
  return errors
}

/** Backend doğrulama hatalarını ("items[2].quantity") satır key'ine eşler. */
export function mapItemErrors(errors: Record<string, string[]> | undefined, lines: EditorLine[]): Record<string, string> {
  const result: Record<string, string> = {}
  if (!errors) return result
  const sent = lines.filter((l) => l.materialId && l.quantity && l.quantity > 0)
  for (const [key, messages] of Object.entries(errors)) {
    const match = /^items\[(\d+)\]/i.exec(key)
    if (match && sent[Number(match[1])] && messages[0]) result[sent[Number(match[1])].key] = messages[0]
  }
  return result
}

// ---------------- Yazdırma ----------------

/** PrintArea bileşeni ekrandayken çağrılır: sayfa yerine yalnız yazdırma alanı basılır. */
export function printArea() {
  document.body.classList.add('perp-printing')
  const cleanup = () => {
    document.body.classList.remove('perp-printing')
    window.removeEventListener('afterprint', cleanup)
  }
  window.addEventListener('afterprint', cleanup)
  requestAnimationFrame(() => {
    window.print()
    // Bazı tarayıcılar afterprint göndermez.
    setTimeout(cleanup, 1000)
  })
}
