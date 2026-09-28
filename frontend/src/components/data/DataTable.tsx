import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useIsMobile } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

export interface DataColumn<T> {
  key: string
  header: ReactNode
  cell: (row: T) => ReactNode
  align?: 'left' | 'right' | 'center'
  /** Sunucu tarafı sıralama anahtarı. */
  sortKey?: string
  className?: string
  /** Bu genişliğin altında sütunu gizle (tablet için). */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl'
  /** Mobil kartta nasıl gösterilir. Varsayılan: meta. */
  mobile?: 'title' | 'subtitle' | 'value' | 'meta' | 'hidden'
  /** Mobil meta etiketi (başlık metin değilse). */
  label?: string
}

export interface DataTableProps<T> {
  columns: DataColumn<T>[]
  data: T[] | undefined
  getRowId?: (row: T) => string | number
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  onRowClick?: (row: T) => void
  empty?: { title: string; description?: string; action?: ReactNode; icon?: React.ComponentType<{ className?: string }> }
  pagination?: {
    page: number
    pageSize: number
    total: number
    onPageChange: (page: number) => void
    onPageSizeChange?: (size: number) => void
  }
  sort?: { sortBy?: string; desc?: boolean; onSortChange: (sortBy: string, desc: boolean) => void }
  /** Toplam satırı gibi alt bilgi (masaüstü tabloda tfoot). */
  footer?: ReactNode
  mobileCard?: (row: T) => ReactNode
  rowClassName?: (row: T) => string | undefined
  className?: string
}

const hideClasses = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell' }
const alignClasses = { left: 'text-left', right: 'text-right', center: 'text-center' }

/**
 * Duyarlı tablo: md ve üstünde klasik tablo, mobilde kart listesi. Sayfalama ve sıralama sunucu tarafındadır.
 */
