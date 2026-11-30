import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import {
  Building2, CheckCircle2, CreditCard, FlaskConical, ImageUp, Landmark, Loader2, Mail, MessageSquare, Package, Plug, Receipt, RotateCcw, Save,
  ShieldCheck, ShoppingBag, Trash2, Truck, Wallet, Warehouse, XCircle,
} from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { Controller, useForm, useFormState, useWatch, type Control, type FieldPath, type UseFormRegisterReturn } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { StatusBadge } from '@/components/data/badges'
import { PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton, TableSkeleton } from '@/components/data/states'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useHotkey, usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { formatDateTime, formatNumber } from '@/lib/format'
import { cashAccountTypeLabels, paymentMethodLabels, warehouseTypeLabels } from '@/lib/labels'
import { invalidateBusinessData, queryClient } from '@/lib/query'
import { cashApi, keys, pricingApi, settingsApi, warehousesApi } from '@/services'
import type { SystemSettings } from '@/types'

// ---------------- Şema (backend SystemSettingsValidator ile aynı kurallar) ----------------

const requiredNumber = (message: string) =>
  z.number().nullable().transform((v, ctx) => {
    if (v === null) {
      ctx.addIssue({ code: 'custom', message })
      return z.NEVER
    }
    return v
  })
const intBetween = (min: number, max: number) =>
  requiredNumber('Bir değer girin.').pipe(z.number().int('Tam sayı olmalı.').min(min, `En az ${min}.`).max(max, `En fazla ${max}.`))
const optionalText = z.string().trim().max(500, 'En fazla 500 karakter.')
const RATES_RE = /^\s*\d+(\.\d+)?(\s*,\s*\d+(\.\d+)?)*\s*$/

const schema = z
  .object({
    companyName: z.string().trim().min(1, 'Firma adı zorunludur.').max(200, 'En fazla 200 karakter.'),
    companyLegalName: optionalText,
    companyLogoUrl: z.string().nullable(),
    companyPhone: optionalText,
    companyEmail: z.string().trim().refine((v) => !v || z.email().safeParse(v).success, 'Geçerli bir e-posta girin.'),
    companyAddress: optionalText,
    companyTaxOffice: optionalText,
    companyTaxNumber: optionalText,
    companyWebsite: optionalText,
    currency: z.string(),
    vatRates: z.string().regex(RATES_RE, 'KDV oranlarını virgülle ayırarak girin (örn. 0,1,10,20).'),
    defaultVatRate: requiredNumber('Varsayılan KDV oranını girin.').pipe(z.number().min(0, 'En az 0.').max(100, 'En fazla 100.')),
    defaultRetailPriceListId: z.number().nullable(),
    defaultWholesalePriceListId: z.number().nullable(),
    criticalDaysThreshold: intBetween(1, 365),
    forecastWindowDays: intBetween(7, 365),
    expiryWarningDays: intBetween(1, 730),
    productShelfLifeMonths: intBetween(1, 120),
    dueSoonDays: intBetween(1, 90),
    cashAccountForCash: z.number().nullable(),
    cashAccountForCard: z.number().nullable(),
    cashAccountForTransfer: z.number().nullable(),
    posWarehouseId: z.number().nullable(),
    posReceiptFooter: optionalText,
    posDefaultPaymentMethod: z.enum(['Cash', 'Card', 'BankTransfer']),
    posPrintReceipt: z.boolean(),
    wholesaleWarehouseId: z.number().nullable(),
    wholesalePaymentTermDays: intBetween(0, 365),
    defaultCaseSize: intBetween(1, 1000),
    productionSourceWarehouseId: z.number().nullable(),
    productionTargetWarehouseId: z.number().nullable(),
    purchasingWarehouseId: z.number().nullable(),
    barcodePrefix: z.string().trim().regex(/^\d{2,11}$/, 'Barkod öneki 2–11 haneli rakam olmalı.'),
    monthlySalesTarget: requiredNumber('Hedef girin (hedef yoksa 0).').pipe(z.number().min(0, 'Negatif olamaz.')),
    theme: z.enum(['system', 'light', 'dark']),
    showAdvancedModules: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (RATES_RE.test(v.vatRates) && !parseRates(v.vatRates).includes(v.defaultVatRate)) {
      ctx.addIssue({ code: 'custom', path: ['defaultVatRate'], message: 'Varsayılan oran KDV oranları listesinde olmalı.' })
    }
  })

