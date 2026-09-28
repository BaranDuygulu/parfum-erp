import { useMutation, useQuery } from '@tanstack/react-query'
import { CheckCircle2, Loader2, PackageCheck, PackageX, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { ErrorState } from '@/components/data/states'
import { Field, NumberInput } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ApiError, errorMessage } from '@/lib/api'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { channelLabels, returnConditionLabels } from '@/lib/labels'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, returnsApi, salesApi } from '@/services'
import type { PaymentMethod, ReturnCondition, ReturnDetail, SaleDetail } from '@/types'
import { omitKeys, refundMethodLabel, round2 } from './list-params'
import { allowedRefundMethods, returnableQuantity } from './return-rules'

interface LineState {
  selected: boolean
  quantity: number | null
  condition: ReturnCondition
}

const quickReasons = ['Yanlış boyut alındı', 'Ürün hasarlı / kusurlu', 'Müşteri beğenmedi', 'Hediye değişimi', 'Yanlış ürün gönderildi']

interface ReturnDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  saleId: number | null
  onDone?: (result: ReturnDetail) => void
}

/**
 * İade al: satır seçimi + adet (≤ iade edilebilir kalan) + durum (sağlam stoğa döner / hasarlı girmez) + iade şekli + neden.
 * Tutarları sunucu hesaplar; ekrandaki tutar satır toplamından orantılı tahmindir. Başarıda iade belgesi gösterilir.
 */
