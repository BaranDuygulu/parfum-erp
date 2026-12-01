import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CreditCard, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { Field, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney } from '@/lib/format'
import type { Tone } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cardPaymentsApi } from '@/services'
import type { CardPaymentStatus, CardTransaction } from '@/types'

const statusTone: Record<CardPaymentStatus, Tone> = {
  Pending: 'info',
  Approved: 'success',
  ManuallyConfirmed: 'success',
  Declined: 'danger',
  Failed: 'danger',
  RefundPending: 'warning',
  Refunded: 'muted',
}

const statusOptions = [
  { value: 'all', label: 'Tümü' },
  { value: 'RefundPending', label: 'İade bekliyor' },
  { value: 'ManuallyConfirmed', label: 'Cihazda onaylandı (manuel)' },
  { value: 'Approved', label: 'Onaylandı (terminal)' },
  { value: 'Declined', label: 'Reddedildi' },
  { value: 'Failed', label: 'Hata' },
  { value: 'Refunded', label: 'İade edildi' },
]

/**
 * /finance/card-payments — kart çekimleri. Banka POS cihazı programa bağlı olmadığı sürece kayıtlar kasiyerin manuel onayına dayanır;
 * satış iptali / karta iade sonrası "iade bekliyor" kayıtları cihazdan iade yapıldıktan sonra burada işaretlenir.
 */
export default function CardTransactionsPage() {
  usePageTitle('Kart işlemleri')
  const { can } = useAuth()
  const [status, setStatus] = useState('all')
  const [refunding, setRefunding] = useState<CardTransaction | null>(null)
  const terminal = useQuery({ queryKey: ['card-terminal'], queryFn: cardPaymentsApi.terminal, enabled: can(P.PosUse) })
  const list = useQuery({ queryKey: ['card-payments', status], queryFn: () => cardPaymentsApi.list({ status: status === 'all' ? undefined : status }) })
  const pending = useQuery({ queryKey: ['card-payments', 'RefundPending'], queryFn: () => cardPaymentsApi.list({ status: 'RefundPending' }) })
  const pendingTotal = (pending.data ?? []).reduce((s, t) => s + t.amount, 0)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Kart İşlemleri"
        description="Kasada alınan kart ödemeleri ve bekleyen kart iadeleri. Kart numarası tutulmaz."
      />

      {terminal.data && !terminal.data.isConfigured && (
        <Alert>
          <CreditCard />
          <AlertTitle>Banka POS cihazı programa bağlı değil (manuel onay modu)</AlertTitle>
          <AlertDescription>
            Kart çekimi ve iadesi banka POS cihazından yapılır; program yalnızca kasiyerin onay işaretini ve slip numarasını kaydeder.
            Bağlı terminal entegrasyonu için banka / POS sağlayıcısı bilgileri gereklidir.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <KpiCard label="İade bekleyen kart işlemi" value={String(pending.data?.length ?? 0)} loading={pending.isLoading} accent={(pending.data?.length ?? 0) > 0} />
        <KpiCard label="İade bekleyen tutar" value={formatMoney(pendingTotal)} loading={pending.isLoading} hint="Banka POS cihazından iade edilmeli" />
        <KpiCard label="Terminal" value={terminal.data?.isConfigured ? 'Bağlı' : 'Bağlı değil'} loading={terminal.isLoading}
          hint={terminal.data?.name} />
      </div>

      <SectionCard
        title="Kart işlemleri"
        flush
        actions={
          <div className="w-56">
            <SelectField value={status} onChange={(v) => setStatus(v ?? 'all')} options={statusOptions} />
          </div>
        }
      >
        {list.isLoading ? <TableSkeleton rows={5} columns={6} /> : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : (list.data ?? []).length === 0 ? (
          <EmptyState icon={CreditCard} title="Kayıt yok" description="Seçili durumda kart işlemi bulunmuyor." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Tarih</th>
                  <th className="px-4 py-2 font-medium">Satış</th>
                  <th className="px-4 py-2 font-medium">Durum</th>
                  <th className="px-4 py-2 font-medium">Slip / onay no</th>
                  <th className="px-4 py-2 text-right font-medium">Tutar</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y">
                {list.data!.map((t) => (
                  <tr key={t.id} className="align-top">
                    <td className="px-4 py-2.5 whitespace-nowrap tabular">{formatDateTime(t.createdAt)}</td>
                    <td className="px-4 py-2.5">
                      {t.saleId ? <Link className="font-medium hover:underline" to={`/sales/${t.saleId}`}>{t.saleNo}</Link> : '—'}
                      <div className="text-xs text-muted-foreground">{t.provider}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge tone={statusTone[t.status]}>{t.statusLabel}</StatusBadge>
                      {t.message && <div className="mt-1 max-w-xs text-xs text-muted-foreground">{t.message}</div>}
                    </td>
                    <td className="px-4 py-2.5 tabular">
                      {t.authCode ?? '—'}
                      {t.refundReference && <div className="text-xs text-muted-foreground">İade: {t.refundReference}</div>}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium tabular">{formatMoney(t.amount)}</td>
                    <td className="px-4 py-2.5 text-right">
                      {t.status === 'RefundPending' && can(P.SalesCancel) && (
                        <Button size="sm" variant="outline" onClick={() => setRefunding(t)}>İade yapıldı</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {refunding && <RefundDialog transaction={refunding} onClose={() => setRefunding(null)} />}
    </div>
  )
}

function RefundDialog({ transaction, onClose }: { transaction: CardTransaction; onClose: () => void }) {
  const qc = useQueryClient()
  const [reference, setReference] = useState('')
  const mutation = useMutation({
    mutationFn: () => cardPaymentsApi.markRefunded(transaction.id, reference.trim()),
    onSuccess: () => {
      toast.success('Kart iadesi kaydedildi')
      void qc.invalidateQueries({ queryKey: ['card-payments'] })
      onClose()
    },
  })
  return (
    <Dialog open onOpenChange={(v) => !v && !mutation.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Kart iadesi yapıldı</DialogTitle>
          <DialogDescription>
            {formatMoney(transaction.amount)} iadesini banka POS cihazından yaptıktan sonra iade slip numarasını girin.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (reference.trim()) mutation.mutate()
          }}
        >
          <Field label="İade / iptal slip numarası">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} autoFocus />
          </Field>
          {mutation.error != null && <p className="text-sm text-destructive">{errorMessage(mutation.error)}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>Vazgeç</Button>
            <Button type="submit" disabled={!reference.trim() || mutation.isPending}>
              {mutation.isPending && <Loader2 className="animate-spin" />}
              Kaydet
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