type FormInput = z.input<typeof schema>
type FormOutput = z.output<typeof schema>

function parseRates(text: string): number[] {
  return [...new Set(text.split(',').map((r) => Number(r.trim())).filter((r) => Number.isFinite(r) && r >= 0 && r <= 100))].sort((a, b) => a - b)
}

function toForm(s: SystemSettings): FormInput {
  const t = (v: string | null) => v ?? ''
  const method = (['Cash', 'Card', 'BankTransfer'] as const).find((m) => m === s.posDefaultPaymentMethod) ?? 'Card'
  return {
    ...s,
    companyLegalName: t(s.companyLegalName),
    companyPhone: t(s.companyPhone),
    companyEmail: t(s.companyEmail),
    companyAddress: t(s.companyAddress),
    companyTaxOffice: t(s.companyTaxOffice),
    companyTaxNumber: t(s.companyTaxNumber),
    companyWebsite: t(s.companyWebsite),
    posReceiptFooter: t(s.posReceiptFooter),
    posDefaultPaymentMethod: method,
  }
}

function toDto(v: FormOutput): SystemSettings {
  const n = (text: string) => text.trim() || null
  return {
    ...v,
    companyName: v.companyName.trim(),
    companyLegalName: n(v.companyLegalName),
    companyPhone: n(v.companyPhone),
    companyEmail: n(v.companyEmail),
    companyAddress: n(v.companyAddress),
    companyTaxOffice: n(v.companyTaxOffice),
    companyTaxNumber: n(v.companyTaxNumber),
    companyWebsite: n(v.companyWebsite),
    posReceiptFooter: n(v.posReceiptFooter),
    vatRates: parseRates(v.vatRates).join(','),
  }
}

const sections = [
  { id: 'firma', label: 'Firma bilgileri', icon: Building2 },
  { id: 'vergi', label: 'Vergi / KDV', icon: Receipt },
  { id: 'satis', label: 'Satış ve fiş', icon: ShoppingBag },
  { id: 'kasa', label: 'Kasa hesapları', icon: Wallet },
  { id: 'stok', label: 'Stok ve uyarılar', icon: Warehouse },
  { id: 'uretim', label: 'Üretim', icon: FlaskConical },
  { id: 'guvenlik', label: 'Güvenlik', icon: ShieldCheck },
  { id: 'entegrasyon', label: 'Entegrasyonlar', icon: Plug },
] as const

export default function SystemSettingsPage() {
  usePageTitle('Sistem ayarları')
  const settings = useQuery({ queryKey: [keys.settings], queryFn: settingsApi.get })

  if (settings.isLoading) return <PageSkeleton />
  if (settings.isError || !settings.data) {
    return (
      <div>
        <PageHeader title="Sistem ayarları" />
        <div className="rounded-xl border bg-card shadow-soft">
          <ErrorState message={errorMessage(settings.error)} onRetry={() => void settings.refetch()} />
        </div>
      </div>
    )
  }
  return <SettingsForm initial={settings.data} />
}

