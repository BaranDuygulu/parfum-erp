import { useMutation, useQuery } from '@tanstack/react-query'
import { Ban, Loader2, ReceiptText } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { DetailList } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import { paymentMethodLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { keys, paymentsApi } from '@/services'
import type { AccountType, PaymentDetail } from '@/types'
import { balanceLabel, partyLink } from './balance'
import { BalanceAmount } from './BalanceAmount'

interface PaymentDetailSheetProps {
  paymentId: number | null
  onOpenChange: (open: boolean) => void
}

/** Tahsilat / ödeme detayı: hangi belgelere ne kadar dağıtıldığı, güncel cari bakiye ve iptal (geri alma). */
export function PaymentDetailSheet({ paymentId, onOpenChange }: PaymentDetailSheetProps) {
  const open = paymentId !== null
  const detail = useQuery({
    queryKey: [keys.payments, 'detail', paymentId],
    queryFn: () => paymentsApi.get(paymentId!),
    enabled: open,
  })
  const data = detail.data?.payment.id === paymentId ? detail.data : undefined

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-md">
        {detail.isError && !data ? (
          <>
            <SheetHeader>
              <SheetTitle>Kayıt</SheetTitle>
              <SheetDescription className="sr-only">Kayıt detayı yüklenemedi</SheetDescription>
            </SheetHeader>
            <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
          </>
        ) : !data ? (
          <>
            <SheetHeader>
              <SheetTitle className="sr-only">Kayıt yükleniyor</SheetTitle>
              <SheetDescription className="sr-only">Yükleniyor</SheetDescription>
              <Skeleton className="h-5 w-40" />
            </SheetHeader>
            <div className="space-y-3 px-4">
              <Skeleton className="h-10 w-48" />
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-24 w-full" />
            </div>
          </>
        ) : (
          <PaymentDetailBody data={data} onClose={() => onOpenChange(false)} />
        )}
      </SheetContent>
    </Sheet>
  )
}

