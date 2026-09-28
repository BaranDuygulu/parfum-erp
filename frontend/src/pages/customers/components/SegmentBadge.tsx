import { StatusBadge } from '@/components/data/badges'
import type { Tone } from '@/lib/labels'

// Backend CustomerSegments (RFM) değerleri Türkçe metin olarak gelir.
const segmentTone: Record<string, Tone> = {
  VIP: 'gold',
  Sadık: 'success',
  Aktif: 'info',
  Yeni: 'neutral',
  Riskli: 'warning',
  Kayıp: 'danger',
  'Alışveriş yok': 'muted',
}

const segmentHint: Record<string, string> = {
  VIP: 'Yüksek ciro, son 60 günde alışveriş',
  Sadık: 'En az 5 alışveriş, son 60 günde aktif',
  Aktif: 'Son 60 günde alışveriş',
  Yeni: 'Tek alışveriş',
  Riskli: '60–120 gündür alışveriş yok',
  Kayıp: '120 günden uzun süredir alışveriş yok',
  'Alışveriş yok': 'Henüz alışveriş yapmadı',
}

/** Müşteri segmenti (son alışveriş, sıklık ve tutara göre sunucuda hesaplanır). */
export function SegmentBadge({ segment, className }: { segment: string; className?: string }) {
  return (
    <span title={segmentHint[segment]}>
      <StatusBadge tone={segmentTone[segment] ?? 'neutral'} dot={false} className={className ?? 'h-5 px-2 text-[11px]'}>
        {segment}
      </StatusBadge>
    </span>
  )
}
