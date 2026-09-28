import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Info, Loader2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { DatePicker, Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatQuantity } from '@/lib/format'
import { unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { keys, purchasingApi, suppliersApi } from '@/services'
import type { PurchaseOrderDetail, PurchaseOrderItem, ReceiptDetail } from '@/types'
import { PriceChange } from './PriceChange'
import { applyServerErrors, isoDaysFromToday, lineAmounts, priceChangePercent, sumAmounts, useVatSettings } from './purchasing-utils'

/** Sunucu kuralı: kalan miktarın en fazla %10 fazlası teslim alınabilir. */
const OVER_RECEIPT = 1.1

function makeSchema(items: PurchaseOrderItem[]) {
  return z
    .object({
      supplierInvoiceNo: z.string().max(60, 'Fatura no en fazla 60 karakter olabilir.'),
      dueDate: z.string().nullable(),
      notes: z.string().max(2000, 'Not en fazla 2000 karakter olabilir.'),
      lines: z.array(
        z.object({
          orderItemId: z.number(),
          quantity: z.number().nullable(),
          unitPrice: z.number().nullable(),
          vatRate: z.number().min(0).max(100),
          lotNo: z.string().max(60, 'Lot no en fazla 60 karakter olabilir.'),
          expiryDate: z.string().nullable(),
        }),
      ),
    })
    .superRefine((v, ctx) => {
      v.lines.forEach((l, i) => {
        const item = items.find((x) => x.id === l.orderItemId)
        const qty = l.quantity ?? 0
        if (qty < 0) ctx.addIssue({ code: 'custom', path: ['lines', i, 'quantity'], message: 'Miktar negatif olamaz.' })
        if (item && qty > item.remainingQuantity * OVER_RECEIPT + 1e-9) {
          ctx.addIssue({
            code: 'custom',
            path: ['lines', i, 'quantity'],
            message: `Kalanın %10 fazlasından çok olamaz (en çok ${formatQuantity(item.remainingQuantity * OVER_RECEIPT, unitLabels[item.unit])}).`,
          })
        }
        if (qty > 0 && l.unitPrice !== null && l.unitPrice < 0) {
          ctx.addIssue({ code: 'custom', path: ['lines', i, 'unitPrice'], message: 'Birim fiyat negatif olamaz.' })
        }
      })
      if (!v.lines.some((l) => (l.quantity ?? 0) > 0)) {
        ctx.addIssue({ code: 'custom', path: ['lines'], message: 'En az bir kalem için gelen miktarı girin.' })
      }
    })
}

type Values = z.infer<ReturnType<typeof makeSchema>>

interface ReceiveDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: PurchaseOrderDetail
  onDone?: (receipt: ReceiptDetail) => void
}

/**
 * Siparişe bağlı mal kabul. Kısmi kabul desteklenir; her satır için lot ve son kullanma tarihi girilir.
 * Birim fiyat siparişten farklıysa fark stok maliyetine ve tedarikçi borcuna yansır.
 */
