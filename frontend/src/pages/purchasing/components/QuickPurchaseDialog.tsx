import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { MaterialPicker, SupplierPicker } from '@/components/forms/EntityPicker'
import { DatePicker, Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney } from '@/lib/format'
import { unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { keys, purchasingApi, suppliersApi, warehousesApi } from '@/services'
import type { ReceiptDetail, UnitOfMeasure } from '@/types'
import { applyServerErrors, lineAmounts, sumAmounts, useVatSettings } from './purchasing-utils'

const schema = z.object({
  supplierId: z.number().nullable().refine((v) => !!v, 'Tedarikçi seçin.'),
  supplierName: z.string().nullable(),
  warehouseId: z.number().nullable(),
  supplierInvoiceNo: z.string().max(60, 'Fatura no en fazla 60 karakter olabilir.'),
  dueDate: z.string().nullable(),
  notes: z.string().max(2000, 'Not en fazla 2000 karakter olabilir.'),
  lines: z
    .array(
      z.object({
        materialId: z.number().nullable().refine((v) => !!v, 'Malzeme seçin.'),
        materialName: z.string().nullable(),
        unit: z.custom<UnitOfMeasure>().nullable(),
        quantity: z.number().nullable().refine((v) => v !== null && v > 0, 'Miktar sıfırdan büyük olmalı.'),
        unitPrice: z.number().nullable().refine((v) => v !== null && v >= 0, 'Birim fiyat girin.'),
        vatRate: z.number().min(0).max(100),
        lotNo: z.string().max(60, 'Lot no en fazla 60 karakter olabilir.'),
        expiryDate: z.string().nullable(),
      }),
    )
    .min(1, 'En az bir malzeme ekleyin.'),
})

type Values = z.infer<typeof schema>
type LineValues = Values['lines'][number]

const emptyLine = (vatRate: number): LineValues => ({
  materialId: null, materialName: null, unit: null, quantity: null, unitPrice: null, vatRate, lotNo: '', expiryDate: null,
})

interface QuickPurchaseDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialSupplierId?: number
  initialSupplierName?: string
  onDone?: (receipt: ReceiptDetail) => void
}

/**
 * Siparişsiz hızlı alım: faturayla gelen malzemeyi doğrudan stoğa alır (lot/SKT), maliyeti günceller ve tedarikçi borcuna yazar.
 */