function SettingsForm({ initial }: { initial: SystemSettings }) {
  const form = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(schema), defaultValues: toForm(initial) })
  const { isDirty, isSubmitting, errors } = useFormState({ control: form.control })
  const warehouses = useQuery({ queryKey: [keys.warehouses], queryFn: warehousesApi.list, staleTime: 60_000 })
  const accounts = useQuery({ queryKey: [keys.cash, 'accounts'], queryFn: cashApi.accounts, staleTime: 60_000 })
  const priceLists = useQuery({ queryKey: [keys.priceLists], queryFn: pricingApi.lists, staleTime: 60_000 })

  const submit = form.handleSubmit(async (values) => {
    try {
      const saved = await settingsApi.update(toDto(values))
      form.reset(toForm(saved))
      queryClient.setQueryData([keys.settings], saved)
      await queryClient.invalidateQueries({ queryKey: [keys.publicSettings] })
      await invalidateBusinessData()
      toast.success('Ayarlar kaydedildi.')
    } catch (e) {
      if (e instanceof ApiError && e.errors) {
        for (const [key, messages] of Object.entries(e.errors)) {
          if (key in form.getValues()) form.setError(key as FieldPath<FormInput>, { message: messages[0] })
        }
      }
      toast.error(errorMessage(e))
    }
  }, () => toast.error('Kaydedilemedi: işaretli alanları düzeltin.'))

  useHotkey('ctrl+s', () => {
    if (isDirty && !isSubmitting) void submit()
  })

  const warehouseOptions = (warehouses.data ?? []).filter((w) => w.isActive).map((w) => ({ value: String(w.id), label: `${w.name} · ${warehouseTypeLabels[w.type]}` }))
  const accountOptions = () =>
    (accounts.data ?? []).filter((a) => a.isActive).map((a) => ({ value: String(a.id), label: `${a.name} · ${cashAccountTypeLabels[a.type]}` }))
  const listOptions = (type: 'Retail' | 'Wholesale') =>
    (priceLists.data ?? []).filter((l) => l.type === type && l.isActive).map((l) => ({ value: String(l.id), label: l.name }))
  const c = form.control

  return (
    <form onSubmit={submit} noValidate>
      <PageHeader
        title="Sistem ayarları"
        description="Firma kimliği, vergi, satış, stok ve üretim varsayılanları. Değişiklikler tüm kullanıcılar için geçerlidir."
        actions={
          <Button type="submit" disabled={!isDirty || isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} Kaydet
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[13rem_1fr]">
        <nav className="hidden lg:block" aria-label="Ayar bölümleri">
          <ul className="sticky top-20 space-y-0.5">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                  <s.icon className="size-4" /> {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 space-y-4">
          <Section id="firma" title="Firma bilgileri" description="Fiş, fatura ve raporlarda görünen bilgiler.">
            <LogoField control={c} onUploaded={(url) => form.resetField('companyLogoUrl', { defaultValue: url })} onRemove={() => form.setValue('companyLogoUrl', null, { shouldDirty: true })} />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Firma adı" htmlFor="s-name" error={errors.companyName?.message} required>
                <Input id="s-name" {...form.register('companyName')} />
              </Field>
              <Field label="Ticari unvan" htmlFor="s-legal" error={errors.companyLegalName?.message}>
                <Input id="s-legal" {...form.register('companyLegalName')} />
              </Field>
              <Field label="Telefon" htmlFor="s-phone" error={errors.companyPhone?.message}>
                <Input id="s-phone" type="tel" {...form.register('companyPhone')} />
              </Field>
              <Field label="E-posta" htmlFor="s-email" error={errors.companyEmail?.message}>
                <Input id="s-email" type="email" {...form.register('companyEmail')} />
              </Field>
              <Field label="Vergi dairesi" htmlFor="s-taxoffice" error={errors.companyTaxOffice?.message}>
                <Input id="s-taxoffice" {...form.register('companyTaxOffice')} />
              </Field>
              <Field label="Vergi numarası" htmlFor="s-taxno" error={errors.companyTaxNumber?.message}>
                <Input id="s-taxno" inputMode="numeric" {...form.register('companyTaxNumber')} />
              </Field>
              <Field label="Web sitesi" htmlFor="s-web" error={errors.companyWebsite?.message}>
                <Input id="s-web" {...form.register('companyWebsite')} />
              </Field>
              <Field label="Adres" htmlFor="s-address" error={errors.companyAddress?.message} className="sm:col-span-2">
                <Textarea id="s-address" rows={2} className="min-h-16" {...form.register('companyAddress')} />
              </Field>
            </div>
          </Section>

          <Section id="vergi" title="Vergi / KDV" description="Ürün kartlarında seçilebilen KDV oranları ve varsayılanı.">
            <VatFields control={c} register={form.register('vatRates')} errors={{ vatRates: errors.vatRates?.message, defaultVatRate: errors.defaultVatRate?.message }} />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Para birimi" hint="Sistem Türk lirası ile çalışır; değiştirilemez.">
                <Input value={`${initial.currency} — Türk lirası`} disabled readOnly />
              </Field>
            </div>
          </Section>

          <Section id="satis" title="Satış ve fiş" description="POS, toptan satış ve fiyat listesi varsayılanları.">
            <div className="grid gap-4 sm:grid-cols-2">
              <IdSelect control={c} name="posWarehouseId" label="POS deposu" hint="Mağaza satışlarında stok bu depodan düşer." options={warehouseOptions} />
              <Field label="POS varsayılan ödeme">
                <Controller
                  control={c}
                  name="posDefaultPaymentMethod"
                  render={({ field }) => (
                    <SelectField
                      value={field.value}
                      onChange={(v) => field.onChange(v ?? 'Card')}
                      options={(['Card', 'Cash', 'BankTransfer'] as const).map((m) => ({ value: m, label: paymentMethodLabels[m] }))}
                    />
                  )}
                />
              </Field>
              <Field label="Fiş altı notu" htmlFor="s-footer" error={errors.posReceiptFooter?.message} className="sm:col-span-2">
                <Textarea id="s-footer" rows={2} className="min-h-16" placeholder="Örn. Bizi tercih ettiğiniz için teşekkür ederiz." {...form.register('posReceiptFooter')} />
              </Field>
              <Controller
                control={c}
                name="posPrintReceipt"
                render={({ field }) => (
                  <label className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5 sm:col-span-2">
                    <span>
                      <span className="block text-sm font-medium">Satıştan sonra fişi otomatik yazdır</span>
                      <span className="block text-xs text-muted-foreground">Kapalıysa fiş yalnızca istenirse yazdırılır.</span>
                    </span>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </label>
                )}
              />
              <IdSelect control={c} name="defaultRetailPriceListId" label="Varsayılan perakende listesi" options={listOptions('Retail')} />
              <IdSelect control={c} name="defaultWholesalePriceListId" label="Varsayılan toptan listesi" options={listOptions('Wholesale')} />
              <IdSelect control={c} name="wholesaleWarehouseId" label="Toptan sevkiyat deposu" options={warehouseOptions} />
              <IntField control={c} name="wholesalePaymentTermDays" label="Toptan varsayılan vade" suffix="gün" error={errors.wholesalePaymentTermDays?.message} hint="0 = peşin" />
              <IntField control={c} name="defaultCaseSize" label="Varsayılan koli içi adet" suffix="adet" error={errors.defaultCaseSize?.message} />
              <Field label="Aylık satış hedefi" error={errors.monthlySalesTarget?.message} hint="Dashboard'daki hedef kartında kullanılır; 0 = hedef yok.">
                <Controller control={c} name="monthlySalesTarget" render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} prefix="₺" min={0} decimals={0} />} />
              </Field>
            </div>
          </Section>

          <Section id="kasa" title="Kasa hesapları" description="Ödeme yöntemine göre paranın gireceği varsayılan kasa / banka hesabı.">
            <div className="grid gap-4 sm:grid-cols-3">
              <IdSelect control={c} name="cashAccountForCash" label="Nakit" options={accountOptions()} />
              <IdSelect control={c} name="cashAccountForCard" label="Kart" options={accountOptions()} />
              <IdSelect control={c} name="cashAccountForTransfer" label="Havale / EFT" options={accountOptions()} />
            </div>
          </Section>

          <Section id="stok" title="Stok ve uyarılar" description="Kritik stok, son kullanma ve vade uyarılarının eşikleri.">
            <div className="grid gap-4 sm:grid-cols-2">
              <IntField control={c} name="criticalDaysThreshold" label="Kritik stok eşiği" suffix="gün" error={errors.criticalDaysThreshold?.message} hint="Tahmini stok süresi bu günün altına düşünce uyarı verilir." />
              <IntField control={c} name="forecastWindowDays" label="Tahmin penceresi" suffix="gün" error={errors.forecastWindowDays?.message} hint="Stok bitiş tahmini son kaç günün satışına göre hesaplanır." />
              <IntField control={c} name="expiryWarningDays" label="Son kullanma uyarısı" suffix="gün" error={errors.expiryWarningDays?.message} hint="SKT'sine bu kadar gün kalan lotlar uyarılır." />
              <IntField control={c} name="dueSoonDays" label="Yaklaşan vade uyarısı" suffix="gün" error={errors.dueSoonDays?.message} />
              <IdSelect control={c} name="purchasingWarehouseId" label="Mal kabul deposu" options={warehouseOptions} />
              <Field label="Barkod öneki" htmlFor="s-barcode" error={errors.barcodePrefix?.message} hint="Üretilen EAN-13 barkodların başı (2–11 hane). Kendi GS1 firma önekiniz yoksa 2 ile başlayan iç kullanım öneki (örn. 200) kullanın.">
                <Input id="s-barcode" inputMode="numeric" className="font-mono" {...form.register('barcodePrefix')} />
              </Field>
              <Controller
                control={c}
                name="showAdvancedModules"
                render={({ field }) => (
                  <label className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5 sm:col-span-2">
                    <span>
                      <span className="block text-sm font-medium">Gelişmiş modülleri menüde göster</span>
                      <span className="block text-xs text-muted-foreground">
                        Üretim emirleri, reçeteler, partiler, hammadde ve ambalaj, AI asistan ve fiyat hesaplayıcı. Kapalıyken menüde görünmez;
                        kayıtlar silinmez ve adresleri çalışmaya devam eder.
                      </span>
                    </span>
                    <Switch checked={field.value} onCheckedChange={field.onChange} />
                  </label>
                )}
              />
            </div>
          </Section>

          <Section id="uretim" title="Üretim" description="Üretim emirlerinin varsayılan depoları ve raf ömrü.">
            <div className="grid gap-4 sm:grid-cols-3">
              <IntField control={c} name="productShelfLifeMonths" label="Varsayılan raf ömrü" suffix="ay" error={errors.productShelfLifeMonths?.message} hint="Partinin SKT'si üretim tarihine eklenir." />
              <IdSelect control={c} name="productionSourceWarehouseId" label="Hammadde deposu" options={warehouseOptions} />
              <IdSelect control={c} name="productionTargetWarehouseId" label="Mamul giriş deposu" options={warehouseOptions} />
            </div>
          </Section>

          <SecuritySection />
          <IntegrationsSection />
        </div>
      </div>

      {isDirty && (
        <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.5rem)] z-20 mt-4 md:bottom-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card/95 px-4 py-3 shadow-lift backdrop-blur">
            <span className="text-sm font-medium">Kaydedilmemiş değişiklikler var.</span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => form.reset()} disabled={isSubmitting}>
                <RotateCcw /> Vazgeç
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />} Kaydet
              </Button>
            </div>
          </div>
        </div>
      )}
    </form>
  )
}

