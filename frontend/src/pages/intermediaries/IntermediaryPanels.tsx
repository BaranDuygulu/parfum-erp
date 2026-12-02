import { useMutation, useQuery } from '@tanstack/react-query'
import { History, Loader2, Package, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { EmptyState } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { errorMessage } from '@/lib/api'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { IntermediaryHolding, IntermediaryPurchaseSummary, IntermediarySale, IntermediaryStockMovement } from '@/types'

/** Aracının elindeki ürünler: elindeki / satışa uygun miktar; satıra tıklayınca hareket geçmişi. */
export function HoldingsTable({ holdings, loadHistory, showPurchasePrice = true, emptyText }: {
  holdings: IntermediaryHolding[]
  loadHistory: (variantId: number) => Promise<IntermediaryStockMovement[]>
  showPurchasePrice?: boolean
  emptyText?: string
}) {
  const [open, setOpen] = useState<IntermediaryHolding | null>(null)
  const visible = holdings.filter((h) => h.onHand !== 0 || h.purchased !== 0)
  if (visible.length === 0) {
    return <EmptyState icon={Package} title="Elde ürün yok" description={emptyText ?? 'Aracıya satış yapıldığında ürünler burada görünür.'} />
  }
  return (
    <>
      {/* Telefon: kart görünümü (en önemli bilgi — elindeki miktar — büyük). */}
      <ul className="divide-y sm:hidden">
        {visible.map((h) => (
          <li key={h.productVariantId} className="space-y-2 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium">{h.productName}</div>
                <div className="text-xs text-muted-foreground tabular">{h.barcode ?? h.sku}</div>
              </div>
              <div className="text-right">
                <div className={cn('text-2xl font-semibold tabular', h.onHand <= 0 && 'text-muted-foreground')}>{formatNumber(h.onHand)}</div>
                <div className="text-xs text-muted-foreground">elinizde</div>
              </div>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>Alınan {formatNumber(h.purchased)}</span>
              <span>Satılan {formatNumber(h.sold)}</span>
              <span>Satışa uygun {formatNumber(h.available)}</span>
              {showPurchasePrice && <span>Ort. alış {formatMoney(h.averagePurchasePrice)}</span>}
            </div>
            <Button size="sm" variant="outline" className="w-full" onClick={() => setOpen(h)}><History /> Hareket geçmişi</Button>
          </li>
        ))}
      </ul>
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full text-sm">
          <thead className="bg-surface text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-2 font-medium">Ürün</th>
              <th className="px-4 py-2 font-medium">Barkod</th>
              <th className="px-4 py-2 text-right font-medium">Alınan</th>
              <th className="px-4 py-2 text-right font-medium">Satılan</th>
              <th className="px-4 py-2 text-right font-medium">Elindeki</th>
              <th className="px-4 py-2 text-right font-medium">Satışa uygun</th>
              {showPurchasePrice && <th className="px-4 py-2 text-right font-medium">Ort. alış (KDV hariç)</th>}
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y">
            {visible.map((h) => (
              <tr key={h.productVariantId} className="hover:bg-surface/60">
                <td className="px-4 py-2.5 font-medium">{h.productName}</td>
                <td className="px-4 py-2.5 tabular text-muted-foreground">{h.barcode ?? h.sku}</td>
                <td className="px-4 py-2.5 text-right tabular">{formatNumber(h.purchased)}</td>
                <td className="px-4 py-2.5 text-right tabular">{formatNumber(h.sold)}</td>
                <td className={cn('px-4 py-2.5 text-right text-base font-semibold tabular', h.onHand <= 0 && 'text-muted-foreground')}>{formatNumber(h.onHand)}</td>
                <td className="px-4 py-2.5 text-right tabular">{formatNumber(h.available)}</td>
                {showPurchasePrice && <td className="px-4 py-2.5 text-right tabular">{formatMoney(h.averagePurchasePrice)}</td>}
                <td className="px-4 py-2.5 text-right">
                  <Button size="sm" variant="outline" onClick={() => setOpen(h)}><History /> Hareketler</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <StockHistorySheet holding={open} onClose={() => setOpen(null)} load={loadHistory} />
    </>
  )
}

function StockHistorySheet({ holding, onClose, load }: {
  holding: IntermediaryHolding | null; onClose: () => void; load: (variantId: number) => Promise<IntermediaryStockMovement[]>
}) {
  const history = useQuery({
    queryKey: ['intermediary-stock-history', holding?.productVariantId, load],
    queryFn: () => load(holding!.productVariantId),
    enabled: !!holding,
  })
  return (
    <Sheet open={!!holding} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{holding?.productName}</SheetTitle>
          <SheetDescription>Ürün hareket geçmişi · elindeki {formatNumber(holding?.onHand ?? 0)} adet</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {history.isLoading ? <Loader2 className="mx-auto mt-6 animate-spin text-muted-foreground" /> : history.isError ? (
            <p className="text-sm text-danger">{errorMessage(history.error)}</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {(history.data ?? []).map((m, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium">{m.kindLabel}</div>
                    <div className="text-xs text-muted-foreground">
                      {formatDateTime(m.date)} · {m.documentNo}{m.counterpartyName ? ` · ${m.counterpartyName}` : ''}
                      {m.unitPrice !== null ? ` · ${formatMoney(m.unitPrice)}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={cn('font-semibold tabular', m.quantity > 0 ? 'text-success' : m.quantity < 0 ? 'text-danger' : '')}>
                      {m.quantity > 0 ? '+' : ''}{formatNumber(m.quantity)}
                    </div>
                    <div className="text-xs text-muted-foreground tabular">kalan {formatNumber(m.balance)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** Aracının kendi müşterilerine satışları (2. adım). İptal edilen satış silinmez, ürün aracının eline döner. */
export function EndSalesList({ sales, onCancel, emptyText }: {
  sales: IntermediarySale[]
  onCancel?: (sale: IntermediarySale, reason: string) => Promise<unknown>
  emptyText?: string
}) {
  const [cancelling, setCancelling] = useState<IntermediarySale | null>(null)
  if (sales.length === 0) return <EmptyState title="Henüz satış yok" description={emptyText ?? 'Aracı kendi müşterisine satış yaptığında burada görünür.'} />
  return (
    <>
      <ul className="divide-y">
        {sales.map((s) => {
          const cancelled = s.status === 'Cancelled'
          return (
            <li key={s.id} className={cn('flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between', cancelled && 'opacity-60')}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium tabular">{s.saleNo}</span>
                  <span className="text-muted-foreground">{formatDateTime(s.saleDate)}</span>
                  {cancelled && <StatusBadge tone="muted">İptal edildi</StatusBadge>}
                  {s.mainSaleId && (
                    <Link to={`/sales/${s.mainSaleId}`} className="text-xs underline-offset-4 hover:underline">Eski kayıt · ana belge {s.mainSaleNo}</Link>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  {s.customerName ?? 'Müşteri belirtilmedi'} · {s.lines.map((l) => `${l.productName} × ${formatNumber(l.quantity)}`).join(', ')}
                  {cancelled && s.cancelReason ? ` · İptal: ${s.cancelReason}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="grid grid-cols-3 gap-x-5 text-right text-sm">
                  <div><div className="text-xs text-muted-foreground">Satış (KDV hariç)</div><div className="tabular">{formatMoney(s.endTotal)}</div></div>
                  <div><div className="text-xs text-muted-foreground">Müşteri öder</div><div className="tabular">{formatMoney(s.endGrandTotal)}</div></div>
                  <div><div className="text-xs text-muted-foreground">Fiyat farkı</div><div className="tabular">{formatMoney(s.margin)}</div></div>
                </div>
                {onCancel && !cancelled && !s.mainSaleId && (
                  <Button size="sm" variant="ghost" onClick={() => setCancelling(s)}><XCircle /> İptal</Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {onCancel && cancelling && <CancelDialog sale={cancelling} onClose={() => setCancelling(null)} onCancel={onCancel} />}
    </>
  )
}

function CancelDialog({ sale, onClose, onCancel }: {
  sale: IntermediarySale; onClose: () => void; onCancel: (sale: IntermediarySale, reason: string) => Promise<unknown>
}) {
  const [reason, setReason] = useState('')
  const mutation = useMutation({
    mutationFn: () => onCancel(sale, reason.trim()),
    onSuccess: () => {
      toast.success(`${sale.saleNo} iptal edildi`, { description: 'Ürünler aracının elindeki stoğa geri döndü.' })
      onClose()
    },
  })
  return (
    <Dialog open onOpenChange={(v) => !v && !mutation.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Satışı iptal et</DialogTitle>
          <DialogDescription>
            {sale.saleNo} · {formatMoney(sale.endGrandTotal)}. Kayıt silinmez; ürünler aracının elindeki stoğa döner, satışta alınan tahsilat geri alınır.
            Ana işletmenin stoğu ve carisi değişmez.
          </DialogDescription>
        </DialogHeader>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="İptal gerekçesi (zorunlu)" maxLength={300} autoFocus />
        {mutation.error != null && <p className="text-sm text-danger">{errorMessage(mutation.error)}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={mutation.isPending}>Vazgeç</Button>
          <Button variant="destructive" disabled={reason.trim().length < 3 || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending && <Loader2 className="animate-spin" />} İptal et
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Ana işletmenin aracıya satış belgeleri (1. adım). İptal/iade satış belgesinden yapılır. */
export function PurchasesList({ purchases }: { purchases: IntermediaryPurchaseSummary[] }) {
  if (purchases.length === 0) return <EmptyState title="Henüz aracıya satış yok" description="“Aracıya satış yap” ile ilk satışı kaydedin." />
  return (
    <ul className="divide-y">
      {purchases.map((p) => (
        <li key={p.saleId}>
          <Link to={`/sales/${p.saleId}`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-surface">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-medium tabular">{p.saleNo}</span>
                {p.status === 'Cancelled' && <StatusBadge tone="muted">İptal edildi</StatusBadge>}
                {(p.status === 'Returned' || p.status === 'PartiallyReturned') && <StatusBadge tone="warning">İade var</StatusBadge>}
              </div>
              <div className="text-xs text-muted-foreground">{formatDateTime(p.saleDate)} · {formatNumber(p.quantity)} adet · {p.pricesIncludeVat ? 'KDV dahil fiyat' : 'KDV hariç fiyat'}</div>
            </div>
            <div className="text-right">
              <div className="font-medium tabular">{formatMoney(p.grandTotal)}</div>
              <div className="text-xs text-muted-foreground tabular">net {formatMoney(p.netTotal)}</div>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  )
}
