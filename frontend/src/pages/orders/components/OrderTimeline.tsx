import { Check, X } from 'lucide-react'
import { formatDateTime, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { WholesaleOrderDetail, WholesaleOrderStatus } from '@/types'

type StepState = 'done' | 'current' | 'upcoming' | 'cancelled'

interface Step {
  key: string
  label: string
  state: StepState
  detail?: string
}

const rank: Record<Exclude<WholesaleOrderStatus, 'Cancelled'>, number> = {
  Draft: 0, Confirmed: 1, Preparing: 2, Ready: 3, Shipped: 4, Delivered: 5,
}

/**
 * Sipariş durum zaman çizelgesi. Backend yalnız oluşturma, onay, tam sevk, teslim ve iptal zamanlarını tutar;
 * "Hazırlanıyor" / "Hazır" adımları tarihsiz gösterilir. Kısmi sevkiyatlar sevk adımında belirtilir.
 */
export function OrderTimeline({ order }: { order: WholesaleOrderDetail }) {
  const steps: Step[] = []
  const created = { key: 'created', label: 'Sipariş oluşturuldu', detail: `${formatDateTime(order.orderDate)}${order.createdBy ? ` · ${order.createdBy}` : ''}` }

  if (order.status === 'Cancelled') {
    steps.push({ ...created, state: 'done' })
    if (order.confirmedAt) steps.push({ key: 'confirmed', label: 'Onaylandı', state: 'done', detail: formatDateTime(order.confirmedAt) })
    steps.push({
      key: 'cancelled',
      label: 'İptal edildi',
      state: 'cancelled',
      detail: [order.cancelledAt ? formatDateTime(order.cancelledAt) : null, order.cancelReason].filter(Boolean).join(' · ') || undefined,
    })
  } else {
    const current = rank[order.status]
    const state = (i: number): StepState => (i < current ? 'done' : i === current ? 'current' : 'upcoming')
    const shipments = order.shipments.length
    const lastShipment = order.shipments[order.shipments.length - 1]
    steps.push({ ...created, label: order.status === 'Draft' ? 'Taslak — onay bekliyor' : created.label, state: order.status === 'Draft' ? 'current' : 'done' })
    steps.push({ key: 'confirmed', label: 'Onaylandı', state: state(1), detail: order.confirmedAt ? formatDateTime(order.confirmedAt) : undefined })
    steps.push({ key: 'preparing', label: 'Hazırlanıyor', state: state(2) })
    steps.push({ key: 'ready', label: 'Hazır', state: state(3) })
    steps.push({
      key: 'shipped',
      label: order.isPartiallyShipped ? 'Kısmen sevk edildi' : 'Kargolandı',
      state: current >= 4 ? (current === 4 ? 'current' : 'done') : shipments > 0 ? 'current' : 'upcoming',
      detail: order.shippedAt
        ? `${formatDateTime(order.shippedAt)}${shipments > 1 ? ` · ${shipments} sevkiyat` : ''}${order.trackingNumber ? ` · takip ${order.trackingNumber}` : ''}`
        : shipments > 0 && lastShipment
          ? `${shipments} sevkiyat · son ${formatDateTime(lastShipment.saleDate)} · ${formatNumber(order.items.reduce((s, i) => s + i.shippedQuantity, 0))}/${formatNumber(order.totalQuantity)} adet`
          : undefined,
    })
    steps.push({ key: 'delivered', label: 'Teslim edildi', state: state(5), detail: order.deliveredAt ? formatDateTime(order.deliveredAt) : undefined })
  }

  return (
    <ol className="relative space-y-0">
      {steps.map((s, idx) => {
        const last = idx === steps.length - 1
        return (
          <li key={s.key} className="relative flex gap-3 pb-4 last:pb-0">
            {!last && (
              <span
                aria-hidden
                className={cn('absolute top-6 bottom-0 left-[11px] w-px', s.state === 'done' ? 'bg-success/50' : 'bg-border')}
              />
            )}
            <span
              className={cn(
                'relative z-10 mt-0.5 flex size-[23px] shrink-0 items-center justify-center rounded-full border text-[10px]',
                s.state === 'done' && 'border-success/40 bg-success-soft text-success',
                s.state === 'current' && 'border-gold bg-gold-soft text-gold ring-4 ring-gold-soft',
                s.state === 'upcoming' && 'border-border bg-card text-muted-foreground',
                s.state === 'cancelled' && 'border-danger/40 bg-danger-soft text-danger',
              )}
            >
              {s.state === 'done' ? <Check className="size-3" /> : s.state === 'cancelled' ? <X className="size-3" /> : <span className="size-1.5 rounded-full bg-current" />}
            </span>
            <div className="min-w-0 pt-0.5">
              <div className={cn('text-sm', s.state === 'upcoming' ? 'text-muted-foreground' : 'font-medium', s.state === 'cancelled' && 'text-danger')}>{s.label}</div>
              {s.detail && <div className="text-xs break-words text-muted-foreground">{s.detail}</div>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