function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <SectionCard title={title} description={description}>{children}</SectionCard>
    </section>
  )
}

type IdName =
  | 'posWarehouseId' | 'defaultRetailPriceListId' | 'defaultWholesalePriceListId' | 'wholesaleWarehouseId' | 'cashAccountForCash'
  | 'cashAccountForCard' | 'cashAccountForTransfer' | 'purchasingWarehouseId' | 'productionSourceWarehouseId' | 'productionTargetWarehouseId'

function IdSelect({ control, name, label, hint, options }: { control: Control<FormInput, unknown, FormOutput>; name: IdName; label: string; hint?: string; options: { value: string; label: string }[] }) {
  return (
    <Field label={label} hint={hint}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => {
          const value = field.value === null || field.value === undefined ? null : String(field.value)
          // Seçili kayıt artık pasif/silinmişse de adıyla değil numarasıyla gösterilir (kaybolmasın).
          const withCurrent = value && !options.some((o) => o.value === value) ? [...options, { value, label: `Kayıt #${value} (pasif)` }] : options
          return <SelectField value={value} onChange={(v) => field.onChange(v ? Number(v) : null)} emptyLabel="Seçilmedi" options={withCurrent} />
        }}
      />
    </Field>
  )
}

type IntName =
  | 'criticalDaysThreshold' | 'forecastWindowDays' | 'expiryWarningDays' | 'productShelfLifeMonths' | 'dueSoonDays' | 'wholesalePaymentTermDays'
  | 'defaultCaseSize'

