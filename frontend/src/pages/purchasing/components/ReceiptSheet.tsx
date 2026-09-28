import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { DetailList } from '@/components/data/layout-blocks'
import { ErrorState } from '@/components/data/states'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatQuantity } from '@/lib/format'
import { unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { keys, purchasingApi } from '@/services'

/** Mal kabul detayı (yan panel): başlık bilgileri, kalemler (lot/SKT) ve toplamlar. */
export function ReceiptSheet({ receiptId, onOpenChange }: { receiptId: number | null; onOpenChange: (open: boolean) => void }) {
  const { can } = useAuth()
  // Alış fiyatları satın alma belgesinin parçasıdır: satın alma yetkilisi görür (ürün maliyeti/kâr ayrı yetkidir).
  const showCost = can(P.CostsView, P.PurchasingView)
  const query = useQuery({
    queryKey: [keys.purchasing, 'receipt', receiptId],
    queryFn: () => purchasingApi.receipt(receiptId!),
    enabled: !!receiptId,
  })
  const r = query.data

  return (
    <Sheet open={!!receiptId} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="text-base">{r ? r.receiptNo : 'Mal kabul'}</SheetTitle>
          <SheetDescription>{r ? `${formatDateTime(r.receiptDate)} · ${r.warehouseName}` : 'Yükleniyor…'}</SheetDescription>
        </SheetHeader>

        {query.isError ? (
          <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
        ) : !r ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <div className="space-y-5 p-4">
            <DetailList
              items={[
                { label: 'Tedarikçi', value: <Link className="hover:underline" to={`/suppliers/${r.supplierId}`}>{r.supplierName}</Link> },
                {
                  label: 'Sipariş',
                  value: r.purchaseOrderId ? (
                    <Link className="hover:underline" to={`/purchasing/orders/${r.purchaseOrderId}`}>{r.orderNo}</Link>
                  ) : (
                    <span className="text-muted-foreground">Siparişsiz alım</span>
                  ),
                },
                { label: 'Tedarikçi fatura no', value: r.supplierInvoiceNo ?? '—' },
                { label: 'Vade', value: formatDate(r.dueDate) },
                { label: 'Kaydeden', value: r.createdBy ?? '—' },
                { label: 'Not', value: r.notes ?? '—', hidden: !r.notes },
              ]}
            />

            <div>
              <h3 className="mb-2 text-sm font-semibold">Kalemler ({r.items.length})</h3>
              <ul className="divide-y rounded-lg border">
                {r.items.map((i) => (
                  <li key={i.id} className="space-y-1.5 px-3 py-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link to={`/materials/${i.materialId}`} className="font-medium hover:underline">{i.materialName}</Link>
                        <div className="text-xs text-muted-foreground">{i.materialCode}</div>
                      </div>
                      {showCost && <div className="shrink-0 text-right font-medium tabular">{formatMoney(i.lineTotal)}</div>}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular">
                      <span><span className="text-foreground">{formatQuantity(i.quantity, unitLabels[i.unit])}</span></span>
                      {showCost && <span>{formatMoney(i.unitPrice)} / {unitLabels[i.unit]} · KDV %{i.vatRate}</span>}
                      <span>Lot <Link to={`/stock/lots?search=${encodeURIComponent(i.lotNo)}`} className="text-foreground hover:underline">{i.lotNo}</Link></span>
                      <span>SKT <span className="text-foreground">{formatDate(i.expiryDate)}</span></span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {showCost && (
              <div className="rounded-lg border bg-surface/60 p-3 text-sm">
                <div className="flex justify-between text-muted-foreground"><span>Ara toplam</span><span className="text-foreground tabular">{formatMoney(r.netTotal)}</span></div>
                <div className="flex justify-between text-muted-foreground"><span>KDV</span><span className="text-foreground tabular">{formatMoney(r.vatTotal)}</span></div>
                <div className="mt-1.5 flex justify-between border-t pt-1.5 font-semibold"><span>Genel toplam</span><span className="tabular">{formatMoney(r.grandTotal)}</span></div>
              </div>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
