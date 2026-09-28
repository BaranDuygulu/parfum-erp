import { useQueries, useQuery } from '@tanstack/react-query'
import { keys, purchasingApi } from '@/services'
import type { PurchaseOrderDetail, PurchaseOrderItem } from '@/types'

const SCAN_LIMIT = 50

export interface OpenOrderLine {
  order: PurchaseOrderDetail
  item: PurchaseOrderItem
}

/**
 * Bir malzemenin açık satın alma siparişleri. Sunucuda malzemeye göre sipariş filtresi olmadığı için açık siparişler
 * (en fazla 50) listelenip detaylarındaki satırlar taranır. "Yoldaki" miktar sipariş verilmiş / kısmi teslim alınmış
 * siparişlerin kalanıdır (satın alma önerisindeki hesapla aynı); taslaklar ayrı gösterilir.
 */
export function useOpenPurchaseOrders(materialId: number, enabled: boolean) {
  const params = { openOnly: true, page: 1, pageSize: SCAN_LIMIT }
  const orders = useQuery({
    queryKey: [keys.purchasing, 'orders', params],
    queryFn: () => purchasingApi.orders(params),
    enabled,
  })

  const details = useQueries({
    queries: (orders.data?.items ?? []).map((o) => ({
      queryKey: [keys.purchasing, 'order', o.id],
      queryFn: () => purchasingApi.order(o.id),
      enabled,
      staleTime: 60_000,
    })),
  })

  const lines: OpenOrderLine[] = []
  for (const d of details) {
    if (!d.data) continue
    for (const item of d.data.items) {
      if (item.materialId === materialId && item.remainingQuantity > 0) lines.push({ order: d.data, item })
    }
  }
  lines.sort((a, b) => (a.order.expectedDate ?? '9999').localeCompare(b.order.expectedDate ?? '9999'))

  const placed = lines.filter((l) => l.order.status === 'Ordered' || l.order.status === 'PartiallyReceived')
  const drafts = lines.filter((l) => l.order.status === 'Draft')

  return {
    loading: enabled && (orders.isLoading || details.some((d) => d.isLoading)),
    error: orders.error ?? details.find((d) => d.error)?.error ?? null,
    refetch: () => {
      void orders.refetch()
      details.forEach((d) => void d.refetch())
    },
    lines,
    onOrder: placed.reduce((s, l) => s + l.item.remainingQuantity, 0),
    placedCount: new Set(placed.map((l) => l.order.id)).size,
    draftQuantity: drafts.reduce((s, l) => s + l.item.remainingQuantity, 0),
    draftCount: new Set(drafts.map((l) => l.order.id)).size,
    truncated: (orders.data?.totalCount ?? 0) > SCAN_LIMIT,
  }
}