function IntField({ control, name, label, suffix, hint, error }: { control: Control<FormInput, unknown, FormOutput>; name: IntName; label: string; suffix?: string; hint?: string; error?: string }) {
  return (
    <Field label={label} hint={hint} error={error}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <NumberInput value={field.value} onChange={(v) => field.onChange(v === null ? null : Math.round(v))} decimals={0} min={0} suffix={suffix} invalid={!!error} />
        )}
      />
    </Field>
  )
}

function VatFields({ control, register, errors }: {
  control: Control<FormInput, unknown, FormOutput>
  register: UseFormRegisterReturn<'vatRates'>
  errors: { vatRates?: string; defaultVatRate?: string }
}) {
  const ratesText = useWatch({ control, name: 'vatRates' })
  const rates = RATES_RE.test(ratesText) ? parseRates(ratesText) : []
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field
        label="KDV oranları (%)"
        htmlFor="s-vat"
        error={errors.vatRates}
        hint={
          rates.length ? (
            <span className="flex flex-wrap items-center gap-1">
              Kullanılabilir oranlar:
              {rates.map((r) => <StatusBadge key={r} tone="neutral" dot={false} className="h-5 px-2">%{formatNumber(r)}</StatusBadge>)}
            </span>
          ) : 'Virgülle ayırın; ondalık için nokta kullanın (örn. 0,1,10,20).'
        }
      >
        <Input id="s-vat" className="font-mono" {...register} />
      </Field>
      <Field label="Varsayılan KDV oranı" error={errors.defaultVatRate} hint="Yeni ürünlerde önerilen oran.">
        <Controller
          control={control}
          name="defaultVatRate"
          render={({ field }) => (
            <SelectField
              value={field.value === null ? null : String(field.value)}
              onChange={(v) => field.onChange(v === null ? null : Number(v))}
              placeholder="Oran seçin"
              options={[...new Set([...rates, ...(field.value !== null ? [field.value] : [])])].sort((a, b) => a - b).map((r) => ({ value: String(r), label: `%${formatNumber(r)}` }))}
            />
          )}
        />
      </Field>
    </div>
  )
}

