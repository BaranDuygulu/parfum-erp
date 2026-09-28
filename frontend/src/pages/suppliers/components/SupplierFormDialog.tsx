import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field, NumberInput } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/api'
import { invalidateBusinessData } from '@/lib/query'
import { suppliersApi } from '@/services'
import type { SupplierDetail, SupplierInput } from '@/types'
import { applyServerErrors } from '@/pages/purchasing/components/purchasing-utils'

const optional = (max: number, label: string) => z.string().trim().max(max, `${label} en fazla ${max} karakter olabilir.`)

const schema = z.object({
  companyName: z.string().trim().min(1, 'Firma adı zorunludur.').max(200, 'Firma adı en fazla 200 karakter olabilir.'),
  contactName: optional(200, 'Yetkili adı'),
  phone: z
    .string()
    .trim()
    .max(40, 'Telefon en fazla 40 karakter olabilir.')
    .refine((v) => !v || /^[0-9 +()\-/]{7,40}$/.test(v), 'Telefon numarası geçersiz.'),
  email: z
    .string()
    .trim()
    .max(256, 'E-posta en fazla 256 karakter olabilir.')
    .refine((v) => !v || z.email().safeParse(v).success, 'Geçerli bir e-posta girin.'),
  address: optional(500, 'Adres'),
  city: optional(80, 'Şehir'),
  taxOffice: optional(100, 'Vergi dairesi'),
  taxNumber: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{10,11}$/.test(v), 'Vergi no 10, TC kimlik no 11 haneli olmalı.'),
  paymentTermDays: z
    .number()
    .nullable()
    .refine((v) => v !== null && Number.isInteger(v) && v >= 0 && v <= 365, 'Vade 0–365 gün arasında tam sayı olmalı.'),
  notes: optional(2000, 'Not'),
  isActive: z.boolean(),
})

type Values = z.infer<typeof schema>

const toValues = (s?: SupplierDetail | null): Values => ({
  companyName: s?.companyName ?? '',
  contactName: s?.contactName ?? '',
  phone: s?.phone ?? '',
  email: s?.email ?? '',
  address: s?.address ?? '',
  city: s?.city ?? '',
  taxOffice: s?.taxOffice ?? '',
  taxNumber: s?.taxNumber ?? '',
  paymentTermDays: s?.paymentTermDays ?? 30,
  notes: s?.notes ?? '',
  isActive: s?.isActive ?? true,
})

const orNull = (v: string) => (v.trim() ? v.trim() : null)

interface SupplierFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Düzenlenecek tedarikçi (yoksa yeni kayıt). */
  supplier?: SupplierDetail | null
  onSaved?: (supplier: SupplierDetail) => void
}

/** Tedarikçi ekle / düzenle. */
export function SupplierFormDialog({ open, onOpenChange, supplier, onSaved }: SupplierFormDialogProps) {
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(supplier) })
  const errors = form.formState.errors
  const saving = form.formState.isSubmitting

  useEffect(() => {
    if (open) form.reset(toValues(supplier))
  }, [open, supplier, form])

  const submit = form.handleSubmit(async (v) => {
    const input: SupplierInput = {
      companyName: v.companyName.trim(),
      contactName: orNull(v.contactName),
      phone: orNull(v.phone),
      email: orNull(v.email),
      address: orNull(v.address),
      city: orNull(v.city),
      taxOffice: orNull(v.taxOffice),
      taxNumber: orNull(v.taxNumber),
      paymentTermDays: v.paymentTermDays ?? 0,
      notes: orNull(v.notes),
      isActive: v.isActive,
    }
    try {
      const saved = supplier ? await suppliersApi.update(supplier.id, input) : await suppliersApi.create(input)
      toast.success(supplier ? 'Tedarikçi güncellendi.' : `${saved.companyName} eklendi (${saved.code}).`)
      await invalidateBusinessData()
      onOpenChange(false)
      onSaved?.(saved)
    } catch (e) {
      applyServerErrors(form, e)
      toast.error(errorMessage(e))
    }
  })

  return (
    <Dialog open={open} onOpenChange={(o) => !saving && onOpenChange(o)}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{supplier ? `Tedarikçiyi düzenle · ${supplier.code}` : 'Yeni tedarikçi'}</DialogTitle>
          <DialogDescription>
            {supplier ? 'Firma, iletişim ve ödeme bilgilerini güncelleyin.' : 'Kod otomatik verilir. Tedarikçi için bir cari hesap da açılır.'}
          </DialogDescription>
        </DialogHeader>
        <form className="min-w-0 space-y-4" noValidate onSubmit={(e) => void submit(e)}>
          <Field label="Firma adı" htmlFor="companyName" required error={errors.companyName?.message}>
            <Input id="companyName" maxLength={200} autoFocus placeholder="Örn. Anadolu Esans Kimya A.Ş." {...form.register('companyName')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Yetkili kişi" htmlFor="contactName" error={errors.contactName?.message}>
              <Input id="contactName" maxLength={200} {...form.register('contactName')} />
            </Field>
            <Field label="Telefon" htmlFor="phone" error={errors.phone?.message}>
              <Input id="phone" type="tel" inputMode="tel" maxLength={40} placeholder="0212 555 00 00" {...form.register('phone')} />
            </Field>
            <Field label="E-posta" htmlFor="email" error={errors.email?.message}>
              <Input id="email" type="email" inputMode="email" maxLength={256} placeholder="siparis@firma.com" {...form.register('email')} />
            </Field>
            <Field label="Şehir" htmlFor="city" error={errors.city?.message}>
              <Input id="city" maxLength={80} {...form.register('city')} />
            </Field>
          </div>
          <Field label="Adres" htmlFor="address" error={errors.address?.message}>
            <Textarea id="address" rows={2} maxLength={500} {...form.register('address')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Vergi dairesi" htmlFor="taxOffice" error={errors.taxOffice?.message}>
              <Input id="taxOffice" maxLength={100} {...form.register('taxOffice')} />
            </Field>
            <Field label="Vergi / TC kimlik no" htmlFor="taxNumber" error={errors.taxNumber?.message}>
              <Input id="taxNumber" inputMode="numeric" maxLength={11} placeholder="10 veya 11 hane" {...form.register('taxNumber')} />
            </Field>
            <Field label="Ödeme vadesi" htmlFor="paymentTermDays" required error={errors.paymentTermDays?.message} hint="Mal kabulde vade tarihi bundan hesaplanır">
              <Controller
                control={form.control}
                name="paymentTermDays"
                render={({ field }) => (
                  <NumberInput id="paymentTermDays" value={field.value} onChange={field.onChange} decimals={0} min={0} suffix="gün" invalid={!!errors.paymentTermDays} />
                )}
              />
            </Field>
          </div>
          <Field label="Not" htmlFor="notes" error={errors.notes?.message}>
            <Textarea id="notes" rows={2} maxLength={2000} placeholder="Örn. minimum sipariş 5 kg, teslimat 3 iş günü" {...form.register('notes')} />
          </Field>
          <div className="flex items-center justify-between gap-4 rounded-lg border bg-surface/60 px-3 py-2.5">
            <div>
              <Label htmlFor="isActive" className="text-sm">Aktif</Label>
              <p className="text-xs text-muted-foreground">Pasif tedarikçi yeni sipariş ve alımlarda seçilemez; geçmiş kayıtları korunur.</p>
            </div>
            <Controller
              control={form.control}
              name="isActive"
              render={({ field }) => <Switch id="isActive" checked={field.value} onCheckedChange={field.onChange} />}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="animate-spin" />}
              {supplier ? 'Kaydet' : 'Tedarikçiyi ekle'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