export function ReceiveDialog({ open, onOpenChange, order, onDone }: ReceiveDialogProps) {
  const { can } = useAuth()
  // Alış fiyatları satın alma belgesinin parçasıdır: satın alma yetkilisi görür (ürün maliyeti/kâr ayrı yetkidir).
  const showCost = can(P.CostsView, P.PurchasingView)
  const vat = useVatSettings()
  const [saving, setSaving] = useState(false)
  const openItems = useMemo(() => order.items.filter((i) => i.remainingQuantity > 0), [order.items])
  const schema = useMemo(() => makeSchema(order.items), [order.items])

  const defaults = (): Values => ({
    supplierInvoiceNo: '',
    dueDate: null,
    notes: '',
    lines: openItems.map((i) => ({
      orderItemId: i.id,
      quantity: i.remainingQuantity,
      unitPrice: showCost ? i.unitPrice : null,
      vatRate: i.vatRate,
      lotNo: '',
      expiryDate: i.shelfLifeDays ? isoDaysFromToday(i.shelfLifeDays) : null,
    })),
  })

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults() })
  const errors = form.formState.errors
  const lines = useWatch({ control: form.control, name: 'lines' })

  useEffect(() => {
    if (open) form.reset(defaults())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order])

  const supplier = useQuery({
    queryKey: [keys.suppliers, order.supplierId],
    queryFn: () => suppliersApi.get(order.supplierId),
    enabled: open,
    staleTime: 60_000,
  })

  const totals = sumAmounts(
    (lines ?? []).map((l) => lineAmounts((l.quantity ?? 0) > 0 ? l.quantity : 0, l.unitPrice, l.vatRate)),
  )
  const receivingCount = (lines ?? []).filter((l) => (l.quantity ?? 0) > 0).length

  const setAll = (mode: 'remaining' | 'zero') => {
    openItems.forEach((item, i) => form.setValue(`lines.${i}.quantity`, mode === 'remaining' ? item.remainingQuantity : 0, { shouldValidate: form.formState.isSubmitted }))
  }

  const submit = form.handleSubmit(async (v) => {
    setSaving(true)
    try {
      // Sıfır miktarlı satırlar da gönderilir (sunucu atlar); böylece hata anahtarları satır sırasıyla eşleşir.
      const receipt = await purchasingApi.receive(order.id, {
        supplierInvoiceNo: v.supplierInvoiceNo.trim() || null,
        dueDate: v.dueDate,
        notes: v.notes.trim() || null,
        lines: v.lines.map((l) => ({
          orderItemId: l.orderItemId,
          quantity: Math.max(0, l.quantity ?? 0),
          // Maliyet yetkisi olmayan kullanıcı fiyatı göremez: fiyat gönderilmez, sipariş fiyatı kullanılır.
          unitPrice: showCost ? l.unitPrice : null,
          vatRate: showCost ? l.vatRate : null,
          lotNo: l.lotNo.trim() || null,
          expiryDate: l.expiryDate,
        })),
      })
      toast.success(`${receipt.receiptNo} mal kabulü kaydedildi.`, {
        description: `${receipt.items.length} kalem stoğa girdi${showCost ? ` · ${formatMoney(receipt.grandTotal)} tedarikçi borcuna yazıldı` : ''}.`,
      })
      await invalidateBusinessData()
      onOpenChange(false)
      onDone?.(receipt)
    } catch (e) {
      applyServerErrors(form, e)
      toast.error(errorMessage(e))
    } finally {
      setSaving(false)
    }
  })

  const termDays = supplier.data?.paymentTermDays

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Mal kabul · {order.orderNo}</DialogTitle>
          <DialogDescription>
            {order.supplierName} · {order.warehouseName} deposuna girer. Gelmeyen kalemin miktarını 0 bırakın; kalan miktar sipariş açık kaldıkça daha sonra
            teslim alınabilir.
          </DialogDescription>
        </DialogHeader>

        {/* Enter tuşu mal kabulü tetiklemesin: kayıt yalnızca düğmeyle. */}
        <form className="min-w-0 space-y-4" noValidate onSubmit={(e) => e.preventDefault()}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tedarikçi fatura no" error={errors.supplierInvoiceNo?.message}>
              <Input maxLength={60} placeholder="Örn. FT2026001234" {...form.register('supplierInvoiceNo')} />
            </Field>
            <Field
              label="Vade tarihi"
              hint={termDays !== undefined ? `Boşsa bugün + ${termDays} gün (tedarikçinin vadesi)` : 'Boşsa tedarikçinin vadesine göre hesaplanır'}
            >
              <Controller control={form.control} name="dueDate" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable />} />
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Gelen kalemler</h3>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setAll('remaining')}>Tümü kalan kadar</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setAll('zero')}>Tümünü sıfırla</Button>
            </div>
          </div>

          {showCost && (
            <Alert>
              <Info />
              <AlertDescription>
                Birim fiyatı faturadaki fiyatla değiştirebilirsiniz. Fark, malzemenin ortalama maliyetine ve son alış fiyatına yansır; tedarikçi borcuna bu
                fiyatla yazılır.
              </AlertDescription>
            </Alert>
          )}

          <div className="space-y-3">
            {openItems.map((item, index) => {
              const line = lines?.[index]
              const lineErrors = errors.lines?.[index]
              const unit = unitLabels[item.unit]
              const change = showCost ? priceChangePercent(item.unitPrice, line?.unitPrice) : null
              const skipped = (line?.quantity ?? 0) <= 0
              return (
                <div key={item.id} className="rounded-lg border bg-card p-3">
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <div className="min-w-0">
                      <div className="font-medium">{item.materialName}</div>
                      <div className="text-xs text-muted-foreground">{item.materialCode}</div>
                    </div>
                    <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground tabular">
                      <span>Sipariş {formatQuantity(item.quantity, unit)}</span>
                      <span>Gelen {formatQuantity(item.receivedQuantity, unit)}</span>
                      <span className="font-medium text-foreground">Kalan {formatQuantity(item.remainingQuantity, unit)}</span>
                    </div>
                  </div>

                  <div className={`mt-3 grid gap-3 sm:grid-cols-2 ${showCost ? 'lg:grid-cols-[1fr_1fr_88px_1fr_1fr]' : 'lg:grid-cols-3'}`}>
                    <Field label="Gelen miktar" error={lineErrors?.quantity?.message}>
                      <Controller
                        control={form.control}
                        name={`lines.${index}.quantity`}
                        render={({ field }) => (
                          <NumberInput value={field.value} onChange={field.onChange} decimals={3} min={0} suffix={unit} invalid={!!lineErrors?.quantity} />
                        )}
                      />
                    </Field>
                    {showCost && (
                      <>
                        <Field
                          label="Birim fiyat (KDV hariç)"
                          error={lineErrors?.unitPrice?.message}
                          hint={change !== null && Math.abs(change) >= 0.05 ? (
                            <span className="inline-flex items-center gap-1">Siparişe göre <PriceChange value={change} /></span>
                          ) : `Sipariş fiyatı ${formatMoney(item.unitPrice)}`}
                        >
                          <Controller
                            control={form.control}
                            name={`lines.${index}.unitPrice`}
                            render={({ field }) => (
                              <NumberInput value={field.value} onChange={field.onChange} decimals={4} min={0} prefix="₺" placeholder="Sipariş fiyatı" />
                            )}
                          />
                        </Field>
                        <Field label="KDV">
                          <Controller
                            control={form.control}
                            name={`lines.${index}.vatRate`}
                            render={({ field }) => (
                              <SelectField
                                value={String(field.value)}
                                onChange={(v) => field.onChange(v === null ? item.vatRate : Number(v))}
                                options={Array.from(new Set([...vat.rates, item.vatRate])).sort((a, b) => a - b).map((r) => ({ value: String(r), label: `%${r}` }))}
                              />
                            )}
                          />
                        </Field>
                      </>
                    )}
                    <Field label="Lot no" error={lineErrors?.lotNo?.message} hint="Boşsa sistem numara verir">
                      <Input maxLength={60} placeholder="Otomatik" disabled={skipped} {...form.register(`lines.${index}.lotNo`)} />
                    </Field>
                    <Field
                      label="Son kullanma"
                      hint={item.shelfLifeDays ? `Raf ömrü ${item.shelfLifeDays} gün` : 'Boşsa SKT’siz'}
                    >
                      <Controller
                        control={form.control}
                        name={`lines.${index}.expiryDate`}
                        render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable disabled={skipped} />}
                      />
                    </Field>
                  </div>
                </div>
              )
            })}
          </div>
          {errors.lines?.message && <p className="text-sm text-danger">{errors.lines.message}</p>}
          {errors.lines?.root?.message && <p className="text-sm text-danger">{errors.lines.root.message}</p>}

          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
            <Field label="Not" error={errors.notes?.message}>
              <Textarea rows={2} maxLength={2000} placeholder="Örn. 2 koli hasarlı geldi, tutanak tutuldu" {...form.register('notes')} />
            </Field>
            {showCost && (
              <div className="self-end rounded-lg border bg-surface/60 p-3 text-sm">
                <div className="flex justify-between text-muted-foreground"><span>Ara toplam</span><span className="text-foreground tabular">{formatMoney(totals.net)}</span></div>
                <div className="flex justify-between text-muted-foreground"><span>KDV</span><span className="text-foreground tabular">{formatMoney(totals.vat)}</span></div>
                <div className="mt-1.5 flex justify-between border-t pt-1.5 font-semibold"><span>Toplam</span><span className="tabular">{formatMoney(totals.total)}</span></div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="button" disabled={saving || receivingCount === 0} onClick={() => void submit()}>
              {saving && <Loader2 className="animate-spin" />}
              {receivingCount > 0 ? `${receivingCount} kalemi teslim al` : 'Teslim al'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
