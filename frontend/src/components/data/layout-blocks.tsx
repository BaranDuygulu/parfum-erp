import { ArrowLeft, Search, X } from 'lucide-react'
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { Link } from 'react-router'
import { TrendIndicator } from '@/components/data/badges'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Skeleton } from '@/components/ui/skeleton'
import { useDebounce } from '@/hooks'
import { cn } from '@/lib/utils'

interface PageHeaderProps {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  back?: { to: string; label: string }
  badge?: ReactNode
}

export function PageHeader({ title, description, actions, back, badge }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        {back && (
          <Link to={back.to} className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" /> {back.label}
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
          {badge}
        </div>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

interface SectionCardProps {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  contentClassName?: string
  /** İçeriği kenar boşluksuz (tablo gibi) göster. */
  flush?: boolean
}

export function SectionCard({ title, description, actions, children, className, contentClassName, flush }: SectionCardProps) {
  return (
    <Card className={cn('gap-0 py-0', className)}>
      {(title || actions) && (
        <CardHeader className="flex flex-row items-start justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0 space-y-0.5">
            {title && <CardTitle className="text-[0.95rem] font-semibold">{title}</CardTitle>}
            {description && <CardDescription>{description}</CardDescription>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </CardHeader>
      )}
      <CardContent className={cn(flush ? 'p-0' : 'p-5', contentClassName)}>{children}</CardContent>
    </Card>
  )
}

interface KpiCardProps {
  label: string
  value: ReactNode
  change?: number | null
  hint?: ReactNode
  icon?: ComponentType<{ className?: string }>
  inverse?: boolean
  accent?: boolean
  loading?: boolean
  className?: string
  onClick?: () => void
}

/** KPI kartı: başlık, büyük değer, önceki döneme göre trend ve kısa açıklama. */
export function KpiCard({ label, value, change, hint, icon: Icon, inverse, accent, loading, className, onClick }: KpiCardProps) {
  return (
    <div
      className={cn(
        'group relative rounded-xl border bg-card p-4 shadow-soft transition-shadow',
        onClick && 'cursor-pointer hover:shadow-lift',
        accent && 'before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:rounded-full before:bg-gold',
        className,
      )}
      onClick={onClick}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.8rem] font-medium text-muted-foreground">{label}</span>
        {Icon && (
          <span className="flex size-7 items-center justify-center rounded-lg bg-surface text-muted-foreground">
            <Icon className="size-3.5" />
          </span>
        )}
      </div>
      {loading ? (
        <Skeleton className="mt-2.5 h-7 w-32" />
      ) : (
        <div className="mt-1.5 text-[1.45rem] leading-tight font-semibold tracking-tight tabular">{value}</div>
      )}
      <div className="mt-2 flex min-h-5 flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {!loading && <TrendIndicator value={change} inverse={inverse} />}
        {hint && <span className="truncate">{hint}</span>}
      </div>
    </div>
  )
}

/** Etiket–değer listesi (detay sayfaları). */
export function DetailList({ items, columns = 2, className }: { items: { label: string; value: ReactNode; hidden?: boolean }[]; columns?: 1 | 2 | 3; className?: string }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-3.5', columns === 1 ? 'grid-cols-1' : columns === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3', className)}>
      {items.filter((i) => !i.hidden).map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 text-sm font-medium break-words">{item.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Filtre çubuğu: mobilde alt alta, geniş ekranda yan yana. */
export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center', className)}>{children}</div>
}

/** Gecikmeli (debounce) arama kutusu. */
export function SearchInput({ value, onChange, placeholder = 'Ara…', className, autoFocus, id }: {
  value: string; onChange: (value: string) => void; placeholder?: string; className?: string; autoFocus?: boolean; id?: string
}) {
  const [text, setText] = useState(value)
  const debounced = useDebounce(text, 300)
  useEffect(() => setText(value), [value])
  useEffect(() => {
    if (debounced !== value) onChange(debounced)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])
  return (
    <InputGroup className={cn('sm:w-72', className)}>
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput id={id} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} aria-label={placeholder} />
      {text && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton size="icon-xs" onClick={() => setText('')} aria-label="Temizle">
            <X />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}

/** Küçük istatistik (detay başlıklarında). */
export function MiniStat({ label, value, tone, className }: { label: string; value: ReactNode; tone?: 'default' | 'gold' | 'danger' | 'success'; className?: string }) {
  return (
    <div className={cn('rounded-xl border bg-card px-4 py-3 shadow-soft', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div
        className={cn(
          'mt-1 text-lg font-semibold tabular',
          tone === 'gold' && 'text-gold',
          tone === 'danger' && 'text-danger',
          tone === 'success' && 'text-success',
        )}
      >
        {value}
      </div>
    </div>
  )
}
