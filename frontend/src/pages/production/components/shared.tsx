import { AlertTriangle, ArrowRight, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DateRangeFilter, type DateFilterValue } from '@/components/data/DateRangeFilter'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { formatDate, formatQuantity } from '@/lib/format'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import type { DatePreset, IsoDate } from '@/types'
import { expiryInfo } from '../lib'

// ---------------- Eksik malzeme uyarısı ----------------

export interface ShortageItem {
  key: string | number
  name: string
  missing: number
  unitLabel: string
  required?: number
  available?: number
  materialId?: number
}

/**
 * "Üretim için yeterli hammadde bulunmuyor." uyarısı: eksik kalemler + satın alma önerilerine bağlantı.
 * Önizleme, emir detayı ve sunucudan dönen yetersiz stok hatası (ApiError.shortages) için ortak.
 */
export function ShortageAlert({ items, hint, className }: { items: ShortageItem[]; hint?: ReactNode; className?: string }) {
  const { can } = useAuth()
  return (
    <Alert variant="destructive" className={cn('border-danger/30 bg-danger-soft/60 px-3.5 py-3', className)}>
      <AlertTriangle />
      <AlertTitle className="text-danger">Üretim için yeterli hammadde bulunmuyor.</AlertTitle>
      <AlertDescription className="text-danger/90">
        {items.length > 0 && (
          <ul className="mt-1.5 space-y-0.5">
            {items.map((s) => (
              <li key={s.key} className="flex flex-wrap items-baseline gap-x-1.5">
                {s.materialId ? (
                  <Link to={`/materials/${s.materialId}`} className="font-medium text-danger">{s.name}</Link>
                ) : (
                  <span className="font-medium">{s.name}</span>
                )}
                <span className="tabular">eksik {formatQuantity(s.missing, s.unitLabel)}</span>
                {s.required !== undefined && s.available !== undefined && (
                  <span className="text-xs text-danger/75 tabular">
                    (gereken {formatQuantity(s.required, s.unitLabel)}, mevcut {formatQuantity(s.available, s.unitLabel)})
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {hint && <p className="mt-2 text-xs text-danger/80">{hint}</p>}
        {can(P.PurchasingView) && (
          <Link to="/purchasing?tab=suggestions" className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-danger">
            Satın alma önerilerine git <ArrowRight className="size-3.5" />
          </Link>
        )}
      </AlertDescription>
    </Alert>
  )
}

// ---------------- SKT rozeti ----------------

/** Son kullanma tarihi + kalan gün (geçmiş kırmızı, yaklaşan sarı). */
export function ExpiryText({ date, warningDays, compact }: { date: IsoDate | null | undefined; warningDays: number; compact?: boolean }) {
  if (!date) return <span className="text-muted-foreground">—</span>
  const info = expiryInfo(date, warningDays)
  return (
    <span className="inline-flex flex-col leading-tight">
      <span className={cn('tabular', info?.tone === 'danger' && 'font-medium text-danger', info?.tone === 'warning' && 'font-medium text-warning')}>
        {formatDate(date)}
      </span>
      {!compact && info && info.tone !== 'muted' && (
        <span className={cn('text-[11px]', info.tone === 'danger' ? 'text-danger' : 'text-warning')}>{info.label}</span>
      )}
    </span>
  )
}

export function ExpiryBadge({ date, warningDays }: { date: IsoDate | null | undefined; warningDays: number }) {
  const info = expiryInfo(date, warningDays)
  if (!info) return null
  if (info.tone === 'danger') return <StatusBadge tone="danger">{info.days < 0 ? 'SKT geçti' : 'SKT bugün'}</StatusBadge>
  if (info.tone === 'warning') return <StatusBadge tone="warning">SKT yaklaşıyor · {info.label}</StatusBadge>
  return null
}

// ---------------- Tarih filtresi (temizlenebilir) ----------------

/**
 * DateRangeFilter + "filtreyi kaldır". Filtre yokken bileşene listede olmayan bir dönem verilir;
 * böylece hiçbir düğme seçili görünmez.
 */
const NO_FILTER: DateFilterValue = { preset: 'Yesterday' }

export function ClearableDateFilter({ value, onChange, presets }: {
  value: DateFilterValue | null
  onChange: (value: DateFilterValue | null) => void
  presets: DatePreset[]
}) {
  const safePresets = presets.filter((p) => p !== NO_FILTER.preset)
  return (
    <div className="flex min-w-0 items-center gap-1">
      <DateRangeFilter value={value ?? NO_FILTER} onChange={onChange} presets={safePresets} className="min-w-0" />
      {value && (
        <Button variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label="Tarih filtresini kaldır" title="Tarih filtresini kaldır">
          <X />
        </Button>
      )}
    </div>
  )
}

// ---------------- Yazdırma alanı ----------------

const PRINT_CSS = `
.perp-print-area { display: none; }
@media print {
  body.perp-printing > *:not(.perp-print-area) { display: none !important; }
  body.perp-printing > .perp-print-area { display: block !important; }
  @page { margin: 12mm; }
}
`

/**
 * Yazdırma içeriğini body altına yerleştirir; ekranda görünmez. printArea() çağrılınca sayfa yerine yalnız bu alan basılır.
 * Kâğıt her zaman beyaz olduğu için renkler bilinçli olarak siyah/beyazdır (koyu tema ekranı etkilemez).
 */
export function PrintArea({ children }: { children: ReactNode }) {
  return createPortal(
    <div className="perp-print-area bg-white text-black">
      <style>{PRINT_CSS}</style>
      {children}
    </div>,
    document.body,
  )
}

// ---------------- Küçük düzen yardımcıları ----------------

/** Etiket–değer satırı (özet kartları). */
export function SummaryRow({ label, value, strong, className }: { label: ReactNode; value: ReactNode; strong?: boolean; className?: string }) {
  return (
    <div className={cn('flex items-baseline justify-between gap-3 text-sm', className)}>
      <span className="text-muted-foreground">{label}</span>
      <span className={cn('text-right tabular', strong && 'font-semibold')}>{value}</span>
    </div>
  )
}
