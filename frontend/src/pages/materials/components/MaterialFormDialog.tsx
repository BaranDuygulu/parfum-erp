import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { SupplierPicker } from '@/components/forms/EntityPicker'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/lib/auth'
import { materialKindLabels, materialTypeLabels, packagingMaterialTypes, rawMaterialTypes, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { materialsApi } from '@/services'
import type { MaterialDetail, MaterialKind, MaterialType, UnitOfMeasure } from '@/types'
import { applyServerErrors } from '@/pages/products/components/form-errors'

const units: UnitOfMeasure[] = ['Kilogram', 'Gram', 'Liter', 'Milliliter', 'Piece']
const unitNames: Record<UnitOfMeasure, string> = {
  Kilogram: 'Kilogram (kg)', Gram: 'Gram (g)', Liter: 'Litre (L)', Milliliter: 'Mililitre (ml)', Piece: 'Adet',
}

/** Türe göre olağan stok birimi (yalnızca yeni kayıtta, kullanıcı birimi değiştirmediyse önerilir). */
const defaultUnitFor: Partial<Record<MaterialType, UnitOfMeasure>> = {
  Essence: 'Kilogram', Alcohol: 'Liter', Fixative: 'Liter', Solvent: 'Liter', Bottle: 'Piece', Cap: 'Piece', Pump: 'Piece', Box: 'Piece',
  Label: 'Piece',
}

const schema = z.object({
  code: z.string().trim().max(40, 'Kod en fazla 40 karakter olabilir.'),
  name: z.string().trim().min(1, 'Malzeme adı zorunludur.').max(200, 'Ad en fazla 200 karakter olabilir.'),
  type: z
    .enum(['Essence', 'Alcohol', 'Fixative', 'Solvent', 'Bottle', 'Cap', 'Pump', 'Box', 'Label', 'Other'])
    .nullable()
    .refine((v) => v !== null, 'Türü seçin.'),
  unit: z.enum(['Piece', 'Milliliter', 'Liter', 'Gram', 'Kilogram']),
  minStock: z
    .number()
    .nullable()
    .refine((v) => v !== null, 'Kritik stok seviyesini girin (yoksa 0).')
    .refine((v) => v === null || v >= 0, 'Kritik stok negatif olamaz.'),
  unitCost: z.number().min(0, 'Birim maliyet negatif olamaz.').nullable(),
  density: z.number().nullable().refine((v) => v === null || v > 0, 'Yoğunluk sıfırdan büyük olmalı.'),
  shelfLifeDays: z
    .number()
    .nullable()
    .refine((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 3650), 'Raf ömrü 1–3650 gün arasında olmalı.'),
  defaultSupplierId: z.number().nullable(),
  description: z.string().trim().max(2000, 'Açıklama en fazla 2000 karakter olabilir.'),
  isActive: z.boolean(),
})
type FormIn = z.input<typeof schema>
type FormOut = z.output<typeof schema>

interface MaterialFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Yeni kayıtta sayfanın türü (hammadde / ambalaj). */
  kind: MaterialKind
  /** Düzenlenecek malzeme; yoksa yeni kayıt. */
  material?: MaterialDetail | null
  onSaved?: (material: MaterialDetail) => void
}

/** Hammadde / ambalaj ekle-düzenle. Kod boş bırakılırsa sunucu sıradaki kodu verir (HM-0036). */
export function MaterialFormDialog(props: MaterialFormDialogProps) {
  const { open, onOpenChange, kind, material } = props
  const effectiveKind = material?.kind ?? kind
  const kindLabel = materialKindLabels[effectiveKind].toLocaleLowerCase('tr-TR')
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{material ? `${material.name} — düzenle` : `Yeni ${kindLabel}`}</DialogTitle>
          <DialogDescription>
            {effectiveKind === 'Raw'
              ? 'Esans, alkol, sabitleyici gibi reçetede tüketilen malzemeler. Stok, satın alma ve üretimle otomatik güncellenir.'
              : 'Şişe, kapak, pompa, kutu ve etiket gibi ambalaj malzemeleri. Stok, satın alma ve üretimle otomatik güncellenir.'}
          </DialogDescription>
        </DialogHeader>
        {/* İçerik yalnızca diyalog açıkken bağlanır; her açılışta form taze değerlerle başlar. */}
        <MaterialForm {...props} />
      </DialogContent>
    </Dialog>
  )
}

