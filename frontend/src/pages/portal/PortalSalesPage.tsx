import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, EmptyState, PageSkeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { queryClient } from '@/lib/query'
import { keys, portalApi } from '@/services'
import { discard, useOutbox } from './outbox'

export default function PortalSalesPage() {
  usePageTitle('Aracı · Satışlarım')
  const outbox = useOutbox()
  const sales = useQuery({ queryKey: [keys.portal, 'sales'], queryFn: () => portalApi.sales() })
  const send = useMutation({
    mutationFn: outbox.flush,
    onSuccess: (r) => {
      if (r.sent) toast.success(`${r.sent} bekleyen kayıt gönderildi.`)
      if (r.failed) toast.error(`${r.failed} kayıt sunucu tarafından kabul edilmedi; ayrıntı aşağıda.`)
      if (!r.sent && !r.failed) toast.info('Sunucuya ulaşılamadı. Bağlantı gelince yeniden denenecek.')
      void queryClient.invalidateQueries({ queryKey: [keys.portal] })
    },
  })

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Satışlarım</h1>

      {outbox.items.length > 0 && (
        <div className="space-y-2 rounded-xl border border-warning/40 bg-warning-soft p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">Gönderilmeyi bekleyen ({outbox.items.length})</span>
            <Button size="sm" variant="outline" onClick={() => send.mutate()} disabled={send.isPending}>
              {send.isPending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Şimdi gönder
            </Button>
          </div>
          {outbox.items.map((i) => (
            <div key={i.id} className="flex items-start justify-between gap-2 rounded-lg bg-card p-2 text-sm">
              <div className="min-w-0">
                <div>{i.kind === 'sale' ? 'Satış' : 'Tahsilat'} · {i.label}</div>
                <div className="text-xs text-muted-foreground">{formatDateTime(i.createdAt)}</div>
                {i.error && <div className="text-xs text-danger">Kabul edilmedi: {i.error}</div>}
              </div>
              {i.error && (
                <Button size="icon" variant="ghost" aria-label="Bekleyen kaydı sil" onClick={() => discard(i.id)}><Trash2 /></Button>
              )}
            </div>
          ))}
        </div>
      )}

      {sales.isLoading ? <PageSkeleton /> : sales.isError ? <ErrorState message={errorMessage(sales.error)} onRetry={() => void sales.refetch()} /> :
        (sales.data ?? []).length === 0 ? <EmptyState title="Son 30 günde satış yok" /> : (
          <ul className="space-y-2">
            {sales.data!.map((s) => (
              <li key={s.id} className="rounded-xl border bg-card p-3">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium tabular">{s.saleNo}</span>
                  <span className="text-muted-foreground">{formatDateTime(s.saleDate)}</span>
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {s.customerName ?? 'Müşteri belirtilmedi'} · {s.lines.map((l) => `${l.productName} × ${formatNumber(l.quantity)}`).join(', ')}
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                  <div><div className="text-muted-foreground">Satışım</div><div className="text-sm font-semibold tabular">{formatMoney(s.endTotal)}</div></div>
                  <div><div className="text-muted-foreground">Alışım</div><div className="text-sm tabular">{formatMoney(s.purchaseTotal)}</div></div>
                  <div><div className="text-muted-foreground">Farkım</div><div className="text-sm tabular">{formatMoney(s.margin)}</div></div>
                </div>
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}
