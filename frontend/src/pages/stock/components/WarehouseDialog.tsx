import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ApiError, errorMessage } from '@/lib/api'
import { warehouseTypeLabels } from '@/lib/labels'
import { invalidateBusinessData } from '@/lib/query'
import { warehousesApi } from '@/services'
import type { Warehouse, WarehouseType } from '@/types'

const warehouseTypes = Object.keys(warehouseTypeLabels) as WarehouseType[]

const schema = z.object({
  code: z.string().trim().min(1, 'Depo kodu zorunludur.').max(40, 'Depo kodu en fazla 40 karakter olabilir.'),
  name: z.string().trim().min(1, 'Depo adı zorunludur.').max(200, 'Depo adı en fazla 200 karakter olabilir.'),
  type: z.enum(['Main', 'Store', 'Production'], { error: 'Depo türünü seçin.' }),
  address: z.string().trim().max(500, 'Adres en fazla 500 karakter olabilir.'),
  isActive: z.boolean(),
})

type Values = z.infer<typeof schema>

/** Depo ekle / düzenle. warehouse verilirse düzenleme modudur. */
export function WarehouseDialog({ open, onOpenChange, warehouse, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void; warehouse?: Warehouse | null; onSaved?: (w: Warehouse) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <WarehouseForm
          warehouse={warehouse ?? null}
          onCancel={() => onOpenChange(false)}
          onSaved={(w) => {
            onOpenChange(false)
            onSaved?.(w)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function WarehouseForm({ warehouse, onCancel, onSaved }: { warehouse: Warehouse | null; onCancel: () => void; onSaved: (w: Warehouse) => void }) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      code: warehouse?.code ?? '',
      name: warehouse?.name ?? '',
      type: warehouse?.type ?? 'Main',
      address: warehouse?.address ?? '',
      isActive: warehouse?.isActive ?? true,
    },
  })
  const errors = form.formState.errors

  const submit = form.handleSubmit(async (v) => {
    const input = { code: v.code.toUpperCase(), name: v.name, type: v.type, address: v.address || null, isActive: v.isActive }
    try {
      const saved = warehouse ? await warehousesApi.update(warehouse.id, input) : await warehousesApi.create(input)
      toast.success(warehouse ? `${saved.name} güncellendi.` : `${saved.name} deposu eklendi.`)
      await invalidateBusinessData()
      onSaved(saved)
    } catch (e) {
      if (e instanceof ApiError && e.errors) {
        for (const [field, messages] of Object.entries(e.errors)) {
          if (field === 'code' || field === 'name' || field === 'type' || field === 'address') form.setError(field, { message: messages[0] })
        }
      }
      toast.error(errorMessage(e))
    }
  })

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <DialogHeader>
        <DialogTitle>{warehouse ? 'Depoyu düzenle' : 'Yeni depo'}</DialogTitle>
        <DialogDescription>
          Stok her zaman bir depoda tutulur. Mağaza, ana depo ve üretim alanı ayrı depolar olarak tanımlanır.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-[9rem_1fr]">
        <Field label="Kod" htmlFor="wh-code" required error={errors.code?.message} hint="Örn. MRK">
          <Input id="wh-code" className="uppercase" maxLength={40} autoFocus={!warehouse} {...form.register('code')} />
        </Field>
        <Field label="Depo adı" htmlFor="wh-name" required error={errors.name?.message}>
          <Input id="wh-name" maxLength={200} placeholder="Örn. Merkez Depo" {...form.register('name')} />
        </Field>
      </div>
      <Field label="Tür" htmlFor="wh-type" required error={errors.type?.message}>
        <Controller
          control={form.control}
          name="type"
          render={({ field }) => (
            <SelectField
              id="wh-type"
              value={field.value}
              onChange={(v) => field.onChange(v ?? 'Main')}
              options={warehouseTypes.map((t) => ({ value: t, label: warehouseTypeLabels[t] }))}
            />
          )}
        />
      </Field>
      <Field label="Adres" htmlFor="wh-address" error={errors.address?.message}>
        <Textarea id="wh-address" rows={2} maxLength={500} placeholder="İsteğe bağlı" {...form.register('address')} />
      </Field>
      <Controller
        control={form.control}
        name="isActive"
        render={({ field }) => (
          <label htmlFor="wh-active" className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border bg-surface/50 p-3">
            <span className="space-y-0.5">
              <span className="block text-sm font-medium">Aktif</span>
              <span className="block text-xs text-muted-foreground">
                Pasif depolar satış, üretim ve belge ekranlarında seçilemez. İçinde stok bulunan depo pasife alınamaz.
              </span>
            </span>
            <Switch id="wh-active" checked={field.value} onCheckedChange={field.onChange} />
          </label>
        )}
      />

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Vazgeç
        </Button>
        <Button type="submit" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
          {warehouse ? 'Kaydet' : 'Depoyu ekle'}
        </Button>
      </DialogFooter>
    </form>
  )
}
