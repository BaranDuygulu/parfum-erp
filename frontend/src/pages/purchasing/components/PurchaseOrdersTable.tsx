import { ClipboardList } from 'lucide-react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn, type DataTableProps } from '@/components/data/DataTable'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { purchaseStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import type { PurchaseOrderListItem } from '@/types'

interface PurchaseOrdersTableProps {
  data: PurchaseOrderListItem[] | undefined
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  pagination?: DataTableProps<PurchaseOrderListItem>['pagination']
  empty?: { title: string; description?: string; action?: ReactNode }
  /** Tedarikçi detayında tedarikçi sütunu gereksiz. */
  hideSupplier?: boolean
  className?: string
}

/** Satın alma siparişleri tablosu (mobilde kart). Satıra tıklayınca sipariş detayı açılır. */
export function PurchaseOrdersTable({ data, loading, error, onRetry, pagination, empty, hideSupplier, className }: PurchaseOrdersTableProps) {
  const navigate = useNavigate()
  const { can } = useAuth()
  // Alış fiyatları satın alma belgesinin parçasıdır: satın alma yetkilisi görür (ürün maliyeti/kâr ayrı yetkidir).
  const showCost = can(P.CostsView, P.PurchasingView)

  const columns: DataColumn<PurchaseOrderListItem>[] = [
    {
      key: 'orderNo',
      header: 'Sipariş no',
      mobile: 'title',
      cell: (o) => <span className="font-medium tabular">{o.orderNo}</span>,
    },
    ...(hideSupplier
      ? []
      : [{
          key: 'supplier',
          header: 'Tedarikçi',
          mobile: 'subtitle' as const,
          cell: (o: PurchaseOrderListItem) => <span className="block max-w-64 truncate">{o.supplierName}</span>,
        }]),
    {
      key: 'orderDate',
      header: 'Tarih',
      label: 'Sipariş tarihi',
      cell: (o) => <span className="tabular">{formatDate(o.orderDate)}</span>,
    },
    {
      key: 'expected',
      header: 'Beklenen',
      label: 'Beklenen teslim',
      cell: (o) => (
        <span className="inline-flex items-center gap-1.5 tabular">
          {formatDate(o.expectedDate)}
          {o.isLate && <StatusBadge tone="danger" dot={false} className="h-5 px-1.5 text-[11px]">Gecikti</StatusBadge>}
        </span>
      ),
    },
    {
      key: 'items',
      header: 'Kalem',
      align: 'right',
      hideBelow: 'lg',
      mobile: 'hidden',
      cell: (o) => <span className="tabular">{formatNumber(o.itemCount)}</span>,
    },
    ...(showCost
      ? [{
          key: 'total',
          header: 'Tutar',
          align: 'right' as const,
          mobile: 'value' as const,
          cell: (o: PurchaseOrderListItem) => <span className="font-medium tabular">{formatMoney(o.grandTotal)}</span>,
        }]
      : []),
    {
      key: 'received',
      header: 'Teslim alınan',
      hideBelow: 'md',
      cell: (o) => <ReceivedBar percent={o.receivedPercent} muted={o.status === 'Cancelled' || o.status === 'Draft'} />,
    },
    {
      key: 'status',
      header: 'Durum',
      mobile: showCost ? 'meta' : 'value',
      cell: (o) => <LabelBadge value={o.status} map={purchaseStatusLabels} />,
    },
  ]

  return (
    <DataTable
      className={className}
      columns={columns}
      data={data}
      getRowId={(o) => o.id}
      loading={loading}
      error={error}
      onRetry={onRetry}
      onRowClick={(o) => navigate(`/purchasing/orders/${o.id}`)}
      rowClassName={(o) => (o.isLate ? 'bg-danger-soft/30' : undefined)}
      pagination={pagination}
      empty={{ icon: ClipboardList, title: empty?.title ?? 'Satın alma siparişi bulunamadı.', description: empty?.description, action: empty?.action }}
    />
  )
}

/** Teslim alınma yüzdesi: ince ilerleme çubuğu + yüzde. */
export function ReceivedBar({ percent, muted }: { percent: number; muted?: boolean }) {
  const value = Math.max(0, Math.min(100, percent))
  return (
    <div className="flex min-w-28 items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn('h-full rounded-full', muted ? 'bg-muted-foreground/40' : value >= 100 ? 'bg-success' : value > 0 ? 'bg-warning' : 'bg-transparent')}
          style={{ width: `${value}%` }}
        />
      </div>
      <span className="w-10 text-right text-xs text-muted-foreground tabular">%{formatNumber(value, 0)}</span>
    </div>
  )
}
