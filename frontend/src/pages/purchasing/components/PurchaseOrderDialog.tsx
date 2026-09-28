import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { MaterialPicker, SupplierPicker } from '@/components/forms/EntityPicker'
import { DatePicker, Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney } from '@/lib/format'
import { unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, materialsApi, purchasingApi, suppliersApi, warehousesApi } from '@/services'
import type { PurchaseOrderDetail, PurchaseOrderInput, UnitOfMeasure } from '@/types'
import { applyServerErrors, lineAmounts, sumAmounts, useVatSettings } from './purchasing-utils'

const lineSchema = z.object({
  materialId: z.number().nullable().refine((v) => !!v, 'Malzeme seçin.'),
  materialName: z.string().nullable(),
  unit: z.custom<UnitOfMeasure>().nullable(),
  quantity: z.number().nullable().refine((v) => v !== null && v > 0, 'Miktar sıfırdan büyük olmalı.'),
  unitPrice: z.number().nullable().refine((v) => v !== null && v >= 0, 'Birim fiyat girin.'),
  vatRate: z.number().min(0, 'KDV 0–100 arasında olmalı.').max(100, 'KDV 0–100 arasında olmalı.'),
})

const schema = z.object({
  supplierId: z.number().nullable().refine((v) => !!v, 'Tedarikçi seçin.'),
  supplierName: z.string().nullable(),
  warehouseId: z.number().nullable(),
  expectedDate: z.string().nullable(),
  notes: z.string().max(2000, 'Not en fazla 2000 karakter olabilir.'),
  lines: z.array(lineSchema).min(1, 'En az bir malzeme ekleyin.'),
})

type Values = z.infer<typeof schema>
type LineValues = Values['lines'][number]

const emptyLine = (vatRate: number): LineValues => ({ materialId: null, materialName: null, unit: null, quantity: null, unitPrice: null, vatRate })

interface PurchaseOrderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Düzenlenecek sipariş (yoksa yeni sipariş). */
  order?: PurchaseOrderDetail | null
  /** Yeni siparişte ön seçili tedarikçi. */
  initialSupplierId?: number
  /** Yeni siparişte ön eklenecek malzeme (son alış fiyatıyla). */
  initialMaterialId?: number
  onSaved?: (order: PurchaseOrderDetail) => void
}

/**
 * Satın alma siparişi oluştur / düzenle. Satır fiyatları tedarikçinin son alış fiyatıyla (yoksa malzemenin son alış fiyatıyla)
 * ön doldurulur; toplamlar önizlemedir, nihai tutarı sunucu hesaplar.
 */
