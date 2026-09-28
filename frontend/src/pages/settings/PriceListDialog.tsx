import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { Controller, useForm, type Control } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ApiError, errorMessage } from '@/lib/api'
import { priceListTypeLabels } from '@/lib/labels'
import { invalidateBusinessData } from '@/lib/query'
import { pricingApi } from '@/services'
import type { PriceList, PriceListType } from '@/types'

const schema = z.object({
  name: z.string().trim().min(1, 'Liste adı zorunludur.').max(200, 'En fazla 200 karakter.'),
  type: z.enum(['Retail', 'Wholesale']),
  pricesIncludeVat: z.boolean(),
  isDefault: z.boolean(),
  isActive: z.boolean(),
  description: z.string().trim().max(1000, 'En fazla 1000 karakter.'),
})
type Values = z.infer<typeof schema>

/** Fiyat listesi ekle / düzenle. `list` null ise yeni liste. */
export function PriceListDialog({ open, list, onOpenChange, onSaved }: {
  open: boolean
  list: PriceList | null
  onOpenChange: (open: boolean) => void
  onSaved?: (list: PriceList) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        {open && <PriceListForm key={list?.id ?? 'new'} list={list} onClose={() => onOpenChange(false)} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  )
}

function PriceListForm({ list, onClose, onSaved }: { list: PriceList | null; onClose: () => void; onSaved?: (list: PriceList) => void }) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: list
      ? { name: list.name, type: list.type, pricesIncludeVat: list.pricesIncludeVat, isDefault: list.isDefault, isActive: list.isActive, description: list.description ?? '' }
      : { name: '', type: 'Wholesale', pricesIncludeVat: false, isDefault: false, isActive: true, description: '' },
  })
  const errors = form.formState.errors

  const submit = form.handleSubmit(async (v) => {
    const input = { ...v, name: v.name.trim(), description: v.description.trim() || null }
    try {
      const saved = list ? await pricingApi.update(list.id, input) : await pricingApi.create(input)
      toast.success(list ? 'Fiyat listesi güncellendi.' : `${saved.name} oluşturuldu.`)
      await invalidateBusinessData()
      onSaved?.(saved)
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.errors?.name) form.setError('name', { message: e.errors.name[0] })
      toast.error(errorMessage(e))
    }
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>{list ? 'Fiyat listesini düzenle' : 'Yeni fiyat listesi'}</DialogTitle>
        <DialogDescription>
          Toptan listeler miktar kademeli fiyatlar içerir; müşteriye atanan liste, sipariş ve satışta fiyatı belirler.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
          <Field label="Liste adı" htmlFor="pl-name" error={errors.name?.message} required>
            <Input id="pl-name" placeholder="Örn. Toptan Bayi 2027" {...form.register('name')} />
          </Field>
          <Field label="Tür">
            <Controller
              control={form.control}
              name="type"
              render={({ field }) => (
                <SelectField
                  value={field.value}
                  onChange={(v) => field.onChange((v ?? 'Wholesale') as PriceListType)}
                  options={(['Wholesale', 'Retail'] as const).map((t) => ({ value: t, label: priceListTypeLabels[t] }))}
                />
              )}
            />
          </Field>
        </div>
        <Field label="Açıklama" htmlFor="pl-desc" error={errors.description?.message}>
          <Textarea id="pl-desc" rows={2} className="min-h-16" {...form.register('description')} />
        </Field>

        <div className="divide-y rounded-lg border">
          <SwitchRow
            control={form.control}
            name="pricesIncludeVat"
            title="Fiyatlar KDV dahil"
            hint="Kapalıysa listedeki fiyatlara satışta KDV eklenir (toptan listelerde genellikle kapalı)."
          />
          <SwitchRow
            control={form.control}
            name="isDefault"
            title="Varsayılan liste"
            hint="Listesi atanmamış müşterilerde bu tür için kullanılır. Aynı türdeki diğer varsayılan liste varsayılanlıktan çıkar."
            disabled={!!list?.isDefault}
            disabledHint="Varsayılanlığı kaldırmak için başka bir listeyi varsayılan yapın."
          />
          <SwitchRow control={form.control} name="isActive" title="Aktif" hint="Pasif liste yeni müşterilere atanamaz." />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={form.formState.isSubmitting || (!!list && !form.formState.isDirty)}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
            {list ? 'Kaydet' : 'Listeyi oluştur'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function SwitchRow({ control, name, title, hint, disabled, disabledHint }: {
  control: Control<Values>
  name: 'pricesIncludeVat' | 'isDefault' | 'isActive'
  title: string
  hint: string
  disabled?: boolean
  disabledHint?: string
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <label className="flex items-center justify-between gap-4 px-3 py-2.5">
          <span>
            <span className="block text-sm font-medium">{title}</span>
            <span className="block text-xs text-muted-foreground">{disabled && disabledHint ? disabledHint : hint}</span>
          </span>
          <Switch checked={field.value} onCheckedChange={field.onChange} disabled={disabled} />
        </label>
      )}
    />
  )
}
