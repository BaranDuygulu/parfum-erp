import { AlertTriangle, Banknote, CreditCard, Landmark, Loader2, NotebookPen, Plus, SplitSquareHorizontal, Trash2 } from 'lucide-react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useMemo, useState, type ComponentType } from 'react'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiError, errorMessage } from '@/lib/api'
import { formatMoney, formatNumber } from '@/lib/format'
import { paymentMethodLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { cardPaymentsApi } from '@/services'
import type { CardTransaction, PaymentMethod, PosPaymentInput } from '@/types'
import { cashSuggestions, round2 } from '../pos-math'
import type { CartCustomer } from '../use-pos-cart'

type Mode = 'Cash' | 'Card' | 'BankTransfer' | 'OnAccount' | 'Split'
const splitMethods: PaymentMethod[] = ['Cash', 'Card', 'BankTransfer', 'OnAccount']

const modes: { value: Mode; label: string; icon: ComponentType<{ className?: string }> }[] = [
  { value: 'Cash', label: 'Nakit', icon: Banknote },
  { value: 'Card', label: 'Kart', icon: CreditCard },
  { value: 'BankTransfer', label: 'Havale / EFT', icon: Landmark },
  { value: 'OnAccount', label: 'Açık hesap', icon: NotebookPen },
  { value: 'Split', label: 'Parçalı', icon: SplitSquareHorizontal },
]

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  total: number
  customer: CartCustomer | null
  defaultMethod?: string
  pending: boolean
  error: unknown
  onSubmit: (payments: PosPaymentInput[]) => void
  onPickCustomer: () => void
}

