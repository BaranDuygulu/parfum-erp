import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowDownUp, Layers, Loader2, Pencil, Plus, Sparkles, Tags, Trash2, Wand2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Controller, useFieldArray, useForm, useWatch, type Control } from 'react-hook-form'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, MiniStat, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { ErrorState, PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { priceListTypeLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData, queryClient } from '@/lib/query'
import { cn } from '@/lib/utils'
import { addVat, marginPercent, money, removeVat } from '@/pages/tools/price-math'
import { keys, pricingApi } from '@/services'
import type { PriceList, PriceListDetail, PriceListVariant } from '@/types'
import { PriceListDialog } from './PriceListDialog'

const normalize = (text: string) => text.toLocaleLowerCase('tr-TR')

/** Listenin KDV esasına göre referans (liste) fiyatı: toptan listede toptan taban fiyatı, perakendede etiket fiyatı. */
function basePrice(list: PriceList, v: PriceListVariant): number {
  if (list.type === 'Wholesale') return list.pricesIncludeVat ? addVat(v.wholesalePrice, v.vatRate) : v.wholesalePrice
  return list.pricesIncludeVat ? v.retailPrice : removeVat(v.retailPrice, v.vatRate)
}

/** Kademe fiyatının KDV hariç karşılığı (marj hesabı KDV hariç yapılır). */
const netOf = (list: PriceList, price: number, vatRate: number) => (list.pricesIncludeVat ? removeVat(price, vatRate) : price)

function tierMargin(list: PriceList, v: PriceListVariant, price: number): number | null {
  if (v.unitCost === null) return null
  return marginPercent(netOf(list, price, v.vatRate), v.unitCost)
}

/** Liste fiyatına göre indirim (%); eksi değer liste fiyatının üstü demektir. */
function discountPercent(base: number, price: number): number | null {
  if (base <= 0) return null
  return Math.round(((base - price) / base) * 1000) / 10
}

function DiscountText({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>
  if (value === 0) return <span className="text-muted-foreground">liste fiyatı</span>
  return value > 0 ? (
    <span className="text-muted-foreground tabular">%{formatNumber(value, 1)} indirim</span>
  ) : (
    <span className="text-info tabular">%{formatNumber(-value, 1)} üstü</span>
  )
}

type Scope = 'all' | 'priced' | 'unpriced' | 'negative'

/** /settings/price-lists/:id — kademeli fiyat yönetimi. */
export default function PriceListDetailPage() {
  const { id } = useParams()
  const listId = Number(id)
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const params = useListParams({ pageSize: 25 })
  const scope = (params.get('scope') as Scope | undefined) ?? 'all'

  const detail = useQuery({
    queryKey: [keys.priceLists, listId],
    queryFn: () => pricingApi.list(listId),
    enabled: Number.isFinite(listId) && listId > 0,
  })
  usePageTitle(detail.data?.header.name ?? 'Fiyat listesi')

  const [editing, setEditing] = useState<PriceListVariant | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [listDialog, setListDialog] = useState(false)

  const header = detail.data?.header
  const variants = useMemo(() => detail.data?.variants ?? [], [detail.data])
  const hasNegative = (v: PriceListVariant) => !!header && v.tiers.some((t) => (tierMargin(header, v, t.unitPrice) ?? 0) < 0)

  const term = normalize(params.search.trim())
  const filtered = variants.filter((v) => {
    if (term && !normalize(`${v.displayName} ${v.sku}`).includes(term)) return false
    if (scope === 'priced' && v.tiers.length === 0) return false
    if (scope === 'unpriced' && v.tiers.length > 0) return false
    if (scope === 'negative' && !hasNegative(v)) return false
    return true
  })
  const pageRows = filtered.slice((params.page - 1) * params.pageSize, params.page * params.pageSize)

  if (!Number.isFinite(listId) || listId <= 0) {
    return <NotFound />
  }
  if (detail.isLoading) return <PageSkeleton />
  if (detail.isError || !header) {
    return (
      <div>
        <PageHeader title="Fiyat listesi" back={{ to: '/settings/price-lists', label: 'Fiyat listeleri' }} />
        <div className="rounded-xl border bg-card shadow-soft">
          <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
        </div>
      </div>
    )
  }

  const pricedCount = variants.filter((v) => v.tiers.length > 0).length
  const tierCount = variants.reduce((s, v) => s + v.tiers.length, 0)
  const negativeCount = showCost ? variants.filter(hasNegative).length : 0
  const baseLabel = `${header.type === 'Wholesale' ? 'Toptan taban' : 'Perakende'} (${header.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'})`

  const columns: DataColumn<PriceListVariant>[] = [
    {
      key: 'variant',
      header: 'Ürün',
      mobile: 'title',
      cell: (v) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{v.displayName}</div>
          <div className="text-xs text-muted-foreground">{v.sku}</div>
        </div>
      ),
    },
    {
      key: 'base',
      header: 'Liste fiyatı',
      align: 'right',
      label: baseLabel,
      hideBelow: 'md',
      cell: (v) => <span className="tabular">{formatMoney(basePrice(header, v))}</span>,
    },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Maliyet',
          align: 'right' as const,
          hideBelow: 'lg' as const,
          label: 'Maliyet (KDV hariç)',
          cell: (v: PriceListVariant) => <span className="text-muted-foreground tabular">{formatMoney(v.unitCost)}</span>,
        }]
      : []),
    {
      key: 'tiers',
      header: 'Kademeler',
      mobile: 'subtitle',
      cell: (v) =>
        v.tiers.length === 0 ? (
          <span className="text-xs text-muted-foreground">Bu listede fiyatı yok</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {v.tiers.map((t) => {
              const m = showCost ? tierMargin(header, v, t.unitPrice) : null
              return (
                <span
                  key={t.id}
                  title={m !== null ? `Marj ${formatPercent(m, 1)}` : undefined}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] whitespace-nowrap tabular',
                    m !== null && m < 0 && 'border-danger/30 bg-danger-soft text-danger',
                  )}
                >
                  <span className="text-muted-foreground">{t.range}</span>
                  <span className="font-medium">{formatMoney(t.unitPrice)}</span>
                </span>
              )
            })}
          </div>
        ),
    },
    ...(showCost
      ? [{
          key: 'margin',
          header: 'En düşük marj',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          cell: (v: PriceListVariant) => {
            const margins = v.tiers.map((t) => tierMargin(header, v, t.unitPrice)).filter((m): m is number => m !== null)
            if (margins.length === 0) return <span className="text-muted-foreground">—</span>
            const min = Math.min(...margins)
            return <span className={cn('tabular', min < 0 && 'font-medium text-danger')}>{formatPercent(min, 1)}</span>
          },
        }]
      : []),
    {
      key: 'action',
      header: <span className="sr-only">İşlem</span>,
      align: 'right',
      mobile: 'value',
      cell: (v) => (
        <Button
          variant={v.tiers.length ? 'ghost' : 'outline'}
          size="sm"
          onClick={(e) => {
            e.stopPropagation()
            setEditing(v)
          }}
        >
          {v.tiers.length ? <Pencil /> : <Plus />} {v.tiers.length ? 'Düzenle' : 'Ekle'}
        </Button>
      ),
    },
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title={header.name}
        back={{ to: '/settings/price-lists', label: 'Fiyat listeleri' }}
        badge={
          <div className="flex flex-wrap gap-1.5">
            <StatusBadge tone={header.type === 'Wholesale' ? 'info' : 'neutral'} dot={false}>{priceListTypeLabels[header.type]}</StatusBadge>
            {header.isDefault && <StatusBadge tone="gold" dot={false}>Varsayılan</StatusBadge>}
            <StatusBadge tone="muted" dot={false}>{header.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'}</StatusBadge>
            {!header.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
          </div>
        }
        description={header.description ?? 'Miktar kademeli birim fiyatlar. Siparişte adet eşiğine göre uygun kademe otomatik seçilir.'}
        actions={
          <>
            <Button variant="outline" onClick={() => setListDialog(true)}>
              <Pencil /> Listeyi düzenle
            </Button>
            <Button onClick={() => setBulkOpen(true)}>
              <Wand2 /> Toplu kademe oluştur
            </Button>
          </>
        }
      />

      <div className={cn('grid grid-cols-2 gap-3', showCost ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
        <MiniStat label="Fiyatı tanımlı ürün" value={`${formatNumber(pricedCount)} / ${formatNumber(variants.length)}`} />
        <MiniStat label="Kademe sayısı" value={formatNumber(tierCount)} />
        <MiniStat label="Bağlı müşteri" value={formatNumber(header.customerCount)} />
        {showCost && <MiniStat label="Maliyet altında kademesi olan" value={formatNumber(negativeCount)} tone={negativeCount > 0 ? 'danger' : 'success'} />}
      </div>

      <FilterBar className="mb-0">
        <SearchInput value={params.search} onChange={params.setSearch} placeholder="Ürün adı veya SKU…" />
        <SelectField
          className="sm:w-56"
          value={scope === 'all' ? null : scope}
          onChange={(v) => params.setFilter('scope', v)}
          emptyLabel="Tüm ürünler"
          options={[
            { value: 'priced', label: 'Bu listede fiyatı olanlar' },
            { value: 'unpriced', label: 'Fiyatı olmayanlar' },
            ...(showCost ? [{ value: 'negative', label: 'Maliyet altında kalanlar' }] : []),
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={pageRows}
        getRowId={(v) => v.productVariantId}
        onRowClick={(v) => setEditing(v)}
        rowClassName={(v) => (showCost && hasNegative(v) ? 'bg-danger-soft/40' : undefined)}
        pagination={{
          page: params.page,
          pageSize: params.pageSize,
          total: filtered.length,
          onPageChange: params.setPage,
          onPageSizeChange: params.setPageSize,
        }}
        empty={{
          icon: Tags,
          title: term || scope !== 'all' ? 'Filtreye uyan ürün yok.' : 'Aktif ürün bulunmuyor.',
          description: term || scope !== 'all' ? 'Aramayı ya da filtreyi değiştirin.' : undefined,
        }}
      />

      <TierDialog list={header} variant={editing} showCost={showCost} onOpenChange={(open) => !open && setEditing(null)} />
      <BulkTierDialog open={bulkOpen} onOpenChange={setBulkOpen} list={header} variants={variants} filtered={filtered} filterActive={!!term || scope !== 'all'} />
      <PriceListDialog open={listDialog} list={header} onOpenChange={setListDialog} />
    </div>
  )
}

function NotFound() {
  return (
    <div>
      <PageHeader title="Fiyat listesi bulunamadı" back={{ to: '/settings/price-lists', label: 'Fiyat listeleri' }} />
    </div>
  )
}

/** Sunucunun döndürdüğü güncel varyantı önbellekteki liste detayına yazar. */
function patchVariant(listId: number, updated: PriceListVariant) {
  queryClient.setQueryData<PriceListDetail>([keys.priceLists, listId], (prev) =>
    prev ? { ...prev, variants: prev.variants.map((v) => (v.productVariantId === updated.productVariantId ? updated : v)) } : prev,
  )
}

// ---------------- Kademe düzenleme ----------------

/** Boş (null) sayı alanını Türkçe mesajla reddeder; çıktı tipi number olur. */
const requiredNumber = (message: string) =>
  z.number().nullable().transform((v, ctx) => {
    if (v === null) {
      ctx.addIssue({ code: 'custom', message })
      return z.NEVER
    }
    return v
  })

const tierRowSchema = z.object({
  minQuantity: requiredNumber('Adet girin.').pipe(z.number().int('Tam sayı olmalı.').min(1, 'En az 1.')),
  unitPrice: requiredNumber('Fiyat girin.').pipe(z.number().min(0, 'Fiyat negatif olamaz.')),
})
const tiersSchema = z.object({
  tiers: z.array(tierRowSchema).superRefine((rows, ctx) => {
    for (let i = 1; i < rows.length; i++) {
      if (rows[i].minQuantity <= rows[i - 1].minQuantity) {
        ctx.addIssue({
          code: 'custom',
          path: [i, 'minQuantity'],
          message: rows[i].minQuantity === rows[i - 1].minQuantity ? 'Bu adet eşiği tekrar ediyor.' : 'Kademeler artan sırada olmalı.',
        })
      }
    }
  }),
})
type TierForm = z.input<typeof tiersSchema>
type TierFormValid = z.output<typeof tiersSchema>

function TierDialog({ list, variant, showCost, onOpenChange }: { list: PriceList; variant: PriceListVariant | null; showCost: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={!!variant} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        {variant && <TierEditor key={variant.productVariantId} list={list} variant={variant} showCost={showCost} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function TierEditor({ list, variant, showCost, onClose }: { list: PriceList; variant: PriceListVariant; showCost: boolean; onClose: () => void }) {
  const confirm = useConfirm()
  const base = basePrice(list, variant)
  const form = useForm<TierForm, unknown, TierFormValid>({
    resolver: zodResolver(tiersSchema),
    defaultValues: {
      tiers: variant.tiers.length
        ? variant.tiers.map((t) => ({ minQuantity: t.minQuantity, unitPrice: t.unitPrice }))
        : [{ minQuantity: 1, unitPrice: base }],
    },
  })
  const { fields, append, remove, replace } = useFieldArray({ control: form.control, name: 'tiers' })
  const rows = useWatch({ control: form.control, name: 'tiers' })
  const outOfOrder = rows.some((r, i) => i > 0 && r.minQuantity !== null && rows[i - 1].minQuantity !== null && r.minQuantity <= rows[i - 1].minQuantity!)
  const negative = showCost && rows.some((r) => r.unitPrice !== null && (tierMargin(list, variant, r.unitPrice) ?? 0) < 0)
  const rootError = form.formState.errors.tiers?.root?.message ?? form.formState.errors.tiers?.message

  const save = async (tiers: { minQuantity: number; unitPrice: number }[]) => {
    try {
      const updated = await pricingApi.setTiers(list.id, variant.productVariantId, tiers.map((t) => ({ minQuantity: t.minQuantity, unitPrice: money(t.unitPrice) })))
      patchVariant(list.id, updated)
      toast.success(tiers.length ? `${variant.displayName} kademeleri kaydedildi.` : `${variant.displayName} bu listeden kaldırıldı.`)
      await invalidateBusinessData()
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.errors) form.setError('tiers', { message: Object.values(e.errors)[0]?.[0] })
      toast.error(errorMessage(e))
    }
  }

  const submit = form.handleSubmit((v) => save(v.tiers))

  const removeAll = async () => {
    if (await confirm({
      title: 'Tüm kademeler kaldırılsın mı?',
      description: `${variant.displayName} bu listede fiyatsız kalır; siparişte ürün kartındaki taban fiyat kullanılır.`,
      confirmText: 'Kademeleri kaldır',
      destructive: true,
    })) await save([])
  }

  const addRow = () => {
    const last = rows.at(-1)
    const nextQty = last?.minQuantity ? (last.minQuantity < 10 ? 10 : last.minQuantity * 2) : 1
    append({ minQuantity: nextQty, unitPrice: last?.unitPrice ?? base })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Kademe fiyatları</DialogTitle>
        <DialogDescription>
          {variant.displayName} · {variant.sku} — {list.name} ({list.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'})
        </DialogDescription>
      </DialogHeader>

      <dl className="grid grid-cols-2 gap-3 rounded-lg border bg-surface/60 p-3 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Liste fiyatı</dt>
          <dd className="font-medium tabular">{formatMoney(base)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Perakende (KDV dahil)</dt>
          <dd className="font-medium tabular">{formatMoney(variant.retailPrice)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">KDV oranı</dt>
          <dd className="font-medium tabular">%{formatNumber(variant.vatRate)}</dd>
        </div>
        {showCost && (
          <div>
            <dt className="text-muted-foreground">Maliyet (KDV hariç)</dt>
            <dd className="font-medium tabular">{formatMoney(variant.unitCost)}</dd>
          </div>
        )}
      </dl>

      <form onSubmit={submit} className="space-y-3" noValidate>
        {fields.length === 0 ? (
          <p className="rounded-lg border border-dashed py-6 text-center text-sm text-muted-foreground">
            Kademe yok. Kaydederseniz ürün bu listeden kaldırılır.
          </p>
        ) : (
          <ul className="space-y-2">
            {fields.map((field, index) => (
              <TierRow
                key={field.id}
                index={index}
                control={form.control}
                list={list}
                variant={variant}
                base={base}
                showCost={showCost}
                nextMin={rows[index + 1]?.minQuantity ?? null}
                error={form.formState.errors.tiers?.[index]}
                onRemove={() => remove(index)}
              />
            ))}
          </ul>
        )}

        {(outOfOrder || rootError) && (
          <p className="flex flex-wrap items-center gap-2 text-xs text-danger">
            {rootError ?? 'Kademeler artan sırada ve tekrarsız olmalı.'}
            {outOfOrder && (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => replace([...rows].sort((a, b) => (a.minQuantity ?? 0) - (b.minQuantity ?? 0)))}
              >
                <ArrowDownUp /> Adede göre sırala
              </Button>
            )}
          </p>
        )}
        {negative && (
          <Alert variant="destructive" className="border-danger/30 bg-danger-soft">
            <AlertTriangle />
            <AlertTitle>Maliyetin altında kademe var.</AlertTitle>
            <AlertDescription>Kırmızı işaretli kademelerde birim fiyat, KDV hariç maliyetin altında. Kaydetmeden önce kontrol edin.</AlertDescription>
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" onClick={addRow} disabled={fields.length >= 12}>
            <Plus /> Kademe ekle
          </Button>
          {variant.tiers.length > 0 && (
            <Button type="button" variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => void removeAll()} disabled={form.formState.isSubmitting}>
              <Trash2 /> Listeden kaldır
            </Button>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={form.formState.isSubmitting || fields.length === 0 || !form.formState.isDirty && variant.tiers.length > 0}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
            Kaydet
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function TierRow({ index, control, list, variant, base, showCost, nextMin, error, onRemove }: {
  index: number
  control: Control<TierForm, unknown, TierFormValid>
  list: PriceList
  variant: PriceListVariant
  base: number
  showCost: boolean
  nextMin: number | null
  error?: { minQuantity?: { message?: string }; unitPrice?: { message?: string } }
  onRemove: () => void
}) {
  const row = useWatch({ control, name: `tiers.${index}` })
  const margin = showCost && row?.unitPrice !== null && row?.unitPrice !== undefined ? tierMargin(list, variant, row.unitPrice) : null
  const range = row?.minQuantity ? (nextMin && nextMin > row.minQuantity ? `${row.minQuantity}–${nextMin - 1} adet` : `${row.minQuantity}+ adet`) : '—'
  return (
    <li className={cn('grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg border p-3 sm:grid-cols-[8rem_9.5rem_1fr_auto] sm:items-start', margin !== null && margin < 0 && 'border-danger/30 bg-danger-soft/50')}>
      <Field label="Min. adet" error={error?.minQuantity?.message} className="space-y-1">
        <Controller
          control={control}
          name={`tiers.${index}.minQuantity`}
          render={({ field }) => <NumberInput value={field.value} onChange={(v) => field.onChange(v === null ? null : Math.round(v))} decimals={0} min={1} invalid={!!error?.minQuantity} />}
        />
      </Field>
      <Field label="Birim fiyat" error={error?.unitPrice?.message} className="space-y-1">
        <Controller
          control={control}
          name={`tiers.${index}.unitPrice`}
          render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} prefix="₺" min={0} invalid={!!error?.unitPrice} />}
        />
      </Field>
      <div className="col-span-2 grid grid-cols-3 gap-2 text-xs sm:col-span-1 sm:pt-6">
        <div className="min-w-0">
          <div className="text-muted-foreground">Aralık</div>
          <div className="truncate font-medium tabular">{range}</div>
        </div>
        <div className="min-w-0">
          <div className="text-muted-foreground">Liste fiyatına göre</div>
          <div className="truncate">{row?.unitPrice !== null && row?.unitPrice !== undefined ? <DiscountText value={discountPercent(base, row.unitPrice)} /> : '—'}</div>
        </div>
        {showCost && (
          <div className="min-w-0">
            <div className="text-muted-foreground">Marj</div>
            <div className={cn('font-medium tabular', margin !== null && margin < 0 && 'text-danger')}>
              {margin !== null && margin < 0 && <AlertTriangle className="mr-0.5 inline size-3 align-[-2px]" />}
              {formatPercent(margin, 1)}
            </div>
          </div>
        )}
      </div>
      <div className="col-span-2 flex justify-end sm:col-span-1 sm:pt-6">
        <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} aria-label={`${index + 1}. kademeyi sil`}>
          <Trash2 />
        </Button>
      </div>
    </li>
  )
}

// ---------------- Toplu kademe ----------------

const bulkSchema = z.object({
  rules: z
    .array(
      z.object({
        minQuantity: requiredNumber('Adet girin.').pipe(z.number().int('Tam sayı olmalı.').min(1, 'En az 1.')),
        discountPercent: requiredNumber('Oran girin.').pipe(z.number().min(-100, 'En az −100.').max(99, 'En fazla 99.')),
      }),
    )
    .min(1, 'En az bir kademe girin.')
    .superRefine((rows, ctx) => {
      for (let i = 1; i < rows.length; i++) {
        if (rows[i].minQuantity <= rows[i - 1].minQuantity) {
          ctx.addIssue({ code: 'custom', path: [i, 'minQuantity'], message: 'Artan sırada ve tekrarsız olmalı.' })
        }
      }
    }),
  basis: z.enum(['Wholesale', 'RetailNet']),
  roundTo: z.number(),
  scope: z.enum(['priced', 'filtered', 'all']),
})
type BulkForm = z.input<typeof bulkSchema>
type BulkValid = z.output<typeof bulkSchema>

const DEFAULT_RULES = [
  { minQuantity: 1, discountPercent: 0 },
  { minQuantity: 10, discountPercent: 3 },
  { minQuantity: 50, discountPercent: 8 },
  { minQuantity: 100, discountPercent: 12 },
  { minQuantity: 250, discountPercent: 18 },
]

/** Backend ApplyBulkTiersAsync ile aynı hesap: taban × (1 − indirim), isteğe bağlı yuvarlama, kuruşa yuvarlama. */
function bulkPrice(list: PriceList, v: PriceListVariant, basis: 'Wholesale' | 'RetailNet', discount: number, roundTo: number) {
  let b = basis === 'RetailNet' ? removeVat(v.retailPrice, v.vatRate) : v.wholesalePrice
  if (list.pricesIncludeVat) b = basis === 'RetailNet' ? v.retailPrice : addVat(v.wholesalePrice, v.vatRate)
  let price = b * (1 - discount / 100)
  if (roundTo > 0) price = (Math.sign(price) * Math.round(Math.abs(price) / roundTo)) * roundTo
  return money(price)
}

function BulkTierDialog({ open, onOpenChange, list, variants, filtered, filterActive }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  list: PriceList
  variants: PriceListVariant[]
  filtered: PriceListVariant[]
  filterActive: boolean
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        {open && <BulkTierForm list={list} variants={variants} filtered={filtered} filterActive={filterActive} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function BulkTierForm({ list, variants, filtered, filterActive, onClose }: {
  list: PriceList
  variants: PriceListVariant[]
  filtered: PriceListVariant[]
  filterActive: boolean
  onClose: () => void
}) {
  const confirm = useConfirm()
  const { can } = useAuth()
  const priced = variants.filter((v) => v.tiers.length > 0)
  const form = useForm<BulkForm, unknown, BulkValid>({
    resolver: zodResolver(bulkSchema),
    defaultValues: { rules: DEFAULT_RULES, basis: list.type === 'Wholesale' ? 'Wholesale' : 'RetailNet', roundTo: 0, scope: priced.length ? 'priced' : 'all' },
  })
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'rules' })
  const values = useWatch({ control: form.control })
  const scopeVariants = values.scope === 'priced' ? priced : values.scope === 'filtered' ? filtered : variants
  const sample = scopeVariants[0]
  const errors = form.formState.errors

  const submit = form.handleSubmit(async (v) => {
    const target = v.scope === 'priced' ? priced : v.scope === 'filtered' ? filtered : variants
    if (target.length === 0) {
      toast.error('Kapsamda ürün yok.')
      return
    }
    const ok = await confirm({
      title: `${formatNumber(target.length)} ürünün kademeleri yeniden oluşturulsun mu?`,
      description: `Bu listede kapsamdaki ürünlerin mevcut tüm kademeleri silinip ${v.rules.length} yeni kademe yazılır. Diğer listeler etkilenmez.`,
      confirmText: 'Kademeleri oluştur',
      destructive: true,
    })
    if (!ok) return
    try {
      const result = await pricingApi.bulkTiers(list.id, {
        rules: v.rules,
        basis: v.basis,
        roundTo: v.roundTo,
        productVariantIds: v.scope === 'all' ? null : target.map((t) => t.productVariantId),
      })
      toast.success(`${formatNumber(result.updatedVariants)} ürünün kademeleri oluşturuldu.`)
      await queryClient.invalidateQueries({ queryKey: [keys.priceLists] })
      await invalidateBusinessData()
      onClose()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  })

  const scopeOptions = [
    { value: 'priced', label: `Bu listede fiyatı olanlar (${priced.length})` },
    ...(filterActive ? [{ value: 'filtered', label: `Ekranda filtrelenenler (${filtered.length})` }] : []),
    { value: 'all', label: `Tüm aktif ürünler (${variants.length})` },
  ]

  return (
    <>
      <DialogHeader>
        <DialogTitle>Toplu kademe oluştur</DialogTitle>
        <DialogDescription>
          Taban fiyattan yüzde indirimle her ürün için kademe üretir. Eksi indirim fiyatı artırır (ör. −5 = %5 zam).
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Taban fiyat">
            <Controller
              control={form.control}
              name="basis"
              render={({ field }) => (
                <SelectField
                  value={field.value}
                  onChange={(v) => field.onChange(v ?? 'Wholesale')}
                  options={[
                    { value: 'Wholesale', label: 'Toptan taban fiyatı' },
                    { value: 'RetailNet', label: 'Perakende fiyatı' },
                  ]}
                />
              )}
            />
          </Field>
          <Field label="Yuvarlama">
            <Controller
              control={form.control}
              name="roundTo"
              render={({ field }) => (
                <SelectField
                  value={String(field.value)}
                  onChange={(v) => field.onChange(Number(v ?? 0))}
                  options={[
                    { value: '0', label: 'Yok (kuruş)' },
                    { value: '0.5', label: '0,50 ₺' },
                    { value: '1', label: '1 ₺' },
                    { value: '5', label: '5 ₺' },
                    { value: '10', label: '10 ₺' },
                  ]}
                />
              )}
            />
          </Field>
          <Field label="Kapsam">
            <Controller
              control={form.control}
              name="scope"
              render={({ field }) => <SelectField value={field.value} onChange={(v) => field.onChange(v ?? 'priced')} options={scopeOptions} />}
            />
          </Field>
        </div>
        <p className="text-xs text-muted-foreground">
          Taban fiyat listenin KDV esasına çevrilir ({list.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'}); toptan taban KDV hariç, perakende fiyat KDV dahil
          tutulur.
        </p>

        <div className="overflow-x-auto rounded-lg border scrollbar-thin">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="bg-surface/70 text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="h-9 px-3 text-left font-medium">Min. adet</th>
                <th className="px-3 text-left font-medium">İndirim %</th>
                <th className="px-3 text-right font-medium">Örnek: {sample ? sample.displayName : '—'}</th>
                <th className="w-10 px-2"><span className="sr-only">Sil</span></th>
              </tr>
            </thead>
            <tbody>
              {fields.map((field, index) => {
                const rule = values.rules?.[index]
                const price = sample && rule?.discountPercent !== null && rule?.discountPercent !== undefined
                  ? bulkPrice(list, sample, values.basis ?? 'Wholesale', rule.discountPercent, values.roundTo ?? 0)
                  : null
                const m = price !== null && sample && can(P.CostsView) ? tierMargin(list, sample, price) : null
                const rowErr = errors.rules?.[index]
                return (
                  <tr key={field.id} className="border-b align-top last:border-0">
                    <td className="px-3 py-2">
                      <Controller
                        control={form.control}
                        name={`rules.${index}.minQuantity`}
                        render={({ field: f }) => <NumberInput value={f.value} onChange={(v) => f.onChange(v === null ? null : Math.round(v))} decimals={0} min={1} invalid={!!rowErr?.minQuantity} className="w-28" />}
                      />
                      {rowErr?.minQuantity && <p className="mt-1 text-xs text-danger">{rowErr.minQuantity.message}</p>}
                    </td>
                    <td className="px-3 py-2">
                      <Controller
                        control={form.control}
                        name={`rules.${index}.discountPercent`}
                        render={({ field: f }) => <NumberInput value={f.value} onChange={f.onChange} suffix="%" invalid={!!rowErr?.discountPercent} className="w-28" />}
                      />
                      {rowErr?.discountPercent && <p className="mt-1 text-xs text-danger">{rowErr.discountPercent.message}</p>}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="pt-2 font-medium tabular">{formatMoney(price)}</div>
                      {m !== null && <div className={cn('text-xs tabular', m < 0 ? 'text-danger' : 'text-muted-foreground')}>marj {formatPercent(m, 1)}</div>}
                    </td>
                    <td className="px-2 py-2">
                      <Button type="button" variant="ghost" size="icon-sm" onClick={() => remove(index)} disabled={fields.length <= 1} aria-label="Kademeyi sil" className="mt-0.5">
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {errors.rules?.root?.message && <p className="text-xs text-danger">{errors.rules.root.message}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={fields.length >= 10}
            onClick={() => {
              const last = values.rules?.at(-1)
              append({ minQuantity: (last?.minQuantity ?? 1) * 2, discountPercent: Math.min(99, (last?.discountPercent ?? 0) + 5) })
            }}
          >
            <Plus /> Kademe ekle
          </Button>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Layers className="size-3.5" /> {formatNumber(scopeVariants.length)} ürün etkilenecek
          </span>
        </div>

        <Alert className="border-warning/30 bg-warning-soft">
          <Sparkles className="text-warning" />
          <AlertDescription className="text-warning">
            Kapsamdaki ürünlerin bu listedeki mevcut kademeleri silinip yeniden yazılır. Tek tek düzenlenmiş özel kademeler kaybolur.
          </AlertDescription>
        </Alert>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={form.formState.isSubmitting || scopeVariants.length === 0}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
            Kademeleri oluştur
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