export function DataTable<T>({
  columns, data, getRowId, loading, error, onRetry, onRowClick, empty, pagination, sort, footer, mobileCard, rowClassName, className,
}: DataTableProps<T>) {
  const isMobile = useIsMobile()
  const defs = useMemo<ColumnDef<T>[]>(
    () => columns.map((c) => ({ id: c.key, header: () => c.header, cell: (info) => c.cell(info.row.original) })),
    [columns],
  )
  const table = useReactTable({
    data: data ?? [],
    columns: defs,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    getRowId: getRowId ? (row) => String(getRowId(row)) : undefined,
  })

  const byKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns])
  const rows = table.getRowModel().rows

  const body = (() => {
    if (loading && !data) return <TableSkeleton columns={Math.min(columns.length, 6)} />
    if (error) return <ErrorState message={errorMessage(error)} onRetry={onRetry} />
    if (!rows.length) {
      return <EmptyState title={empty?.title ?? 'Kayıt bulunamadı.'} description={empty?.description} action={empty?.action} icon={empty?.icon} />
    }
    return null
  })()

  return (
    <div className={cn('overflow-hidden rounded-xl border bg-card shadow-soft', className)}>
      {body ?? (isMobile ? (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li
              key={row.id}
              className={cn(onRowClick && 'cursor-pointer active:bg-muted/70', rowClassName?.(row.original))}
              onClick={onRowClick ? () => onRowClick(row.original) : undefined}
            >
              {mobileCard ? mobileCard(row.original) : <AutoMobileCard row={row.original} columns={columns} />}
            </li>
          ))}
        </ul>
      ) : (
        <div className="relative overflow-x-auto scrollbar-thin">
          {loading && data && <div className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-gold/60" />}
          <table className="w-full caption-bottom text-sm">
            <thead className="bg-surface/70">
              {table.getHeaderGroups().map((group) => (
                <tr key={group.id} className="border-b">
                  {group.headers.map((header) => {
                    const col = byKey.get(header.column.id)!
                    const active = sort?.sortBy === col.sortKey
                    return (
                      <th
                        key={header.id}
                        className={cn(
                          'h-10 px-4 text-xs font-medium tracking-wide whitespace-nowrap text-muted-foreground uppercase',
                          alignClasses[col.align ?? 'left'],
                          col.hideBelow && hideClasses[col.hideBelow],
                          col.className,
                        )}
                      >
                        {col.sortKey && sort ? (
                          <button
                            type="button"
                            className={cn('inline-flex items-center gap-1 uppercase hover:text-foreground', active && 'text-foreground')}
                            onClick={() => sort.onSortChange(col.sortKey!, active ? !sort.desc : false)}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {active ? sort.desc ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" /> : <ArrowUpDown className="size-3 opacity-50" />}
                          </button>
                        ) : (
                          flexRender(header.column.columnDef.header, header.getContext())
                        )}
                      </th>
                    )
                  })}
                </tr>
              ))}
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className={cn(
                    'border-b transition-colors last:border-0 hover:bg-muted/50',
                    onRowClick && 'cursor-pointer',
                    rowClassName?.(row.original),
                  )}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                >
                  {row.getVisibleCells().map((cell) => {
                    const col = byKey.get(cell.column.id)!
                    return (
                      <td
                        key={cell.id}
                        className={cn('px-4 py-3 align-middle', alignClasses[col.align ?? 'left'], col.hideBelow && hideClasses[col.hideBelow], col.className)}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
            {footer && <tfoot className="border-t bg-surface/70 font-medium">{footer}</tfoot>}
          </table>
        </div>
      ))}
      {pagination && pagination.total > 0 && <Pagination {...pagination} />}
    </div>
  )
}

function AutoMobileCard<T>({ row, columns }: { row: T; columns: DataColumn<T>[] }) {
  const title = columns.find((c) => c.mobile === 'title') ?? columns[0]
  const subtitle = columns.find((c) => c.mobile === 'subtitle')
  const value = columns.find((c) => c.mobile === 'value')
  const meta = columns.filter((c) => c !== title && c !== subtitle && c !== value && c.mobile !== 'hidden').slice(0, 4)
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-medium">{title.cell(row)}</div>
          {subtitle && <div className="mt-0.5 truncate text-sm text-muted-foreground">{subtitle.cell(row)}</div>}
        </div>
        {value && <div className="shrink-0 text-right font-medium tabular">{value.cell(row)}</div>}
      </div>
      {meta.length > 0 && (
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
          {meta.map((c) => (
            <div key={c.key} className="min-w-0">
              <dt className="text-muted-foreground">{c.label ?? (typeof c.header === 'string' ? c.header : c.key)}</dt>
              <dd className="truncate tabular">{c.cell(row)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}

export function Pagination({ page, pageSize, total, onPageChange, onPageSizeChange }: NonNullable<DataTableProps<unknown>['pagination']>) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-2.5 text-sm text-muted-foreground">
      <span className="tabular">
        {formatNumber(from)}–{formatNumber(to)} / {formatNumber(total)} kayıt
      </span>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <Select value={String(pageSize)} onValueChange={(v) => onPageSizeChange(Number(v))}>
            <SelectTrigger size="sm" className="w-[88px]" aria-label="Sayfa boyutu">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[10, 25, 50, 100].map((s) => (
                <SelectItem key={s} value={String(s)}>{s} / sayfa</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button variant="outline" size="icon-sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Önceki sayfa">
          <ChevronLeft />
        </Button>
        <span className="min-w-16 text-center tabular">{page} / {totalPages}</span>
        <Button variant="outline" size="icon-sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Sonraki sayfa">
          <ChevronRight />
        </Button>
      </div>
    </div>
  )
}

/** Satır içi yükleme göstergesi (liste dışı kısa içerikler için). */
export function InlineSkeleton({ className }: { className?: string }) {
  return <Skeleton className={cn('h-4 w-24', className)} />
}
