import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Info, Loader2 } from 'lucide-react'
import { useEffect, type ComponentProps } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { customersApi, keys, pricingApi } from '@/services'
import type { CustomerDetail, CustomerInput, CustomerType } from '@/types'

const optionalText = (max: number) => z.string().trim().max(max, `En fazla ${max} karakter.`)

// Backend CustomerInputValidator ile aynı kurallar + veritabanı alan uzunlukları.
const schema = z
  .object({
    type: z.enum(['Retail', 'Wholesale']),
    firstName: optionalText(100),
    lastName: optionalText(100),
    companyName: optionalText(200),
    phone: optionalText(40).refine((v) => !v || /^[0-9 +()-]{7,20}$/.test(v), 'Telefon numarası geçersiz.'),
    email: optionalText(256).refine((v) => !v || z.email().safeParse(v).success, 'Geçerli bir e-posta girin.'),
    address: optionalText(500),
    city: optionalText(80),
    district: optionalText(80),
    taxNumber: optionalText(20).refine((v) => !v || /^\d{10,11}$/.test(v), 'Vergi no 10, TC kimlik no 11 haneli olmalı.'),
    taxOffice: optionalText(100),
    priceListId: z.number().nullable(),
    paymentTermDays: z.number().nullable().refine((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 365), 'Vade 0–365 gün arasında olmalı.'),
    creditLimit: z.number().nullable().refine((v) => v === null || v >= 0, 'Risk limiti negatif olamaz.'),
    notes: optionalText(2000),
    isActive: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.type === 'Wholesale' && !v.companyName) {
      ctx.addIssue({ code: 'custom', path: ['companyName'], message: 'Toptan müşteri için firma adı zorunludur.' })
    }
    if (v.type === 'Retail' && !v.companyName) {
      if (!v.firstName) ctx.addIssue({ code: 'custom', path: ['firstName'], message: 'Ad girin (ya da firma adı).' })
      if (!v.lastName) ctx.addIssue({ code: 'custom', path: ['lastName'], message: 'Soyad girin (ya da firma adı).' })
    }
  })

type Values = z.infer<typeof schema>
const fieldNames = Object.keys(schema.shape) as (keyof Values)[]

function toValues(type: CustomerType, c?: CustomerDetail | null): Values {
  return {
    type: c?.type ?? type,
    firstName: c?.firstName ?? '',
    lastName: c?.lastName ?? '',
    companyName: c?.companyName ?? '',
    phone: c?.phone ?? '',
    email: c?.email ?? '',
    address: c?.address ?? '',
    city: c?.city ?? '',
    district: c?.district ?? '',
    taxNumber: c?.taxNumber ?? '',
    taxOffice: c?.taxOffice ?? '',
    priceListId: c?.priceListId ?? null,
    paymentTermDays: c ? c.paymentTermDays : null,
    creditLimit: c ? c.creditLimit : null,
    notes: c?.notes ?? '',
    isActive: c?.isActive ?? true,
  }
}

const nullIfEmpty = (v: string) => (v.trim() ? v.trim() : null)

interface CustomerFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Yeni kayıtta varsayılan tür. */
  type: CustomerType
  /** Düzenlenecek müşteri (yoksa yeni kayıt). */
  customer?: CustomerDetail | null
  onSaved?: (customer: CustomerDetail) => void
}