function toValues(material: MaterialDetail): FormIn {
  return {
    code: material.code,
    name: material.name,
    type: material.type,
    unit: material.unit,
    minStock: material.minStock,
    unitCost: material.unitCost,
    density: material.density,
    shelfLifeDays: material.shelfLifeDays,
    defaultSupplierId: material.defaultSupplierId,
    description: material.description ?? '',
    isActive: material.isActive,
  }
}

function MaterialForm({ onOpenChange, kind, material, onSaved }: MaterialFormDialogProps) {
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const canPickSupplier = can(P.SuppliersView, P.PurchasingView)
  const effectiveKind = material?.kind ?? kind
  const types = effectiveKind === 'Raw' ? rawMaterialTypes : packagingMaterialTypes
  const [supplierLabel, setSupplierLabel] = useState<string | null>(material?.defaultSupplierName ?? null)
  const [unitTouched, setUnitTouched] = useState(!!material)

  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: material ? toValues(material) : blank(kind),
  })
  const errors = form.formState.errors
  const unit = useWatch({ control: form.control, name: 'unit' })

  const unitLocked = !!material && material.stock !== 0
  const unitLabel = unitLabels[unit]

  const submit = form.handleSubmit(async (v) => {
    try {
      const input = {
        code: v.code || null,
        name: v.name,
        kind: effectiveKind,
        type: v.type,
        unit: v.unit,
        // Maliyet görmeyen kullanıcı null gönderir; sunucu mevcut maliyeti korur.
        unitCost: showCost ? v.unitCost : null,
        minStock: v.minStock ?? 0,
        density: v.density,
        shelfLifeDays: v.shelfLifeDays,
        defaultSupplierId: v.defaultSupplierId,
        description: v.description || null,
        isActive: v.isActive,
      }
      const saved = material ? await materialsApi.update(material.id, input) : await materialsApi.create(input)
      toast.success(material ? `${saved.name} güncellendi.` : `${saved.name} eklendi (${saved.code}).`)
      await invalidateBusinessData()
      onOpenChange(false)
      onSaved?.(saved)
    } catch (e) {
      applyServerErrors(form, e, ['code', 'name', 'type', 'unit', 'minStock', 'unitCost', 'density', 'shelfLifeDays', 'defaultSupplierId', 'description', 'isActive'])
    }
  })

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Malzeme adı" htmlFor="material-name" required error={errors.name?.message} className="sm:col-span-2">
          <Input id="material-name" autoFocus maxLength={200} placeholder={effectiveKind === 'Raw' ? 'örn. Iris Poudre Esansı' : 'örn. Şişe 100 ml (Cam)'} aria-invalid={!!errors.name || undefined} {...form.register('name')} />
        </Field>
        <Field label="Kod" htmlFor="material-code" error={errors.code?.message} hint={material ? undefined : 'Boşsa otomatik verilir'}>
          <Input id="material-code" maxLength={40} className="font-mono uppercase" placeholder="HM-…" {...form.register('code')} />
        </Field>

        <Field label="Tür" htmlFor="material-type" required error={errors.type?.message}>
          <Controller
            control={form.control}
            name="type"
            render={({ field }) => (
              <SelectField
                id="material-type"
                value={field.value}
                placeholder="Seçin"
                onChange={(value) => {
                  field.onChange(value)
                  const suggested = value ? defaultUnitFor[value as MaterialType] : undefined
                  if (!unitTouched && !material && suggested) form.setValue('unit', suggested)
                }}
                options={types.map((t) => ({ value: t, label: materialTypeLabels[t] }))}
              />
            )}
          />
        </Field>
        <Field
          label="Stok birimi"
          htmlFor="material-unit"
          required
          error={errors.unit?.message}
          hint={unitLocked ? 'Stokta miktar varken birim değiştirilemez.' : undefined}
        >
          <Controller
            control={form.control}
            name="unit"
            render={({ field }) => (
              <SelectField
                id="material-unit"
                value={field.value}
                disabled={unitLocked}
                onChange={(value) => {
                  setUnitTouched(true)
                  field.onChange(value ?? field.value)
                }}
                options={units.map((u) => ({ value: u, label: unitNames[u] }))}
              />
            )}
          />
        </Field>
        <Field label="Kritik stok seviyesi" htmlFor="material-min" required error={errors.minStock?.message} hint="Altına düşünce uyarı ve satın alma önerisi">
          <Controller
            control={form.control}
            name="minStock"
            render={({ field }) => (
              <NumberInput id="material-min" value={field.value} onChange={field.onChange} decimals={3} min={0} suffix={unitLabel} invalid={!!errors.minStock} />
            )}
          />
        </Field>

        <Field
          label="Tercih edilen tedarikçi"
          htmlFor="material-supplier"
          error={errors.defaultSupplierId?.message}
          className="sm:col-span-2"
          hint={canPickSupplier ? 'Satın alma önerisi ve yeni siparişte varsayılan gelir.' : 'Tedarikçi listesini görme yetkiniz yok; mevcut seçim korunur.'}
        >
          <Controller
            control={form.control}
            name="defaultSupplierId"
            render={({ field }) => (
              <div className="flex gap-2">
                <SupplierPicker
                  id="material-supplier"
                  value={field.value}
                  selectedLabel={supplierLabel}
                  disabled={!canPickSupplier}
                  placeholder="Seçilmedi"
                  onChange={(s) => {
                    field.onChange(s?.id ?? null)
                    setSupplierLabel(s?.companyName ?? null)
                  }}
                />
                {field.value && canPickSupplier && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      field.onChange(null)
                      setSupplierLabel(null)
                    }}
                  >
                    Temizle
                  </Button>
                )}
              </div>
            )}
          />
        </Field>
        {showCost ? (
          <Field
            label={`Birim maliyet (${unitLabel})`}
            htmlFor="material-cost"
            error={errors.unitCost?.message}
            hint={material ? 'Alışlarla ağırlıklı ortalamaya göre güncellenir; elle değişiklik geçmişe yazılır.' : 'Açılış için; alışlarla otomatik güncellenir.'}
          >
            <Controller
              control={form.control}
              name="unitCost"
              render={({ field }) => (
                <NumberInput id="material-cost" value={field.value} onChange={field.onChange} decimals={4} min={0} prefix="₺" placeholder="Henüz yok" invalid={!!errors.unitCost} />
              )}
            />
          </Field>
        ) : (
          <div className="hidden sm:block" />
        )}

        <Field
          label="Yoğunluk (g/ml)"
          htmlFor="material-density"
          error={errors.density?.message}
          hint="Reçetede ml girilip stokta kg/g tutulan malzemede çevrim için gerekir."
        >
          <Controller
            control={form.control}
            name="density"
            render={({ field }) => (
              <NumberInput id="material-density" value={field.value} onChange={field.onChange} decimals={4} min={0} placeholder="örn. 0,96" invalid={!!errors.density} />
            )}
          />
        </Field>
        <Field label="Raf ömrü" htmlFor="material-shelf" error={errors.shelfLifeDays?.message} hint="Mal kabulde SKT girilmezse bu süre eklenir.">
          <Controller
            control={form.control}
            name="shelfLifeDays"
            render={({ field }) => (
              <NumberInput id="material-shelf" value={field.value} onChange={field.onChange} decimals={0} min={0} suffix="gün" placeholder="Yok" invalid={!!errors.shelfLifeDays} />
            )}
          />
        </Field>
        <Controller
          control={form.control}
          name="isActive"
          render={({ field }) => (
            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-lg border bg-surface/50 px-3 py-2.5 sm:mt-6 sm:self-start">
              <span>
                <span className="block text-sm font-medium">Aktif</span>
                <span className="block text-xs text-muted-foreground">Pasifse yeni reçete ve siparişte seçilemez.</span>
              </span>
              <Switch checked={field.value} onCheckedChange={field.onChange} className="mt-0.5" />
            </label>
          )}
        />

        <Field label="Açıklama / not" htmlFor="material-description" error={errors.description?.message} className="sm:col-span-3">
          <Textarea id="material-description" rows={2} maxLength={2000} placeholder="Saklama koşulu, IFRA notu, tedarik notu…" {...form.register('description')} />
        </Field>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
        <Button type="submit" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
          {material ? 'Kaydet' : `${materialKindLabels[effectiveKind]} ekle`}
        </Button>
      </DialogFooter>
    </form>
  )
}

function blank(kind: MaterialKind): FormIn {
  return {
    code: '',
    name: '',
    type: null,
    unit: kind === 'Raw' ? 'Kilogram' : 'Piece',
    minStock: 0,
    unitCost: null,
    density: null,
    shelfLifeDays: null,
    defaultSupplierId: null,
    description: '',
    isActive: true,
  }
}
