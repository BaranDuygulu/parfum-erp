import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CustomerPicker, SupplierPicker } from '@/components/forms/EntityPicker'
import { DatePicker, Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { formatDate, formatMoney } from '@/lib/format'
import { paymentMethodLabels } from '@/lib/labels'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { cashApi, customersApi, keys, paymentsApi } from '@/services'
import type { PaymentDetail, PaymentMethod } from '@/types'

const methods: PaymentMethod[] = ['BankTransfer', 'Cash', 'Card', 'Check', 'Other']

interface CollectionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Önceden seçili müşteri (müşteri / sipariş detayından açıldığında). */
  customerId?: number
  customerName?: string
  /** Sipariş detayından açıldığında: tahsilat önce bu siparişin sevkiyatlarına dağıtılır. */
  wholesaleOrderId?: number
  defaultAmount?: number
  onDone?: (payment: PaymentDetail) => void
}

/**
 * Tahsilat al: müşteri, tutar, yöntem, hesap, tarih. İsteğe bağlı olarak açık faturalar seçilip tutar onlara dağıtılır;
 * seçilmezse sunucu vadesi en eski belgeden başlayarak (FIFO) dağıtır.
 */
export function CollectionDialog({ open, onOpenChange, customerId: presetCustomer, customerName, wholesaleOrderId, defaultAmount, onDone }: CollectionDialogProps) {
  const [customerId, setCustomerId] = useState<number | null>(presetCustomer ?? null)
  const [customerLabel, setCustomerLabel] = useState<string | null>(customerName ?? null)
  const [amount, setAmount] = useState<number | null>(defaultAmount ?? null)
  const [method, setMethod] = useState<PaymentMethod>('BankTransfer')
  const [cashAccountId, setCashAccountId] = useState<number | null>(null)
  const [date, setDate] = useState<string | null>(null)
  const [description, setDescription] = useState('')
  const [selected, setSelected] = useState<Record<number, boolean>>({})

  useEffect(() => {
    if (open) {
      setCustomerId(presetCustomer ?? null)
      setCustomerLabel(customerName ?? null)
      setAmount(defaultAmount ?? null)
      setMethod('BankTransfer')
      setCashAccountId(null)
      setDate(null)
      setDescription('')
      setSelected({})
    }
  }, [open, presetCustomer, customerName, defaultAmount])

  const invoices = useQuery({
    queryKey: [keys.customers, customerId, 'open-invoices'],
    queryFn: () => customersApi.openInvoices(customerId!),
    enabled: open && !!customerId,
  })
  const accounts = useQuery({ queryKey: [keys.cash, 'accounts'], queryFn: cashApi.accounts, enabled: open, staleTime: 60_000 })

  const openTotal = invoices.data?.reduce((s, i) => s + i.remaining, 0) ?? 0
  const selectedInvoices = (invoices.data ?? []).filter((i) => selected[i.saleId])
  const selectedTotal = selectedInvoices.reduce((s, i) => s + i.remaining, 0)

  // Seçili faturalara sırayla dağıtım (ekranda önizleme; sunucu aynı sırayı uygular).
  const allocations = useMemo(() => {
    let left = amount ?? 0
    return selectedInvoices.map((i) => {
      const take = Math.min(left, i.remaining)
      left -= take
      return { saleId: i.saleId, amount: Math.round(take * 100) / 100 }
    }).filter((a) => a.amount > 0)
  }, [selectedInvoices, amount])

  const mutation = useMutation({
    mutationFn: () =>
      paymentsApi.collect({
        customerId: customerId!,
        amount: amount!,
        method,
        cashAccountId,
        paymentDate: date,
        description: description.trim() || null,
        wholesaleOrderId: wholesaleOrderId ?? null,
        allocations: allocations.length > 0 ? allocations : null,
      }),
    onSuccess: async (payment) => {
      toast.success(`${payment.payment.paymentNo} tahsilatı kaydedildi: ${formatMoney(payment.payment.amount)}`, {
        description: `Güncel cari bakiye: ${formatMoney(payment.partyBalance)}`,
      })
      await invalidateBusinessData()
      onOpenChange(false)
      onDone?.(payment)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const canSubmit = !!customerId && !!amount && amount > 0 && !mutation.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Tahsilat al</DialogTitle>
          <DialogDescription>Tahsilat kasaya/bankaya girer ve müşterinin cari bakiyesinden düşülür.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSubmit) mutation.mutate()
          }}
        >
          <Field label="Müşteri" required>
            <CustomerPicker
              value={customerId}
              selectedLabel={customerLabel}
              disabled={!!presetCustomer}
              onChange={(c) => {
                setCustomerId(c?.id ?? null)
                setCustomerLabel(c?.displayName ?? null)
                setSelected({})
              }}
            />
          </Field>

          {customerId && (
            <div className="rounded-lg border bg-surface/60 p-3">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="font-medium">Açık belgeler</span>
                <span className="text-muted-foreground tabular">Toplam açık: {formatMoney(openTotal)}</span>
              </div>
              {invoices.isLoading ? (
                <div className="py-3 text-center text-xs text-muted-foreground">Yükleniyor…</div>
              ) : (invoices.data ?? []).length === 0 ? (
                <div className="py-3 text-center text-xs text-muted-foreground">Açık belge yok — tahsilat avans (alacak) olarak kaydedilir.</div>
              ) : (
                <ul className="max-h-44 space-y-1 overflow-y-auto pr-1 scrollbar-thin">
                  {invoices.data!.map((i) => (
                    <li key={i.saleId}>
                      <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1 text-sm hover:bg-muted/60">
                        <Checkbox
                          checked={!!selected[i.saleId]}
                          onCheckedChange={(v) => setSelected((s) => ({ ...s, [i.saleId]: v === true }))}
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {i.saleNo}
                          <span className="ml-1.5 text-xs text-muted-foreground">vade {formatDate(i.dueDate)}</span>
                        </span>
                        {i.daysOverdue ? <span className="text-xs text-danger">{i.daysOverdue} gün gecikti</span> : null}
                        <span className="w-24 text-right tabular">{formatMoney(i.remaining)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[11px] text-muted-foreground">
                Belge seçmezseniz tutar vadesi en eski belgeden başlayarak otomatik dağıtılır.
                {selectedTotal > 0 && (
                  <button type="button" className="ml-1 font-medium text-foreground underline" onClick={() => setAmount(selectedTotal)}>
                    Seçilenlerin toplamını yaz ({formatMoney(selectedTotal)})
                  </button>
                )}
              </p>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tutar" required>
              <NumberInput value={amount} onChange={setAmount} prefix="₺" min={0} autoFocus={!!presetCustomer} />
            </Field>
            <Field label="Yöntem">
              <SelectField value={method} onChange={(v) => setMethod((v ?? 'BankTransfer') as PaymentMethod)} options={methods.map((m) => ({ value: m, label: paymentMethodLabels[m] }))} />
            </Field>
            <Field label="Hesap" hint="Boş bırakılırsa yönteme göre varsayılan hesap">
              <SelectField
                value={cashAccountId ? String(cashAccountId) : null}
                onChange={(v) => setCashAccountId(v ? Number(v) : null)}
                emptyLabel="Varsayılan hesap"
                options={(accounts.data ?? []).filter((a) => a.isActive).map((a) => ({ value: String(a.id), label: a.name }))}
              />
            </Field>
            <Field label="Tarih" hint="Boşsa bugün">
              <DatePicker value={date} onChange={setDate} clearable />
            </Field>
          </div>
          <Field label="Açıklama">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Örn. Eylül faturaları" maxLength={500} />
          </Field>
          {allocations.length > 0 && (
            <p className={cn('text-xs', (amount ?? 0) > selectedTotal ? 'text-warning' : 'text-muted-foreground')}>
              {allocations.length} belgeye {formatMoney(allocations.reduce((s, a) => s + a.amount, 0))} dağıtılacak
              {(amount ?? 0) > selectedTotal && ` · kalan ${formatMoney((amount ?? 0) - selectedTotal)} diğer açık belgelere/avansa`}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={!canSubmit}>
              {mutation.isPending && <Loader2 className="animate-spin" />}
              Tahsilatı kaydet
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

interface SupplierPaymentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  supplierId?: number
  supplierName?: string
  defaultAmount?: number
  onDone?: (payment: PaymentDetail) => void
}

/** Tedarikçiye ödeme: kasadan/bankadan çıkar, tedarikçi carisindeki borcu azaltır. */
export function SupplierPaymentDialog({ open, onOpenChange, supplierId: preset, supplierName, defaultAmount, onDone }: SupplierPaymentDialogProps) {
  const [supplierId, setSupplierId] = useState<number | null>(preset ?? null)
  const [label, setLabel] = useState<string | null>(supplierName ?? null)
  const [balance, setBalance] = useState<number | null>(null)
  const [amount, setAmount] = useState<number | null>(defaultAmount ?? null)
  const [method, setMethod] = useState<PaymentMethod>('BankTransfer')
  const [cashAccountId, setCashAccountId] = useState<number | null>(null)
  const [date, setDate] = useState<string | null>(null)
  const [description, setDescription] = useState('')

  useEffect(() => {
    if (open) {
      setSupplierId(preset ?? null)
      setLabel(supplierName ?? null)
      setBalance(null)
      setAmount(defaultAmount ?? null)
      setMethod('BankTransfer')
      setCashAccountId(null)
      setDate(null)
      setDescription('')
    }
  }, [open, preset, supplierName, defaultAmount])

  const accounts = useQuery({ queryKey: [keys.cash, 'accounts'], queryFn: cashApi.accounts, enabled: open, staleTime: 60_000 })
  const mutation = useMutation({
    mutationFn: () => paymentsApi.paySupplier({ supplierId: supplierId!, amount: amount!, method, cashAccountId, paymentDate: date, description: description.trim() || null }),
    onSuccess: async (payment) => {
      toast.success(`${payment.payment.paymentNo} ödemesi kaydedildi: ${formatMoney(payment.payment.amount)}`, {
        description: `Tedarikçiye kalan borç: ${formatMoney(payment.partyBalance)}`,
      })
      await invalidateBusinessData()
      onOpenChange(false)
      onDone?.(payment)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const canSubmit = !!supplierId && !!amount && amount > 0 && !mutation.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Tedarikçiye ödeme</DialogTitle>
          <DialogDescription>Ödeme seçilen kasa/banka hesabından çıkar ve tedarikçi borcundan düşülür.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSubmit) mutation.mutate()
          }}
        >
          <Field label="Tedarikçi" required hint={balance !== null ? `Güncel borcumuz: ${formatMoney(balance)}` : undefined}>
            <SupplierPicker
              value={supplierId}
              selectedLabel={label}
              disabled={!!preset}
              onChange={(s) => {
                setSupplierId(s?.id ?? null)
                setLabel(s?.companyName ?? null)
                setBalance(s?.balance ?? null)
              }}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tutar" required>
              <NumberInput value={amount} onChange={setAmount} prefix="₺" min={0} />
            </Field>
            <Field label="Yöntem">
              <SelectField value={method} onChange={(v) => setMethod((v ?? 'BankTransfer') as PaymentMethod)} options={methods.map((m) => ({ value: m, label: paymentMethodLabels[m] }))} />
            </Field>
            <Field label="Hesap" hint="Boşsa yönteme göre varsayılan">
              <SelectField
                value={cashAccountId ? String(cashAccountId) : null}
                onChange={(v) => setCashAccountId(v ? Number(v) : null)}
                emptyLabel="Varsayılan hesap"
                options={(accounts.data ?? []).filter((a) => a.isActive).map((a) => ({ value: String(a.id), label: `${a.name} (${formatMoney(a.balance, { whole: true })})` }))}
              />
            </Field>
            <Field label="Tarih" hint="Boşsa bugün">
              <DatePicker value={date} onChange={setDate} clearable />
            </Field>
          </div>
          <Field label="Açıklama">
            <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Örn. MK-2026-00012 faturası" maxLength={500} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={!canSubmit}>
              {mutation.isPending && <Loader2 className="animate-spin" />}
              Ödemeyi kaydet
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
