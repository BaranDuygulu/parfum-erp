import { useQuery } from '@tanstack/react-query'
import { ArrowRight, History } from 'lucide-react'
import { Link } from 'react-router'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney, formatNumber, formatQuantity } from '@/lib/format'
import { movementTypeLabels, unitLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { keys, stockApi } from '@/services'
import type { MovementQuery, StockMovement, UnitOfMeasure } from '@/types'
import { coverText, coverTone, movementSourceLink } from './stock-helpers'

/** "Tahmini" etiketi — geçmiş veriye dayalı tahminlerin yanında gösterilir. */
export function ForecastTag({ className }: { className?: string }) {
  return (
    <span
      className={cn('inline-flex h-4 items-center rounded bg-muted px-1 text-[10px] font-medium tracking-wide text-muted-foreground uppercase', className)}
      title="Geçmiş tüketim / satış hızına göre hesaplanan yaklaşık değer"
    >
      Tahmini
    </span>
  )
}

/** "≈ 14 gün" + Tahmini etiketi; kısa sürede renkli. */
export function CoverValue({ days, className, showTag = true }: { days: number | null | undefined; className?: string; showTag?: boolean }) {
  if (days === null || days === undefined) return <span className={cn('text-muted-foreground', className)}>—</span>
  const tone = coverTone(days)
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap', className)}>
      <span className={cn('tabular', tone === 'danger' && 'text-danger', tone === 'warning' && 'text-warning')}>{coverText(days)}</span>
      {showTag && <ForecastTag />}
    </span>
  )
}

interface WarehouseRow { warehouseId: number; warehouseName: string; quantity: number }

/** Depo dağılımı: her depo için miktar ve toplam içindeki payı gösteren çubuk. */
export function WarehouseDistribution({ rows, unit, className }: { rows: WarehouseRow[]; unit: string; className?: string }) {
  const visible = rows.filter((r) => r.quantity !== 0).sort((a, b) => b.quantity - a.quantity)
  const total = visible.reduce((s, r) => s + Math.max(0, r.quantity), 0)
  if (visible.length === 0) return <p className={cn('text-sm text-muted-foreground', className)}>Hiçbir depoda stok yok.</p>
  return (
    <ul className={cn('space-y-2.5', className)}>
      {visible.map((r) => {
        const share = total > 0 ? Math.max(0, r.quantity) / total : 0
        return (
          <li key={r.warehouseId}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{r.warehouseName}</span>
              <span className={cn('shrink-0 font-medium tabular', r.quantity < 0 && 'text-danger')}>{formatQuantity(r.quantity, unit)}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-foreground/70" style={{ width: `${Math.round(share * 100)}%` }} />
            </div>
          </li>
        )
      })}
    </ul>
  )
}

interface MovementsTableProps {
  query: Pick<MovementQuery, 'productVariantId' | 'materialId'>
  /** Tümünü gör bağlantısı (hareket sayfası filtreli). */
  allLink: string
  unit?: UnitOfMeasure
  showCost?: boolean
  take?: number
}

/** Son stok hareketleri (en yeni önce) + "Tümünü gör" bağlantısı. Mobilde kart. */
export function MovementsTable({ query, allLink, unit = 'Piece', showCost = false, take = 20 }: MovementsTableProps) {
  const { can } = useAuth()
  const params: MovementQuery = { ...query, page: 1, pageSize: take }
  const movements = useQuery({ queryKey: [keys.stock, 'movements', params], queryFn: () => stockApi.movements(params) })
  const unitLabel = unitLabels[unit]

  const columns: DataColumn<StockMovement>[] = [
    {
      key: 'date',
      header: 'Tarih',
      mobile: 'subtitle',
      cell: (m) => <span className="whitespace-nowrap text-muted-foreground tabular">{formatDateTime(m.createdAt)}</span>,
    },
    {
      key: 'type',
      header: 'Hareket',
      mobile: 'title',
      cell: (m) => {
        const link = movementSourceLink(m.sourceType, m.sourceId, can)
        return (
          <div className="min-w-0">
            <div className="font-medium">{movementTypeLabels[m.type] ?? m.type}</div>
            {m.documentNo && (
              <div className="text-xs text-muted-foreground">
                {link ? (
                  <Link to={link} className="underline-offset-2 hover:text-foreground hover:underline" onClick={(e) => e.stopPropagation()}>
                    {m.documentNo}
                  </Link>
                ) : (
                  m.documentNo
                )}
                {m.note && <span> · {m.note}</span>}
              </div>
            )}
          </div>
        )
      },
    },
    { key: 'warehouse', header: 'Depo', cell: (m) => m.warehouseName },
    {
      key: 'quantity',
      header: 'Miktar',
      align: 'right',
      mobile: 'value',
      cell: (m) => (
        <span className={cn('font-medium tabular', m.quantity > 0 ? 'text-success' : m.quantity < 0 ? 'text-danger' : '')}>
          {m.quantity > 0 ? '+' : m.quantity < 0 ? '−' : ''}
          {formatQuantity(Math.abs(m.quantity), unitLabel)}
        </span>
      ),
    },
    {
      key: 'after',
      header: 'Sonraki stok',
      align: 'right',
      label: 'Depodaki stok',
      hideBelow: 'lg',
      cell: (m) => <span className="text-muted-foreground tabular">{formatNumber(m.quantityAfter, 3)}</span>,
    },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Tutar',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          cell: (m: StockMovement) => (
            <span className="text-muted-foreground tabular">
              {m.totalCost === null ? '—' : formatMoney(Math.abs(m.totalCost))}
            </span>
          ),
        }]
      : []),
    { key: 'lot', header: 'Lot / parti', hideBelow: 'xl', cell: (m) => <span className="font-mono text-xs">{m.lotNo ?? '—'}</span> },
    { key: 'user', header: 'Kullanıcı', hideBelow: 'xl', mobile: 'hidden', cell: (m) => <span className="text-muted-foreground">{m.createdBy ?? '—'}</span> },
  ]

  const total = movements.data?.totalCount ?? 0
  return (
    <div className="space-y-3">
      <DataTable
        columns={columns}
        data={movements.data?.items}
        getRowId={(m) => m.id}
        loading={movements.isLoading}
        error={movements.error}
        onRetry={() => void movements.refetch()}
        empty={{ icon: History, title: 'Henüz stok hareketi yok.', description: 'Satış, üretim, satın alma ve sayım hareketleri burada listelenir.' }}
      />
      {total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <span className="tabular">
            Son {formatNumber(Math.min(take, total))} hareket gösteriliyor · toplam {formatNumber(total)}
          </span>
          <Link to={allLink} className="inline-flex items-center gap-1 font-medium text-foreground hover:underline">
            Tümünü gör <ArrowRight className="size-3.5" />
          </Link>
        </div>
      )}
    </div>
  )
}