export function QuickPurchaseDialog({ open, onOpenChange, initialSupplierId, initialSupplierName, onDone }: QuickPurchaseDialogProps) {
  const { can } = useAuth()
  // Alış fiyatları satın alma belgesinin parçasıdır: satın alma yetkilisi görür (ürün maliyeti/kâr ayrı yetkidir).
  const showCost = can(P.CostsView, P.PurchasingView)
  const vat = useVatSettings()
  const [saving, setSaving] = useState(false)

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { supplierId: null, supplierName: null, warehouseId: null, supplierInvoiceNo: '', dueDate: null, notes: '', lines: [] },
  })
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' })
  const errors = form.formState.errors

  useEffect(() => {
    if (!open) return
    form.reset({
      supplierId: initialSupplierId ?? null,
      supplierName: initialSupplierName ?? null,
      warehouseId: null,
      supplierInvoiceNo: '',
      dueDate: null,
      notes: '',
      lines: [emptyLine(vat.defaultRate)],
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSupplierId, initialSupplierName])

  const supplierId = useWatch({ control: form.control, name: 'supplierId' })
  const supplierName = useWatch({ control: form.control, name: 'supplierName' })
  const lines = useWatch({ control: form.control, name: 'lines' })

  const warehouses = useQuery({ queryKey: [keys.warehouses], queryFn: warehousesApi.list, enabled: open, staleTime: 5 * 60_000 })
  const supplier = useQuery({
    queryKey: [keys.suppliers, supplierId],
    queryFn: () => suppliersApi.get(supplierId!),
    enabled: open && !!supplierId,
    staleTime: 60_000,
  })
  const supplierPrices = useMemo(
    () => new Map((showCost ? supplier.data?.materials ?? [] : []).filter((m) => m.lastPrice > 0).map((m) => [m.materialId, m])),
    [supplier.data, showCost],
  )

  useEffect(() => {
    if (supplierPrices.size === 0) return
    form.getValues('lines').forEach((l, i) => {
      if (l.materialId && l.unitPrice === null) {
        const known = supplierPrices.get(l.materialId)
        if (known) form.setValue(`lines.${i}.unitPrice`, known.lastPrice)
      }
    })
  }, [supplierPrices, form])

  const totals = sumAmounts((lines ?? []).map((l) => lineAmounts(l.quantity, l.unitPrice, l.vatRate)))

  const submit = form.handleSubmit(async (v) => {
    setSaving(true)
    try {
      const receipt = await purchasingApi.quickPurchase({
        supplierId: v.supplierId!,
        warehouseId: v.warehouseId,
        supplierInvoiceNo: v.supplierInvoiceNo.trim() || null,
        dueDate: v.dueDate,
        notes: v.notes.trim() || null,
        lines: v.lines.map((l) => ({
          materialId: l.materialId!,
          quantity: l.quantity!,
          unitPrice: l.unitPrice!,
          vatRate: l.vatRate,
          lotNo: l.lotNo.trim() || null,
          expiryDate: l.expiryDate,
        })),
      })
      toast.success(`${receipt.receiptNo} alımı kaydedildi.`, {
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
          <DialogTitle>Siparişsiz hızlı alım</DialogTitle>
          <DialogDescription>
            Faturayla gelen malzemeyi sipariş açmadan doğrudan stoğa alın. Stok, malzeme maliyeti ve tedarikçi borcu birlikte güncellenir.
          </DialogDescription>
        </DialogHeader>

        <form className="min-w-0 space-y-4" noValidate onSubmit={(e) => e.preventDefault()}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tedarikçi" required error={errors.supplierId?.message}>
              <SupplierPicker
                value={supplierId}
                selectedLabel={supplierName ?? supplier.data?.companyName ?? null}
                invalid={!!errors.supplierId}
                onChange={(s) => {
                  form.setValue('supplierId', s?.id ?? null, { shouldValidate: form.formState.isSubmitted })
                  form.setValue('supplierName', s?.companyName ?? null)
                }}
              />
            </Field>
            <Field label="Depo" hint="Boşsa satın alma için tanımlı varsayılan depo">
              <Controller
                control={form.control}
                name="warehouseId"
                render={({ field }) => (
                  <SelectField
                    value={field.value ? String(field.value) : null}
                    onChange={(v) => field.onChange(v ? Number(v) : null)}
                    emptyLabel="Varsayılan depo"
                    options={(warehouses.data ?? []).filter((w) => w.isActive).map((w) => ({ value: String(w.id), label: w.name }))}
                  />
                )}
              />
            </Field>
            <Field label="Tedarikçi fatura no" error={errors.supplierInvoiceNo?.message}>
              <Input maxLength={60} placeholder="Örn. FT2026001234" {...form.register('supplierInvoiceNo')} />
            </Field>
            <Field label="Vade tarihi" hint={termDays !== undefined ? `Boşsa bugün + ${termDays} gün (tedarikçinin vadesi)` : 'Boşsa tedarikçinin vadesine göre hesaplanır'}>
              <Controller control={form.control} name="dueDate" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable />} />
            </Field>
          </div>

          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Kalemler</h3>
            <Button type="button" variant="outline" size="sm" onClick={() => append(emptyLine(vat.defaultRate))}>
              <Plus /> Satır ekle
            </Button>
          </div>

          <div className="space-y-3">
            {fields.map((f, index) => {
              const line = lines?.[index]
              const lineErrors = errors.lines?.[index]
              const known = line?.materialId ? supplierPrices.get(line.materialId) : undefined
              const unit = line?.unit ? unitLabels[line.unit] : undefined
              const amount = lineAmounts(line?.quantity, line?.unitPrice, line?.vatRate)
              return (
                <div key={f.id} className="rounded-lg border bg-card p-3">
                  <div className="flex items-start gap-2">
                    <Field className="min-w-0 flex-1" label={`Malzeme ${fields.length > 1 ? index + 1 : ''}`} required error={lineErrors?.materialId?.message}
                      hint={known ? `Bu tedarikçiden son alış: ${formatMoney(known.lastPrice)} · ${formatDate(known.lastPurchaseAt)}` : undefined}
                    >
                      <MaterialPicker
                        value={line?.materialId}
                        selectedLabel={line?.materialName}
                        invalid={!!lineErrors?.materialId}
                        onChange={(m) => {
                          if (!m) return
                          form.setValue(`lines.${index}.materialId`, m.id, { shouldValidate: form.formState.isSubmitted })
                          form.setValue(`lines.${index}.materialName`, m.name)
                          form.setValue(`lines.${index}.unit`, m.unit)
                          const price = supplierPrices.get(m.id)?.lastPrice ?? (showCost ? m.lastPurchasePrice : null)
                          if (price !== null && price !== undefined) form.setValue(`lines.${index}.unitPrice`, price)
                        }}
                      />
                    </Field>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="mt-6 text-muted-foreground hover:text-danger"
                      disabled={fields.length === 1}
                      onClick={() => remove(index)}
                      aria-label="Satırı sil"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_88px_1fr_1fr]">
                    <Field label="Miktar" required error={lineErrors?.quantity?.message}>
                      <Controller
                        control={form.control}
                        name={`lines.${index}.quantity`}
                        render={({ field }) => (
                          <NumberInput value={field.value} onChange={field.onChange} decimals={3} min={0} suffix={unit} invalid={!!lineErrors?.quantity} />
                        )}
                      />
                    </Field>
                    <Field label="Birim fiyat (KDV hariç)" required error={lineErrors?.unitPrice?.message}>
                      <Controller
                        control={form.control}
                        name={`lines.${index}.unitPrice`}
                        render={({ field }) => (
                          <NumberInput value={field.value} onChange={field.onChange} decimals={4} min={0} prefix="₺" invalid={!!lineErrors?.unitPrice} />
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
                            onChange={(v) => field.onChange(v === null ? vat.defaultRate : Number(v))}
                            options={vat.rates.map((r) => ({ value: String(r), label: `%${r}` }))}
                          />
                        )}
                      />
                    </Field>
                    <Field label="Lot no" error={lineErrors?.lotNo?.message} hint="Boşsa sistem numara verir">
                      <Input maxLength={60} placeholder="Otomatik" {...form.register(`lines.${index}.lotNo`)} />
                    </Field>
                    <Field label="Son kullanma" hint="Boşsa raf ömründen hesaplanır">
                      <Controller
                        control={form.control}
                        name={`lines.${index}.expiryDate`}
                        render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable />}
                      />
                    </Field>
                  </div>
                  <div className="mt-2 text-right text-xs text-muted-foreground">
                    Satır toplamı (KDV dahil): <span className="font-medium text-foreground tabular">{formatMoney(amount.total)}</span>
                  </div>
                </div>
              )
            })}
          </div>
          {errors.lines?.message && <p className="text-sm text-danger">{errors.lines.message}</p>}

          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
            <Field label="Not" error={errors.notes?.message}>
              <Textarea rows={2} maxLength={2000} placeholder="Örn. acil üretim ihtiyacı için peşin alım" {...form.register('notes')} />
            </Field>
            <div className="self-end rounded-lg border bg-surface/60 p-3 text-sm">
              <div className="flex justify-between text-muted-foreground"><span>Ara toplam</span><span className="text-foreground tabular">{formatMoney(totals.net)}</span></div>
              <div className="flex justify-between text-muted-foreground"><span>KDV</span><span className="text-foreground tabular">{formatMoney(totals.vat)}</span></div>
              <div className="mt-1.5 flex justify-between border-t pt-1.5 font-semibold"><span>Toplam</span><span className="tabular">{formatMoney(totals.total)}</span></div>
              <p className="mt-1.5 text-[11px] text-muted-foreground">Önizlemedir; kesin tutarı sistem hesaplar.</p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="button" disabled={saving} onClick={() => void submit()}>
              {saving && <Loader2 className="animate-spin" />}
              Stoğa al ve kaydet
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