export function ReturnDialog({ open, onOpenChange, saleId, onDone }: ReturnDialogProps) {
  const sale = useQuery({
    queryKey: [keys.sales, 'detail', saleId],
    queryFn: () => salesApi.get(saleId!),
    enabled: open && !!saleId,
  })
  const [result, setResult] = useState<ReturnDetail | null>(null)
  // Diyalog her açılışta forma döner (önceki iadenin sonuç ekranı kalmasın).
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setResult(null)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        {result ? (
          <ReturnResult result={result} onClose={() => onOpenChange(false)} />
        ) : sale.isError ? (
          <>
            <DialogHeader className="pr-8">
              <DialogTitle>İade al</DialogTitle>
              <DialogDescription className="sr-only">Satış bilgisi yüklenemedi.</DialogDescription>
            </DialogHeader>
            <ErrorState message={errorMessage(sale.error)} onRetry={() => void sale.refetch()} />
          </>
        ) : !sale.data ? (
          <>
            <DialogHeader className="pr-8">
              <DialogTitle>İade al</DialogTitle>
              <DialogDescription>Satış belgesi yükleniyor…</DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-10 w-2/3" />
            </div>
          </>
        ) : (
          <ReturnForm
            key={sale.data.id}
            sale={sale.data}
            onCancel={() => onOpenChange(false)}
            onDone={(r) => {
              setResult(r)
              onDone?.(r)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ReturnForm({ sale, onCancel, onDone }: { sale: SaleDetail; onCancel: () => void; onDone: (r: ReturnDetail) => void }) {
  const methods = allowedRefundMethods(sale)
  const firstPayment = sale.payments[0]?.method
  const [lines, setLines] = useState<Record<number, LineState>>(() =>
    Object.fromEntries(sale.items.map((i) => [i.id, { selected: false, quantity: 1, condition: 'Resellable' as ReturnCondition }])),
  )
  const [refundMethod, setRefundMethod] = useState<PaymentMethod | null>(
    firstPayment && methods.includes(firstPayment) ? firstPayment : methods[0] ?? null,
  )
  const [reason, setReason] = useState('')
  const [notes, setNotes] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const returnable = sale.items.filter((i) => returnableQuantity(i) > 0)
  const blocked = sale.status === 'Cancelled' || sale.status === 'Returned' || returnable.length === 0

  const selected = sale.items.filter((i) => lines[i.id]?.selected)
  const estimate = selected.reduce((sum, i) => {
    const qty = lines[i.id]?.quantity ?? 0
    return sum + (i.quantity > 0 ? round2((i.lineTotal * qty) / i.quantity) : 0)
  }, 0)

  const update = (id: number, patch: Partial<LineState>) => {
    setLines((prev) => ({ ...prev, [id]: { ...prev[id]!, ...patch } }))
    setErrors((e) => omitKeys(e, `line-${id}`, 'lines'))
  }

  const validate = () => {
    const next: Record<string, string> = {}
    if (selected.length === 0) next.lines = 'İade edilecek en az bir ürün seçin.'
    for (const item of selected) {
      const qty = lines[item.id]?.quantity
      const max = returnableQuantity(item)
      if (!qty || qty <= 0) next[`line-${item.id}`] = 'Adet sıfırdan büyük olmalı.'
      else if (!Number.isInteger(qty)) next[`line-${item.id}`] = 'Adet tam sayı olmalı.'
      else if (qty > max) next[`line-${item.id}`] = `En fazla ${formatNumber(max)} adet iade alınabilir.`
    }
    if (!refundMethod) next.refundMethod = 'İade şeklini seçin.'
    if (!reason.trim()) next.reason = 'İade nedeni zorunludur.'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const mutation = useMutation({
    mutationFn: () =>
      returnsApi.create({
        saleId: sale.id,
        lines: selected.map((i) => ({ saleItemId: i.id, quantity: lines[i.id]!.quantity!, condition: lines[i.id]!.condition })),
        refundMethod: refundMethod!,
        reason: reason.trim(),
        notes: notes.trim() || null,
      }),
    onSuccess: async (ret) => {
      toast.success(`${ret.returnNo} iadesi alındı: ${formatMoney(ret.grandTotal)}`)
      await invalidateBusinessData()
      onDone(ret)
    },
    onError: (e) => {
      if (e instanceof ApiError && e.errors) {
        const next: Record<string, string> = {}
        for (const [key, messages] of Object.entries(e.errors)) {
          const m = /^lines\[(\d+)\]/.exec(key)
          const item = m ? selected[Number(m[1])] : undefined
          if (item) next[`line-${item.id}`] = messages[0] ?? ''
          else if (key === 'reason') next.reason = messages[0] ?? ''
          else if (key === 'lines') next.lines = messages[0] ?? ''
        }
        setErrors(next)
      }
      toast.error(errorMessage(e))
    },
  })

  const submit = () => {
    if (mutation.isPending || blocked) return
    if (validate()) mutation.mutate()
  }

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <DialogHeader className="pr-8">
        <DialogTitle className="flex items-center gap-2">
          <RotateCcw className="size-4 text-muted-foreground" /> İade al · {sale.saleNo}
        </DialogTitle>
        <DialogDescription>
          {channelLabels[sale.channel]} satış · {formatDateTime(sale.saleDate)} · {sale.customerName} · {formatMoney(sale.grandTotal)}
        </DialogDescription>
      </DialogHeader>

      {blocked ? (
        <Alert>
          <AlertTitle>Bu satıştan iade alınamaz.</AlertTitle>
          <AlertDescription>
            {sale.status === 'Cancelled' ? 'Satış iptal edilmiş.' : 'Satıştaki tüm ürünler daha önce iade alınmış.'}
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium">İade edilecek ürünler</span>
              {errors.lines && <span className="text-xs text-danger">{errors.lines}</span>}
            </div>
            <ul className="divide-y rounded-lg border">
              {sale.items.map((item) => {
                const max = returnableQuantity(item)
                const state = lines[item.id]!
                const lineEstimate = state.selected && state.quantity && item.quantity > 0 ? round2((item.lineTotal * state.quantity) / item.quantity) : null
                const error = errors[`line-${item.id}`]
                return (
                  <li key={item.id} className={cn('p-3', max === 0 && 'opacity-55')}>
                    <label className="flex cursor-pointer items-start gap-3">
                      <Checkbox
                        className="mt-0.5"
                        disabled={max === 0}
                        checked={state.selected}
                        onCheckedChange={(v) => update(item.id, { selected: v === true, quantity: state.quantity ?? 1 })}
                        aria-label={`${item.productName} iade et`}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">
                          {item.productName}
                          {item.isGift && <span className="ml-1.5 text-xs font-normal text-gold">Hediye</span>}
                        </span>
                        <span className="block text-xs text-muted-foreground tabular">
                          {item.sku} · satılan {formatNumber(item.quantity)} · {formatMoney(item.lineTotal)}
                          {item.returnedQuantity > 0 && ` · daha önce iade ${formatNumber(item.returnedQuantity)}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-muted-foreground tabular">
                        {max === 0 ? 'Tamamı iade edildi' : <>iade edilebilir<span className="block text-sm font-medium text-foreground">{formatNumber(max)} adet</span></>}
                      </span>
                    </label>
                    {state.selected && (
                      <div className="mt-3 flex flex-col gap-3 pl-7 sm:flex-row sm:items-end">
                        <Field label="Adet" error={error} className="sm:w-28">
                          <NumberInput
                            value={state.quantity}
                            decimals={0}
                            min={0}
                            invalid={!!error}
                            onChange={(v) => update(item.id, { quantity: v })}
                          />
                        </Field>
                        <Field label="Ürünün durumu" className="min-w-0 flex-1">
                          <ToggleGroup
                            type="single"
                            variant="outline"
                            size="sm"
                            value={state.condition}
                            onValueChange={(v) => v && update(item.id, { condition: v as ReturnCondition })}
                            className="w-full"
                          >
                            <ToggleGroupItem value="Resellable" className="flex-1 gap-1.5 data-[state=on]:bg-success-soft data-[state=on]:text-success">
                              <PackageCheck className="size-3.5" /> Sağlam
                            </ToggleGroupItem>
                            <ToggleGroupItem value="Damaged" className="flex-1 gap-1.5 data-[state=on]:bg-danger-soft data-[state=on]:text-danger">
                              <PackageX className="size-3.5" /> Hasarlı
                            </ToggleGroupItem>
                          </ToggleGroup>
                        </Field>
                        <div className="text-right text-sm sm:w-28 sm:pb-2">
                          <span className="block text-xs text-muted-foreground">Tahmini tutar</span>
                          <span className="font-medium tabular">{formatMoney(lineEstimate)}</span>
                        </div>
                      </div>
                    )}
                    {state.selected && (
                      <p className="mt-1.5 pl-7 text-[11px] text-muted-foreground">{returnConditionLabels[state.condition]}</p>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>

          <Field label="İade şekli" required error={errors.refundMethod}>
            {methods.length === 0 ? (
              <p className="text-sm text-danger">Bu satış için iade şekli bulunamadı (ödenmemiş bakiye var ve satışta müşteri yok).</p>
            ) : (
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={refundMethod ?? ''}
                onValueChange={(v) => v && setRefundMethod(v as PaymentMethod)}
                className="flex w-full flex-wrap justify-start"
              >
                {methods.map((m) => (
                  <ToggleGroupItem key={m} value={m} className="px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
                    {refundMethodLabel(m)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
          </Field>
          {sale.remainingAmount > 0 ? (
            <p className="-mt-3 text-xs text-muted-foreground">
              Satışın {formatMoney(sale.remainingAmount)} ödenmemiş bakiyesi var; iade tutarı müşterinin borcundan düşülür (cari alacak dekontu).
            </p>
          ) : refundMethod === 'OnAccount' ? (
            <p className="-mt-3 text-xs text-muted-foreground">Tutar para olarak ödenmez; müşterinin carisine alacak yazılır ve açık borçlarına mahsup edilir.</p>
          ) : refundMethod ? (
            <p className="-mt-3 text-xs text-muted-foreground">Tutar {refundMethodLabel(refundMethod).toLocaleLowerCase('tr-TR')} ile müşteriye geri ödenir; kasadan/hesaptan çıkış yazılır.</p>
          ) : null}

          <Field label="İade nedeni" required error={errors.reason}>
            <Input
              value={reason}
              maxLength={500}
              aria-invalid={!!errors.reason || undefined}
              placeholder="Örn. Yanlış boyut alındı"
              onChange={(e) => {
                setReason(e.target.value)
                if (errors.reason) setErrors((e) => omitKeys(e, 'reason'))
              }}
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {quickReasons.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setReason(r)
                    setErrors((e) => omitKeys(e, 'reason'))
                  }}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground',
                    reason === r && 'border-foreground/40 bg-muted text-foreground',
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Not">
            <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={1000} placeholder="İsteğe bağlı" />
          </Field>
        </>
      )}

      <DialogFooter className="flex-col sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm">
          {!blocked && (
            <>
              <span className="text-muted-foreground">Tahmini iade: </span>
              <span className="font-semibold tabular">{formatMoney(estimate)}</span>
            </>
          )}
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onCancel}>Vazgeç</Button>
          {!blocked && (
            <Button type="submit" disabled={mutation.isPending || methods.length === 0}>
              {mutation.isPending && <Loader2 className="animate-spin" />}
              İadeyi kaydet
            </Button>
          )}
        </div>
      </DialogFooter>
    </form>
  )
}

function ReturnResult({ result, onClose }: { result: ReturnDetail; onClose: () => void }) {
  return (
    <div className="space-y-5">
      <DialogHeader className="pr-8">
        <DialogTitle className="flex items-center gap-2">
          <CheckCircle2 className="size-5 text-success" /> İade belgesi oluşturuldu
        </DialogTitle>
        <DialogDescription>
          {result.returnNo} · {formatDateTime(result.returnDate)} · Satış {result.saleNo}
        </DialogDescription>
      </DialogHeader>

      <ul className="divide-y rounded-lg border">
        {result.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 px-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{i.productName}</span>
              <span className="text-xs text-muted-foreground tabular">{formatNumber(i.quantity)} adet</span>
            </span>
            <StatusBadge tone={i.condition === 'Resellable' ? 'success' : 'danger'}>{i.condition === 'Resellable' ? 'Stoğa alındı' : 'Hasarlı'}</StatusBadge>
            <span className="w-24 text-right text-sm font-medium tabular">{formatMoney(i.lineTotal)}</span>
          </li>
        ))}
      </ul>

      <dl className="space-y-1.5 rounded-lg bg-surface/70 p-3 text-sm">
        <div className="flex justify-between"><dt className="text-muted-foreground">KDV hariç</dt><dd className="tabular">{formatMoney(result.netTotal)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">KDV</dt><dd className="tabular">{formatMoney(result.vatTotal)}</dd></div>
        <div className="flex justify-between border-t pt-1.5 font-semibold"><dt>İade tutarı</dt><dd className="tabular">{formatMoney(result.grandTotal)}</dd></div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">İade şekli</dt>
          <dd>{refundMethodLabel(result.refundMethod)}{result.cashAccountName && <span className="text-muted-foreground"> · {result.cashAccountName}</span>}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted-foreground">
        {result.refundMethod === 'OnAccount'
          ? 'Tutar müşterinin carisine alacak olarak işlendi ve açık borçlarına mahsup edildi.'
          : 'Kasa/hesaptan iade ödemesi çıkışı yazıldı.'}{' '}
        Sağlam ürünler satıldıkları lota geri alındı; hasarlılar stoğa girmedi.
      </p>

      <DialogFooter>
        <Button variant="outline" asChild>
          <Link to={`/returns?returnId=${result.id}`} onClick={onClose}>İadeler listesinde aç</Link>
        </Button>
        <Button onClick={onClose}>Kapat</Button>
      </DialogFooter>
    </div>
  )
}