export function PurchaseOrderDialog({ open, onOpenChange, order, initialSupplierId, initialMaterialId, onSaved }: PurchaseOrderDialogProps) {
  const { can } = useAuth()
  // Alış fiyatları satın alma belgesinin parçasıdır: satın alma yetkilisi görür (ürün maliyeti/kâr ayrı yetkidir).
  const showCost = can(P.CostsView, P.PurchasingView)
  const vat = useVatSettings()
  const [pending, setPending] = useState<'draft' | 'place' | null>(null)
  const prefilled = useRef(false)

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { supplierId: null, supplierName: null, warehouseId: null, expectedDate: null, notes: '', lines: [] },
  })
  const { fields, append, remove, replace } = useFieldArray({ control: form.control, name: 'lines' })
  const errors = form.formState.errors

  useEffect(() => {
    if (!open) return
    prefilled.current = false
    setPending(null)
    if (order) {
      form.reset({
        supplierId: order.supplierId,
        supplierName: order.supplierName,
        warehouseId: order.warehouseId,
        expectedDate: order.expectedDate,
        notes: order.notes ?? '',
        lines: order.items.map((i) => ({
          materialId: i.materialId, materialName: i.materialName, unit: i.unit, quantity: i.quantity, unitPrice: i.unitPrice, vatRate: i.vatRate,
        })),
      })
    } else {
      form.reset({
        supplierId: initialSupplierId ?? null,
        supplierName: null,
        warehouseId: null,
        expectedDate: null,
        notes: '',
        lines: initialMaterialId ? [] : [emptyLine(vat.defaultRate)],
      })
    }
    // Yalnızca diyalog açıldığında sıfırlanır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, order, initialSupplierId, initialMaterialId])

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
  const initialMaterial = useQuery({
    queryKey: [keys.materials, initialMaterialId],
    queryFn: () => materialsApi.get(initialMaterialId!),
    enabled: open && !order && !!initialMaterialId,
  })

  // Tedarikçinin bu malzemeden son alış fiyatı (maliyet yetkisi yoksa sunucu 0 döner; kullanılmaz).
  const supplierPrices = useMemo(
    () => new Map((showCost ? supplier.data?.materials ?? [] : []).filter((m) => m.lastPrice > 0).map((m) => [m.materialId, m])),
    [supplier.data, showCost],
  )

  // URL'den gelen malzeme: satırı ekle, tedarikçi verilmediyse malzemenin varsayılan tedarikçisini seç.
  useEffect(() => {
    const m = initialMaterial.data
    if (!open || order || prefilled.current || !m || (supplierId && supplier.isLoading)) return
    prefilled.current = true
    if (!form.getValues('supplierId') && m.defaultSupplierId) {
      form.setValue('supplierId', m.defaultSupplierId)
      form.setValue('supplierName', m.defaultSupplierName)
    }
    const price = supplierPrices.get(m.id)?.lastPrice ?? (showCost ? m.lastPurchasePrice : null)
    replace([{ materialId: m.id, materialName: m.name, unit: m.unit, quantity: null, unitPrice: price ?? null, vatRate: vat.defaultRate }])
  }, [initialMaterial.data, open, order, supplierId, supplier.isLoading, supplierPrices, showCost, vat.defaultRate, form, replace])

  // Tedarikçi değişince fiyatı boş satırları tedarikçinin son fiyatıyla doldur (girilmiş fiyatlara dokunma).
  useEffect(() => {
    if (supplierPrices.size === 0) return
    form.getValues('lines').forEach((l, i) => {
      if (l.materialId && l.unitPrice === null) {
        const known = supplierPrices.get(l.materialId)
        if (known) form.setValue(`lines.${i}.unitPrice`, known.lastPrice, { shouldValidate: form.formState.isSubmitted })
      }
    })
  }, [supplierPrices, form])

  const totals = sumAmounts((lines ?? []).map((l) => lineAmounts(l.quantity, l.unitPrice, l.vatRate)))
  const materialCounts = new Map<number, number>()
  ;(lines ?? []).forEach((l) => l.materialId && materialCounts.set(l.materialId, (materialCounts.get(l.materialId) ?? 0) + 1))

  const isEdit = !!order
  const editingOrdered = order?.status === 'Ordered'

  const save = (place: boolean) =>
    form.handleSubmit(async (v) => {
      const input: PurchaseOrderInput = {
        supplierId: v.supplierId!,
        warehouseId: v.warehouseId,
        expectedDate: v.expectedDate,
        notes: v.notes.trim() || null,
        placeOrder: place,
        lines: v.lines.map((l) => ({ materialId: l.materialId!, quantity: l.quantity!, unitPrice: l.unitPrice!, vatRate: l.vatRate })),
      }
      setPending(place ? 'place' : 'draft')
      try {
        const saved = order ? await purchasingApi.update(order.id, input) : await purchasingApi.create(input)
        toast.success(
          place
            ? isEdit && editingOrdered ? `${saved.orderNo} güncellendi.` : `${saved.orderNo} siparişi verildi.`
            : `${saved.orderNo} taslak olarak kaydedildi.`,
          { description: showCost ? `Genel toplam: ${formatMoney(saved.grandTotal)}` : undefined },
        )
        await invalidateBusinessData()
        onOpenChange(false)
        onSaved?.(saved)
      } catch (e) {
        applyServerErrors(form, e)
        toast.error(errorMessage(e))
      } finally {
        setPending(null)
      }
    })()

  const busy = pending !== null

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? `Siparişi düzenle · ${order!.orderNo}` : 'Yeni satın alma siparişi'}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? 'Kalemleri, miktarları ve fiyatları güncelleyin. Teslimat alınmış sipariş düzenlenemez.'
              : 'Tedarikçiyi ve malzemeleri seçin. Taslak kaydedip daha sonra siparişi verebilir ya da hemen verebilirsiniz.'}
          </DialogDescription>
        </DialogHeader>

        {/* Enter tuşu yanlışlıkla sipariş vermesin: kayıt yalnızca alttaki düğmelerle yapılır. */}
        <form className="min-w-0 space-y-5" noValidate onSubmit={(e) => e.preventDefault()}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
            <Field label="Teslim alınacak depo" hint="Boşsa satın alma için tanımlı varsayılan depo">
              <Controller
                control={form.control}
                name="warehouseId"
                render={({ field }) => (
                  <SelectField
                    value={field.value ? String(field.value) : null}
                    onChange={(v) => field.onChange(v ? Number(v) : null)}
                    emptyLabel="Varsayılan depo"
                    options={(warehouses.data ?? []).filter((w) => w.isActive || w.id === field.value).map((w) => ({ value: String(w.id), label: w.name }))}
                  />
                )}
              />
            </Field>
            <Field label="Beklenen teslim tarihi" hint="Geçerse listede “Gecikti” olarak işaretlenir">
              <Controller
                control={form.control}
                name="expectedDate"
                render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable />}
              />
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Kalemler</h3>
              <Button type="button" variant="outline" size="sm" onClick={() => append(emptyLine(vat.defaultRate))}>
                <Plus /> Satır ekle
              </Button>
            </div>

            <div className="hidden grid-cols-[minmax(0,1fr)_132px_140px_92px_116px_36px] gap-2 px-0.5 text-xs font-medium text-muted-foreground md:grid">
              <span>Malzeme</span>
              <span>Miktar</span>
              <span>Birim fiyat (KDV hariç)</span>
              <span>KDV</span>
              <span className="text-right">Tutar</span>
              <span />
            </div>

            <div className="space-y-2.5 md:space-y-2">
              {fields.map((f, index) => {
                const line = lines?.[index]
                const lineErrors = errors.lines?.[index]
                const known = line?.materialId ? supplierPrices.get(line.materialId) : undefined
                const unit = line?.unit ? unitLabels[line.unit] : undefined
                const amount = lineAmounts(line?.quantity, line?.unitPrice, line?.vatRate)
                const duplicate = !!line?.materialId && (materialCounts.get(line.materialId) ?? 0) > 1
                return (
                  <div
                    key={f.id}
                    className="grid gap-3 rounded-lg border bg-card p-3 md:grid-cols-[minmax(0,1fr)_132px_140px_92px_116px_36px] md:items-start md:gap-2 md:rounded-none md:border-0 md:bg-transparent md:p-0"
                  >
                    <div className="min-w-0">
                      <MobileLabel>Malzeme</MobileLabel>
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
                          if (price !== null && price !== undefined) {
                            form.setValue(`lines.${index}.unitPrice`, price, { shouldValidate: form.formState.isSubmitted })
                          }
                        }}
                      />
                      <LineMessage error={lineErrors?.materialId?.message}>
                        {known ? (
                          <>Bu tedarikçiden son alış: <span className="tabular">{formatMoney(known.lastPrice)}</span> · {formatDate(known.lastPurchaseAt)}</>
                        ) : null}
                        {duplicate && <span className="text-warning"> Bu malzeme başka satırda da var.</span>}
                      </LineMessage>
                    </div>

                    <div className="grid grid-cols-2 gap-3 md:contents">
                      <div className="min-w-0">
                        <MobileLabel>Miktar</MobileLabel>
                        <Controller
                          control={form.control}
                          name={`lines.${index}.quantity`}
                          render={({ field }) => (
                            <NumberInput value={field.value} onChange={field.onChange} decimals={3} min={0} suffix={unit} invalid={!!lineErrors?.quantity} />
                          )}
                        />
                        <LineMessage error={lineErrors?.quantity?.message} />
                      </div>
                      <div className="min-w-0">
                        <MobileLabel>Birim fiyat (KDV hariç)</MobileLabel>
                        <Controller
                          control={form.control}
                          name={`lines.${index}.unitPrice`}
                          render={({ field }) => (
                            <NumberInput value={field.value} onChange={field.onChange} decimals={4} min={0} prefix="₺" invalid={!!lineErrors?.unitPrice} />
                          )}
                        />
                        <LineMessage error={lineErrors?.unitPrice?.message} />
                      </div>
                    </div>

                    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-3 md:contents">
                      <div className="min-w-0">
                        <MobileLabel>KDV</MobileLabel>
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
                      </div>
                      <div className="min-w-0 md:text-right">
                        <MobileLabel>Tutar (KDV dahil)</MobileLabel>
                        <div className="flex h-9 items-center font-medium tabular md:justify-end">{formatMoney(amount.total)}</div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-danger"
                        disabled={fields.length === 1}
                        onClick={() => remove(index)}
                        aria-label="Satırı sil"
                        title={fields.length === 1 ? 'En az bir satır olmalı' : 'Satırı sil'}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
            {errors.lines?.message && <p className="text-xs text-danger">{errors.lines.message}</p>}
            {errors.lines?.root?.message && <p className="text-xs text-danger">{errors.lines.root.message}</p>}
          </div>

          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
            <Field label="Not" error={errors.notes?.message} hint="Tedarikçiye iletilecek açıklama ya da iç not">
              <Textarea rows={3} maxLength={2000} placeholder="Örn. teslimatta analiz sertifikası istenecek" {...form.register('notes')} />
            </Field>
            <div className="self-end rounded-lg border bg-surface/60 p-3 text-sm">
              <TotalRow label="Ara toplam (KDV hariç)" value={formatMoney(totals.net)} />
              <TotalRow label="KDV" value={formatMoney(totals.vat)} />
              <div className="my-2 border-t" />
              <TotalRow label="Genel toplam" value={formatMoney(totals.total)} strong />
              <p className="mt-2 text-[11px] text-muted-foreground">Önizlemedir; kayıttan sonra kesin tutarı sistem hesaplar.</p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Vazgeç</Button>
            {(!isEdit || !editingOrdered) && (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void save(false)}>
                {pending === 'draft' && <Loader2 className="animate-spin" />}
                {isEdit ? 'Taslak olarak kaydet' : 'Taslak kaydet'}
              </Button>
            )}
            <Button type="button" disabled={busy} onClick={() => void save(true)}>
              {pending === 'place' && <Loader2 className="animate-spin" />}
              {isEdit && editingOrdered ? 'Değişiklikleri kaydet' : isEdit ? 'Kaydet ve siparişi ver' : 'Siparişi ver'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function MobileLabel({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-xs text-muted-foreground md:hidden">{children}</span>
}

function LineMessage({ error, children }: { error?: string; children?: ReactNode }) {
  if (error) return <p className="mt-1 text-xs text-danger">{error}</p>
  if (!children) return null
  return <p className="mt-1 truncate text-xs text-muted-foreground">{children}</p>
}

function TotalRow({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 py-0.5', strong ? 'text-base font-semibold' : 'text-muted-foreground')}>
      <span>{label}</span>
      <span className={cn('tabular', !strong && 'text-foreground')}>{value}</span>
    </div>
  )
}
