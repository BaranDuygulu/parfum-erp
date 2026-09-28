import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import type { ReactNode } from 'react'
import { formatSignedPercent } from '@/lib/format'
import type { Tone } from '@/lib/labels'
import { cn } from '@/lib/utils'

const toneClasses: Record<Tone, string> = {
  neutral: 'bg-secondary text-secondary-foreground ring-border',
  gold: 'bg-gold-soft text-gold ring-gold/25',
  success: 'bg-success-soft text-success ring-success/20',
  warning: 'bg-warning-soft text-warning ring-warning/25',
  danger: 'bg-danger-soft text-danger ring-danger/20',
  info: 'bg-info-soft text-info ring-info/20',
  muted: 'bg-muted text-muted-foreground ring-border',
}

const dotClasses: Record<Tone, string> = {
  neutral: 'bg-foreground/50',
  gold: 'bg-gold',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  muted: 'bg-muted-foreground/60',
}

/** Durum rozeti: <StatusBadge tone="success">Tamamlandı</StatusBadge> */
export function StatusBadge({ tone = 'neutral', children, dot = true, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        toneClasses[tone],
        className,
      )}
    >
      {dot && <span className={cn('size-1.5 rounded-full', dotClasses[tone])} />}
      {children}
    </span>
  )
}

/** Etiket sözlüğünden ([metin, ton]) rozet üretir. */
export function LabelBadge<K extends string>({ value, map }: { value: K; map: Record<K, [string, Tone]> }) {
  const [label, tone] = map[value] ?? [value, 'neutral']
  return <StatusBadge tone={tone}>{label}</StatusBadge>
}

/**
 * Önceki döneme göre değişim göstergesi. inverse=true ise artış kötüdür (örn. gider).
 */
export function TrendIndicator({ value, inverse = false, className }: { value: number | null | undefined; inverse?: boolean; className?: string }) {
  if (value === null || value === undefined) return null
  const up = value > 0
  const flat = Math.abs(value) < 0.05
  const good = flat ? null : up !== inverse
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium tabular',
        good === null ? 'bg-muted text-muted-foreground' : good ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger',
        className,
      )}
      title="Önceki eşit döneme göre"
    >
      <Icon className="size-3.5" />
      {formatSignedPercent(value)}
    </span>
  )
}