function LogoField({ control, onUploaded, onRemove }: { control: Control<FormInput, unknown, FormOutput>; onUploaded: (url: string) => void; onRemove: () => void }) {
  const url = useWatch({ control, name: 'companyLogoUrl' })
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  const upload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error('Lütfen bir görsel dosyası seçin (PNG, JPG, SVG).')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Logo en fazla 2 MB olabilir.')
      return
    }
    setUploading(true)
    try {
      const result = await settingsApi.uploadLogo(file)
      onUploaded(result.url)
      await queryClient.invalidateQueries({ queryKey: [keys.publicSettings] })
      toast.success('Logo yüklendi.')
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setUploading(false)
      if (input.current) input.current.value = ''
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-surface">
        {url ? <img src={url} alt="Firma logosu" className="size-full object-contain p-1.5" /> : <Building2 className="size-6 text-muted-foreground" />}
      </div>
      <div className="space-y-1.5">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()} disabled={uploading}>
            {uploading ? <Loader2 className="animate-spin" /> : <ImageUp />} {url ? 'Logoyu değiştir' : 'Logo yükle'}
          </Button>
          {url && (
            <Button type="button" variant="ghost" size="sm" onClick={onRemove} disabled={uploading}>
              <Trash2 /> Kaldır
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">PNG, JPG veya SVG · en fazla 2 MB. Yükleme hemen kaydedilir.</p>
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
    </div>
  )
}

function SecuritySection() {
  const rules = [
    'Şifreler en az 8 karakter olmalı ve en az bir harf ile bir rakam içermelidir.',
    'Yönetici tarafından açılan veya sıfırlanan hesaplarda kullanıcı ilk girişte şifresini değiştirmek zorundadır.',
    'Art arda 5 hatalı girişte hesap 5 dakika kilitlenir; yönetici şifre sıfırlayarak kilidi hemen açabilir.',
    'Oturum anahtarı yalnızca bellekte tutulur; yenileme anahtarı tarayıcıda güvenli (httpOnly) çerezde saklanır.',
    'Tüm oluşturma, değiştirme, silme ve giriş işlemleri denetim kaydına yazılır.',
  ]
  return (
    <Section id="guvenlik" title="Güvenlik" description="Şifre ve oturum politikası sistem tarafından uygulanır; bu bölüm bilgi amaçlıdır.">
      <ul className="space-y-2">
        {rules.map((r) => (
          <li key={r} className="flex gap-2 text-sm">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
            <span>{r}</span>
          </li>
        ))}
      </ul>
    </Section>
  )
}

// ---------------- Entegrasyonlar (demo / sandbox) ----------------

interface Integration {
  key: string
  title: string
  icon: typeof Mail
  provider: string | null
  description: string
}