/** Ödeme alma: tek yöntem ya da parçalı ödeme; nakitte para üstü. Kurallar backend PosService ile aynıdır. */
export function PaymentDialog(props: Props) {
  const { open, onOpenChange, customer, pending } = props
  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="max-h-[94svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Ödeme al</DialogTitle>
          <DialogDescription>
            {customer ? `Müşteri: ${customer.name}` : 'Müşterisiz satış'} · Enter ile satışı tamamlayın.
          </DialogDescription>
        </DialogHeader>
        {/* İçerik diyalog kapanınca DOM'dan kalkar; her açılışta form durumu sıfırdan başlar. */}
        <PaymentForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

const cardNotConfirmed = 'Kart çekiminin banka POS cihazında onaylandığını işaretleyin.'

function PaymentForm({ onOpenChange, total, customer, defaultMethod, pending, error, onSubmit, onPickCustomer }: Props) {
  const initialMode: Mode = (['Cash', 'Card', 'BankTransfer'] as string[]).includes(defaultMethod ?? '') ? (defaultMethod as Mode) : 'Cash'
  const [mode, setMode] = useState<Mode>(initialMode)
  const [cashReceived, setCashReceived] = useState<number | null>(total)
  const [reference, setReference] = useState('')
  const [rows, setRows] = useState<PosPaymentInput[]>([])
  const [splitMethod, setSplitMethod] = useState<PaymentMethod>('Card')
  const [splitAmount, setSplitAmount] = useState<number | null>(null)
  // Kart: cihaz programa bağlı değilse kasiyer onayı işaretler; bağlı terminal varsa onaylı işlem kullanılır.
  const [cardConfirmed, setCardConfirmed] = useState(false)
  const [cardTxn, setCardTxn] = useState<CardTransaction | null>(null)
  const terminal = useQuery({ queryKey: ['card-terminal'], queryFn: cardPaymentsApi.terminal, staleTime: 5 * 60_000 })
  const terminalReady = terminal.data?.isConfigured === true
  const [chargeRequestId] = useState(() => crypto.randomUUID())
  const charge = useMutation({
    mutationFn: () => cardPaymentsApi.charge(total, chargeRequestId),
    onSuccess: (t) => setCardTxn(t),
  })
  const cardApproved = cardTxn?.status === 'Approved' && cardTxn.amount === round2(total)

  const splitPaid = round2(rows.reduce((s, r) => s + r.amount, 0))
  const splitRemaining = round2(Math.max(0, total - splitPaid))

  const evaluation = useMemo(() => {
    let payments: PosPaymentInput[] = []
    let problem: string | null = null
    let change = 0
    const ref = reference.trim() || null

    if (mode === 'Cash') {
      const received = cashReceived ?? 0
      payments = [{ method: 'Cash', amount: received }]
      if (received < total) problem = `Eksik: ${formatMoney(total - received)}`
      change = round2(Math.max(0, received - total))
    } else if (mode === 'Card') {
      payments = cardApproved
        ? [{ method: 'Card', amount: total, reference: cardTxn?.authCode ?? ref, cardTransactionId: cardTxn?.id }]
        : [{ method: 'Card', amount: total, reference: ref, cardConfirmed }]
      if (!cardApproved && !cardConfirmed) problem = cardNotConfirmed
    } else if (mode === 'BankTransfer') {
      payments = [{ method: mode, amount: total, reference: ref }]
    } else if (mode === 'OnAccount') {
      payments = [{ method: 'OnAccount', amount: total }]
      if (!customer) problem = 'Açık hesap satış için müşteri seçilmelidir.'
    } else {
      payments = rows.map((r) => (r.method === 'Card' ? { ...r, cardConfirmed } : r))
      const cash = rows.filter((r) => r.method === 'Cash').reduce((s, r) => s + r.amount, 0)
      const nonCash = round2(splitPaid - cash)
      change = round2(Math.max(0, splitPaid - total))
      if (rows.length === 0) problem = 'Ödeme satırı ekleyin.'
      else if (splitPaid < total) problem = `Kalan: ${formatMoney(total - splitPaid)}`
      else if (nonCash > total) problem = 'Kart, havale ve açık hesap toplamı satış tutarını aşamaz.'
      else if (change > cash) problem = 'Para üstü yalnızca nakitten verilebilir.'
      if (!problem && rows.some((r) => r.method === 'OnAccount') && !customer) problem = 'Açık hesap için müşteri seçilmelidir.'
      if (!problem && rows.some((r) => r.method === 'Card') && !cardConfirmed) problem = cardNotConfirmed
    }
    return { payments, problem, change }
  }, [mode, cashReceived, reference, rows, total, customer, splitPaid, cardApproved, cardConfirmed, cardTxn])

  const canSubmit = !evaluation.problem && !pending && total >= 0
  const submit = () => {
    if (canSubmit) onSubmit(evaluation.payments.filter((p) => p.amount > 0 || evaluation.payments.length === 1))
  }

  const addSplitRow = () => {
    const amount = splitAmount ?? splitRemaining
    if (!amount || amount <= 0) return
    setRows((r) => [...r, { method: splitMethod, amount: round2(amount), reference: reference.trim() || null }])
    setSplitAmount(null)
  }

  const shortages = error instanceof ApiError ? error.shortages : undefined

  return (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (mode === 'Split' && splitRemaining > 0 && (splitAmount ?? splitRemaining) > 0 && evaluation.problem) addSplitRow()
            else submit()
          }}
        >
          <div className="rounded-xl bg-surface px-4 py-3 text-center">
            <div className="text-xs text-muted-foreground">Ödenecek tutar</div>
            <div className="font-brand text-4xl font-semibold tracking-tight tabular">{formatMoney(total)}</div>
          </div>

          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {modes.map((m) => {
              const disabled = m.value === 'OnAccount' && !customer
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => (disabled ? onPickCustomer() : setMode(m.value))}
                  title={disabled ? 'Açık hesap için önce müşteri seçin' : undefined}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors',
                    mode === m.value ? 'border-foreground bg-foreground text-background' : 'bg-card hover:border-foreground/30',
                    disabled && 'text-muted-foreground',
                  )}
                >
                  <m.icon className="size-4" />
                  {m.label}
                </button>
              )
            })}
          </div>

          {mode === 'Cash' && (
            <div className="space-y-3">
              <Field label="Alınan nakit">
                <NumberInput value={cashReceived} onChange={setCashReceived} prefix="₺" min={0} autoFocus onEnter={submit} />
              </Field>
              <div className="flex flex-wrap gap-2">
                {cashSuggestions(total).map((v) => (
                  <Button key={v} type="button" size="sm" variant={cashReceived === v ? 'default' : 'outline'} onClick={() => setCashReceived(v)}>
                    {v === round2(total) ? 'Tam tutar' : formatMoney(v, { whole: true })}
                  </Button>
                ))}
              </div>
              <div className={cn('flex items-center justify-between rounded-lg border px-4 py-3', evaluation.change > 0 && 'border-success/30 bg-success-soft')}>
                <span className="text-sm font-medium">Para üstü</span>
                <span className="text-2xl font-semibold tabular">{formatMoney(evaluation.change)}</span>
              </div>
            </div>
          )}

          {mode === 'Card' && (
            <div className="space-y-3">
              {terminalReady && (
                <div className="space-y-2 rounded-lg border px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">{terminal.data?.name}</span>
                    <Button type="button" size="sm" onClick={() => charge.mutate()} disabled={charge.isPending || cardApproved}>
                      {charge.isPending && <Loader2 className="animate-spin" />}
                      {cardApproved ? 'Onaylandı' : 'Terminalden çek'}
                    </Button>
                  </div>
                  {cardTxn && (
                    <p className={cn('text-sm', cardApproved ? 'text-success' : 'text-destructive')}>
                      {cardTxn.statusLabel}
                      {cardTxn.authCode ? ` · Onay no ${cardTxn.authCode}` : ''}
                      {cardTxn.message ? ` · ${cardTxn.message}` : ''}
                    </p>
                  )}
                  {charge.error != null && <p className="text-sm text-destructive">{errorMessage(charge.error)}</p>}
                </div>
              )}
              {!cardApproved && (
                <>
                  <CardConfirmBox checked={cardConfirmed} onChange={setCardConfirmed} manualFallback={terminalReady} />
                  <Field label="Slip / provizyon no (isteğe bağlı)">
                    <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} />
                  </Field>
                </>
              )}
            </div>
          )}

          {mode === 'BankTransfer' && (
            <Field label="Havale referansı (isteğe bağlı)">
              <Input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} autoFocus />
            </Field>
          )}

          {mode === 'OnAccount' && customer && (
            <div className="space-y-1 rounded-lg border px-4 py-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Mevcut bakiye</span><span className="tabular">{formatMoney(customer.balance ?? 0)}</span></div>
              <div className="flex justify-between font-medium"><span>Satış sonrası borç</span><span className="tabular">{formatMoney((customer.balance ?? 0) + total)}</span></div>
              <p className="pt-1 text-xs text-muted-foreground">Tutar müşterinin carisine borç yazılır; vade müşterinin ödeme vadesine göre belirlenir.</p>
            </div>
          )}

          {mode === 'Split' && (
            <div className="space-y-3">
              {rows.length > 0 && (
                <ul className="divide-y rounded-lg border">
                  {rows.map((r, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                      <span>{paymentMethodLabels[r.method]}</span>
                      <span className="ml-auto tabular">{formatMoney(r.amount)}</span>
                      <Button type="button" variant="ghost" size="icon-sm" aria-label="Satırı sil" onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <Field label="Yöntem">
                  <SelectField
                    value={splitMethod}
                    onChange={(v) => setSplitMethod((v ?? 'Card') as PaymentMethod)}
                    options={splitMethods.map((m) => ({ value: m, label: paymentMethodLabels[m] }))}
                  />
                </Field>
                <Field label="Tutar">
                  <NumberInput value={splitAmount ?? splitRemaining} onChange={setSplitAmount} prefix="₺" min={0} autoFocus onEnter={addSplitRow} />
                </Field>
                <Button type="button" variant="outline" onClick={addSplitRow} aria-label="Ödeme ekle"><Plus /></Button>
              </div>
              {rows.some((r) => r.method === 'Card') && (
                <CardConfirmBox checked={cardConfirmed} onChange={setCardConfirmed} manualFallback={false} />
              )}
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">Alınan {formatMoney(splitPaid)}</span>
                {splitRemaining > 0 ? (
                  <span className="font-medium text-warning">Kalan {formatMoney(splitRemaining)}</span>
                ) : evaluation.change > 0 ? (
                  <span className="font-medium text-success">Para üstü {formatMoney(evaluation.change)}</span>
                ) : (
                  <span className="font-medium text-success">Tamamlandı</span>
                )}
              </div>
            </div>
          )}

          {evaluation.problem && mode !== 'Split' && <p className="text-sm text-warning">{evaluation.problem}</p>}
          {evaluation.problem && mode === 'Split' && rows.length > 0 && splitRemaining === 0 && <p className="text-sm text-warning">{evaluation.problem}</p>}

          {error != null && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle>Satış tamamlanamadı</AlertTitle>
              <AlertDescription>
                <p>{errorMessage(error)}</p>
                {shortages && shortages.length > 0 && (
                  <ul className="mt-1 list-disc pl-4">
                    {shortages.map((s) => (
                      <li key={s.itemName}>
                        {s.itemName}: gereken {formatNumber(s.required)}, mevcut {formatNumber(s.available)} {s.unit}
                      </li>
                    ))}
                  </ul>
                )}
              </AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Sepete dön</Button>
            <Button type="submit" size="lg" disabled={!canSubmit} className="sm:min-w-44">
              {pending && <Loader2 className="animate-spin" />}
              Satışı tamamla
            </Button>
          </DialogFooter>
        </form>
  )
}

/** Banka POS cihazı programa bağlı değilken: çekimin cihazda onaylandığını kasiyer işaretler (onaysız kart satışı tamamlanmaz). */
function CardConfirmBox({ checked, onChange, manualFallback }: { checked: boolean; onChange: (v: boolean) => void; manualFallback: boolean }) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 transition-colors',
        checked ? 'border-success/40 bg-success-soft' : 'border-warning/40 bg-warning-soft',
      )}
    >
      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => onChange(v === true)} autoFocus={!manualFallback} />
      <span className="text-sm">
        <span className="font-medium">{manualFallback ? 'Terminal yerine cihazdan elle çektim' : 'Kart çekimi banka POS cihazında onaylandı'}</span>
        <span className="block text-xs text-muted-foreground">
          Banka POS cihazı programa bağlı değil. Önce cihazdan çekimi yapın, slip "onaylandı" çıktıktan sonra işaretleyin.
        </span>
      </span>
    </label>
  )
}