/** Müşteri ekle / düzenle. Perakende: kişi bilgileri; toptan: firma, yetkili, vergi ve ticari koşullar. */
export function CustomerFormDialog({ open, onOpenChange, type, customer, onSaved }: CustomerFormDialogProps) {
  const { can } = useAuth()
  // Backend kuralı: fiyat listesi, vade ve risk limiti yalnızca fiyat yönetimi ya da cari görüntüleme yetkisiyle değişir.
  const canSetTerms = can(P.PricingManage, P.AccountsView)
  const editing = !!customer
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(type, customer) })
  const errors = form.formState.errors
  const currentType = useWatch({ control: form.control, name: 'type' })
  const wholesale = currentType === 'Wholesale'

  useEffect(() => {
    if (open) form.reset(toValues(type, customer))
  }, [open, type, customer, form])

  const priceLists = useQuery({ queryKey: [keys.priceLists], queryFn: pricingApi.lists, enabled: open && canSetTerms, staleTime: 5 * 60_000 })
  const selectedListId = useWatch({ control: form.control, name: 'priceListId' })
  const listOptions = (priceLists.data ?? [])
    .filter((l) => (l.type === currentType && l.isActive) || l.id === selectedListId)
    .map((l) => ({ value: String(l.id), label: `${l.name}${l.isDefault ? ' (varsayılan)' : ''}${l.isActive ? '' : ' · pasif'}` }))

  const mutation = useMutation({
    mutationFn: (v: Values) => {
      const input: CustomerInput = {
        type: v.type,
        firstName: nullIfEmpty(v.firstName),
        lastName: nullIfEmpty(v.lastName),
        companyName: nullIfEmpty(v.companyName),
        phone: nullIfEmpty(v.phone),
        email: nullIfEmpty(v.email),
        address: nullIfEmpty(v.address),
        city: nullIfEmpty(v.city),
        district: nullIfEmpty(v.district),
        taxNumber: nullIfEmpty(v.taxNumber),
        taxOffice: nullIfEmpty(v.taxOffice),
        priceListId: v.priceListId,
        paymentTermDays: v.paymentTermDays,
        creditLimit: v.creditLimit ?? 0,
        notes: nullIfEmpty(v.notes),
        isActive: v.isActive,
      }
      return customer ? customersApi.update(customer.id, input) : customersApi.create(input)
    },
    onSuccess: async (saved) => {
      toast.success(editing ? `${saved.displayName} güncellendi.` : `${saved.displayName} eklendi (${saved.code}).`)
      await invalidateBusinessData()
      onOpenChange(false)
      onSaved?.(saved)
    },
    onError: (e) => {
      if (e instanceof ApiError && e.errors) {
        let applied = false
        for (const [key, messages] of Object.entries(e.errors)) {
          if (fieldNames.includes(key as keyof Values) && messages[0]) {
            form.setError(key as keyof Values, { message: messages[0] })
            applied = true
          }
        }
        if (applied) return
      }
      toast.error(errorMessage(e))
    },
  })

  const text = (name: keyof Values, props: ComponentProps<typeof Input> = {}) => (
    <Input id={`cf-${name}`} aria-invalid={!!errors[name] || undefined} {...props} {...form.register(name)} />
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `${customer.displayName} · düzenle` : wholesale ? 'Yeni toptan müşteri' : 'Yeni perakende müşteri'}</DialogTitle>
          <DialogDescription>
            {wholesale
              ? 'Firma, yetkili ve vergi bilgileri; fiyat listesi, vade ve risk limiti siparişlerde otomatik uygulanır.'
              : 'Kişi bilgileri. Fatura için firma ve vergi bilgisi isteğe bağlıdır.'}
          </DialogDescription>
        </DialogHeader>

        <form className="space-y-5" noValidate onSubmit={form.handleSubmit((v) => mutation.mutate(v))}>
          <Controller
            control={form.control}
            name="type"
            render={({ field }) => (
              <ToggleGroup type="single" variant="outline" value={field.value} onValueChange={(v) => v && field.onChange(v)} className="w-full sm:w-auto">
                <ToggleGroupItem value="Retail" className="flex-1 px-4 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Perakende</ToggleGroupItem>
                <ToggleGroupItem value="Wholesale" className="flex-1 px-4 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Toptan (firma)</ToggleGroupItem>
              </ToggleGroup>
            )}
          />

          {wholesale ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Firma adı" required htmlFor="cf-companyName" error={errors.companyName?.message} className="sm:col-span-2">
                {text('companyName', { placeholder: 'Örn. ABC Kozmetik Ltd. Şti.', maxLength: 200, autoFocus: !editing })}
              </Field>
              <Field label="Yetkili adı" htmlFor="cf-firstName" error={errors.firstName?.message}>
                {text('firstName', { maxLength: 100 })}
              </Field>
              <Field label="Yetkili soyadı" htmlFor="cf-lastName" error={errors.lastName?.message}>
                {text('lastName', { maxLength: 100 })}
              </Field>
              <Field label="Vergi dairesi" htmlFor="cf-taxOffice" error={errors.taxOffice?.message}>
                {text('taxOffice', { maxLength: 100 })}
              </Field>
              <Field label="Vergi no" htmlFor="cf-taxNumber" error={errors.taxNumber?.message} hint="10 haneli vergi no ya da 11 haneli TC kimlik no">
                {text('taxNumber', { inputMode: 'numeric', maxLength: 11 })}
              </Field>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Ad" required htmlFor="cf-firstName" error={errors.firstName?.message}>
                {text('firstName', { maxLength: 100, autoFocus: !editing, autoComplete: 'off' })}
              </Field>
              <Field label="Soyad" required htmlFor="cf-lastName" error={errors.lastName?.message}>
                {text('lastName', { maxLength: 100, autoComplete: 'off' })}
              </Field>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Telefon" htmlFor="cf-phone" error={errors.phone?.message}>
              {text('phone', { type: 'tel', inputMode: 'tel', placeholder: '05xx xxx xx xx', maxLength: 40, autoComplete: 'off' })}
            </Field>
            <Field label="E-posta" htmlFor="cf-email" error={errors.email?.message}>
              {text('email', { type: 'email', inputMode: 'email', maxLength: 256, autoComplete: 'off' })}
            </Field>
            <Field label="Şehir" htmlFor="cf-city" error={errors.city?.message}>
              {text('city', { maxLength: 80 })}
            </Field>
            <Field label="İlçe" htmlFor="cf-district" error={errors.district?.message}>
              {text('district', { maxLength: 80 })}
            </Field>
            <Field label="Adres" htmlFor="cf-address" error={errors.address?.message} className="sm:col-span-2">
              {text('address', { maxLength: 500 })}
            </Field>
          </div>

          {!wholesale && (
            <details className="group rounded-lg border px-3 py-2.5 [&_summary::-webkit-details-marker]:hidden" open={!!(customer?.companyName || customer?.taxNumber)}>
              <summary className="cursor-pointer text-sm font-medium select-none">
                Fatura bilgileri <span className="font-normal text-muted-foreground">(isteğe bağlı)</span>
              </summary>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <Field label="Firma / unvan" htmlFor="cf-companyName" error={errors.companyName?.message} className="sm:col-span-2" hint="Doluysa müşteri bu adla görünür">
                  {text('companyName', { maxLength: 200 })}
                </Field>
                <Field label="Vergi dairesi" htmlFor="cf-taxOffice" error={errors.taxOffice?.message}>
                  {text('taxOffice', { maxLength: 100 })}
                </Field>
                <Field label="Vergi / TC kimlik no" htmlFor="cf-taxNumber" error={errors.taxNumber?.message}>
                  {text('taxNumber', { inputMode: 'numeric', maxLength: 11 })}
                </Field>
              </div>
            </details>
          )}

          <Separator />

          {canSetTerms ? (
            <div className="space-y-3">
              <div>
                <h3 className="text-sm font-semibold">Ticari koşullar</h3>
                <p className="text-xs text-muted-foreground">
                  {wholesale
                    ? 'Fiyat listesi siparişte kademe fiyatlarını belirler; vade günü satış belgesinin ödeme tarihini, risk limiti açık hesap sınırını.'
                    : 'Perakende fiyat listesi atanırsa POS’ta etiket fiyatı yerine liste fiyatı kullanılır. Vade ve limit açık hesap satışlar içindir.'}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Fiyat listesi" error={errors.priceListId?.message}>
                  <Controller
                    control={form.control}
                    name="priceListId"
                    render={({ field }) => (
                      <SelectField
                        value={field.value ? String(field.value) : null}
                        onChange={(v) => field.onChange(v ? Number(v) : null)}
                        emptyLabel={wholesale ? 'Varsayılan toptan liste' : 'Etiket fiyatı'}
                        options={listOptions}
                        disabled={priceLists.isLoading}
                      />
                    )}
                  />
                </Field>
                <Field label="Vade (gün)" error={errors.paymentTermDays?.message} hint={wholesale ? 'Boşsa sistem varsayılanı' : 'Boşsa peşin (0)'}>
                  <Controller
                    control={form.control}
                    name="paymentTermDays"
                    render={({ field }) => (
                      <NumberInput value={field.value} onChange={field.onChange} decimals={0} min={0} suffix="gün" invalid={!!errors.paymentTermDays} />
                    )}
                  />
                </Field>
                <Field label="Risk (kredi) limiti" error={errors.creditLimit?.message} hint="0 = limitsiz">
                  <Controller
                    control={form.control}
                    name="creditLimit"
                    render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} prefix="₺" min={0} invalid={!!errors.creditLimit} />}
                  />
                </Field>
              </div>
            </div>
          ) : (
            <p className="flex items-start gap-2 rounded-lg bg-surface px-3 py-2.5 text-xs text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              Fiyat listesi, vade ve risk limitini yalnızca fiyat yönetimi ya da cari yetkisi olan kullanıcılar değiştirebilir.
              {!editing && ' Yeni müşteri varsayılan koşullarla açılır.'}
            </p>
          )}

          <Field label="Notlar" htmlFor="cf-notes" error={errors.notes?.message}>
            <Textarea id="cf-notes" rows={2} maxLength={2000} {...form.register('notes')} />
          </Field>

          <Controller
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <span>
                  <span className="block text-sm font-medium">Aktif</span>
                  <span className="block text-xs text-muted-foreground">Pasif müşteri satış ve sipariş ekranlarındaki seçicilerde görünmez.</span>
                </span>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </label>
            )}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="animate-spin" />}
              {editing ? 'Kaydet' : 'Müşteriyi ekle'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