function PaymentDetailBody({ data, onClose }: { data: PaymentDetail; onClose: () => void }) {
  const { can } = useAuth()
  const confirm = useConfirm()
  const p = data.payment
  const incoming = p.direction === 'Incoming'
  const partyType: AccountType = incoming ? 'Customer' : 'Supplier'
  const kind = p.isCreditNote ? 'İade alacak dekontu' : incoming ? 'Tahsilat' : 'Tedarikçi ödemesi'

  const cancel = useMutation({
    mutationFn: () => paymentsApi.cancel(p.id),
    onSuccess: async (res) => {
      toast.success(`${res.payment.paymentNo} iptal edildi.`, {
        description: `Kasa ve cari ters kayıtla düzeltildi. Güncel bakiye: ${formatMoney(Math.abs(res.partyBalance))} (${balanceLabel(partyType, res.partyBalance).toLocaleLowerCase('tr-TR')})`,
      })
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const canCancel = can(P.PaymentsManage) && !p.isCancelled && !p.isCreditNote

  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex flex-wrap items-center gap-2 pr-8">
          <SheetTitle className="text-base">{p.paymentNo}</SheetTitle>
          {p.isCancelled ? <StatusBadge tone="danger">İptal edildi</StatusBadge> : <StatusBadge tone="success">Geçerli</StatusBadge>}
          {p.isCreditNote && <StatusBadge tone="info">İade dekontu</StatusBadge>}
        </div>
        <SheetDescription>{kind} · {formatDateTime(p.paymentDate)}</SheetDescription>
      </SheetHeader>

      <div className="space-y-5 p-4">
        <div>
          <div className="text-xs text-muted-foreground">Tutar</div>
          <div className={p.isCancelled ? 'text-2xl font-semibold text-muted-foreground line-through tabular' : 'text-2xl font-semibold tabular'}>
            {formatMoney(p.amount)}
          </div>
        </div>

        <DetailList
          items={[
            {
              label: incoming ? 'Müşteri' : 'Tedarikçi',
              value: p.partyId ? <Link to={partyLink(partyType, p.partyId)} className="hover:underline" onClick={onClose}>{p.partyName}</Link> : p.partyName,
            },
            { label: 'Yöntem', value: paymentMethodLabels[p.method] },
            { label: 'Kasa / banka hesabı', value: p.cashAccountName ?? '—' },
            { label: 'Sipariş', value: p.orderNo, hidden: !p.orderNo },
            { label: 'Kaydeden', value: p.createdBy ?? '—' },
            { label: 'Açıklama', value: p.description, hidden: !p.description },
          ]}
        />

        <Separator />

        {incoming ? (
          <section className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="text-sm font-semibold">Belgelere dağıtım</h3>
              <span className="text-xs text-muted-foreground tabular">{formatMoney(p.allocated)} dağıtıldı</span>
            </div>
            {data.allocations.length === 0 ? (
              <EmptyState
                compact
                icon={ReceiptText}
                title={p.isCancelled ? 'İptal edilen kaydın dağıtımları çözüldü.' : 'Henüz bir belgeye dağıtılmadı.'}
                description={p.isCancelled ? undefined : 'Tutar müşterinin avansı olarak durur; yeni satışlarda vadesi en eski belgeden başlayarak otomatik kapatılır.'}
              />
            ) : (
              <ul className="divide-y rounded-lg border">
                {data.allocations.map((a) => (
                  <li key={a.saleId} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <Link to={`/sales/${a.saleId}`} className="font-medium hover:underline" onClick={onClose}>{a.saleNo}</Link>
                      <div className="text-xs text-muted-foreground">
                        {formatDate(a.saleDate)}{a.dueDate && ` · vade ${formatDate(a.dueDate)}`}
                      </div>
                    </div>
                    <span className="font-medium tabular">{formatMoney(a.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
            {p.unallocated > 0 && !p.isCancelled && (
              <p className="rounded-lg bg-info-soft px-3 py-2 text-xs text-info">
                {formatMoney(p.unallocated)} henüz bir belgeye dağıtılmadı (müşteri avansı). Yeni satış olduğunda otomatik kapatılır.
              </p>
            )}
          </section>
        ) : (
          <p className="text-xs text-muted-foreground">
            Tedarikçi ödemeleri belge bazında dağıtılmaz; tutar doğrudan tedarikçinin cari bakiyesinden (borcumuzdan) düşülür.
          </p>
        )}

        <div className="flex items-center justify-between gap-3 rounded-lg border bg-surface/60 px-3 py-2.5">
          <div>
            <div className="text-xs text-muted-foreground">Güncel cari bakiye</div>
            <div className="text-xs text-muted-foreground">{balanceLabel(partyType, data.partyBalance)}</div>
          </div>
          <BalanceAmount type={partyType} balance={data.partyBalance} showLabel={false} className="text-base" />
        </div>

        {p.isCreditNote && (
          <p className="text-xs text-muted-foreground">İade alacak dekontu iade belgesine bağlıdır; buradan iptal edilemez.</p>
        )}
      </div>

      {canCancel && (
        <SheetFooter className="border-t">
          <Button
            variant="destructive"
            disabled={cancel.isPending}
            onClick={async () => {
              const ok = await confirm({
                title: `${p.paymentNo} iptal edilsin mi?`,
                description: incoming
                  ? `${formatMoney(p.amount)} tutarındaki tahsilat geri alınır: kasadan ters kayıtla düşülür, müşterinin borcu yeniden artar ve belgelere yapılan dağıtımlar çözülür. Kayıt silinmez, "İptal" olarak kalır.`
                  : `${formatMoney(p.amount)} tutarındaki ödeme geri alınır: tutar kasaya ters kayıtla geri girer ve tedarikçiye borcumuz yeniden artar. Kayıt silinmez, "İptal" olarak kalır.`,
                confirmText: 'İptal et',
                destructive: true,
              })
              if (ok) cancel.mutate()
            }}
          >
            {cancel.isPending ? <Loader2 className="animate-spin" /> : <Ban />}
            {incoming ? 'Tahsilatı iptal et' : 'Ödemeyi iptal et'}
          </Button>
        </SheetFooter>
      )}
    </>
  )
}