/** Backend'de kayıtlı sağlayıcılar (Infrastructure/Integrations/DemoProviders.cs). SMS ve banka için sağlayıcı yoktur. */
const integrations: Integration[] = [
  { key: 'invoice', title: 'e-Fatura / e-Arşiv', icon: Receipt, provider: 'Demo e-Arşiv', description: 'Sevkiyatta DMO önekli taslak fatura numarası üretir; GİB\'e gönderim yapılmaz.' },
  { key: 'email', title: 'E-posta', icon: Mail, provider: 'Demo e-posta', description: 'Gönderilecek e-postalar yalnızca kayda yazılır; alıcıya ulaşmaz.' },
  { key: 'shipping', title: 'Kargo', icon: Truck, provider: 'Demo kargo', description: 'DEMO önekli takip numarası üretir; kargo firmasında gönderi oluşturulmaz.' },
  { key: 'payment', title: 'Ödeme / sanal POS', icon: CreditCard, provider: 'Demo sanal POS', description: 'Kart çekimi simüle edilir; karttan para çekilmez.' },
  { key: 'sms', title: 'SMS', icon: MessageSquare, provider: null, description: 'Bu sürümde SMS sağlayıcısı tanımlı değil; hiçbir SMS gönderilmez.' },
  { key: 'bank', title: 'Banka entegrasyonu', icon: Landmark, provider: null, description: 'Banka hesap hareketleri otomatik çekilmez; kasa/banka kayıtları elle tutulur.' },
]

function IntegrationsSection() {
  const logs = useQuery({ queryKey: [keys.settings, 'integration-logs'], queryFn: () => settingsApi.integrationLogs(25) })
  const counts = new Map<string, number>()
  for (const l of logs.data ?? []) counts.set(l.provider, (counts.get(l.provider) ?? 0) + 1)

  return (
    <section id="entegrasyon" className="scroll-mt-20 space-y-4">
      <SectionCard
        title="Entegrasyonlar"
        description="Dış sistem bağlantıları demo (sandbox) modunda çalışır: gerçek fatura, SMS, e-posta, kargo veya banka işlemi yapılmaz."
        actions={<StatusBadge tone="warning">Demo modu</StatusBadge>}
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {integrations.map((i) => (
            <div key={i.key} className="flex flex-col rounded-xl border bg-surface/40 p-4">
              <div className="flex items-start justify-between gap-2">
                <span className="flex size-9 items-center justify-center rounded-lg bg-card text-muted-foreground ring-1 ring-border">
                  <i.icon className="size-4" />
                </span>
                {i.provider ? <StatusBadge tone="warning" dot={false}>Demo / sandbox</StatusBadge> : <StatusBadge tone="muted" dot={false}>Tanımlı değil</StatusBadge>}
              </div>
              <div className="mt-3 font-medium">{i.title}</div>
              {i.provider && <div className="text-xs text-muted-foreground">Sağlayıcı: {i.provider}</div>}
              <p className="mt-1.5 text-xs text-muted-foreground">{i.description}</p>
              {i.provider && (
                <p className="mt-auto pt-3 text-xs text-muted-foreground tabular">
                  Son kayıtlarda {formatNumber(counts.get(i.provider) ?? 0)} işlem
                </p>
              )}
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          Bağlantı testi için ayrı bir uç bulunmuyor; demo sağlayıcıların ürettiği her işlem aşağıdaki kayıtlarda görünür. Gerçek sağlayıcıya
          geçiş sunucu yapılandırmasıyla yapılır.
        </p>
      </SectionCard>

      <SectionCard title="Son entegrasyon kayıtları" description="Demo sağlayıcıların yaptığı (gerçekte gönderilmeyen) işlemler." flush>
        {logs.isLoading ? (
          <TableSkeleton rows={5} columns={4} />
        ) : logs.isError ? (
          <ErrorState message={errorMessage(logs.error)} onRetry={() => void logs.refetch()} />
        ) : (logs.data ?? []).length === 0 ? (
          <EmptyState compact icon={Package} title="Henüz entegrasyon kaydı yok." description="Toptan sevkiyat yapıldığında demo fatura ve kargo kayıtları burada görünür." />
        ) : (
          <ul className="divide-y">
            {logs.data!.map((l) => (
              <li key={l.id} className="flex gap-3 px-5 py-3">
                {l.success ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-danger" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <span className="font-medium">{l.provider}</span>
                    {l.reference && <span className="text-xs text-muted-foreground">{l.reference}</span>}
                    {l.isSandbox && <StatusBadge tone="warning" dot={false} className="h-5 px-2 text-[10.5px]">Sandbox</StatusBadge>}
                  </div>
                  {l.summary && <p className="mt-0.5 text-xs break-words text-muted-foreground">{l.summary}</p>}
                </div>
                <time className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular" dateTime={l.createdAt}>{formatDateTime(l.createdAt)}</time>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </section>
  )
}
