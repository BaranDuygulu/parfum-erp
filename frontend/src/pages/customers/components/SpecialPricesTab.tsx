import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Info, Loader2, Pencil, Plus, Tag, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { StatusBadge } from '@/components/data/badges'
import { SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { DatePicker, Field, NumberInput } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatPercent, toIsoDate } from '@/lib/format'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, pricingApi } from '@/services'
import type { CustomerDetail, SpecialPrice } from '@/types'

/**
 * Müşteriye özel fiyatlar (toptan). Backend fiyat çözümleme sırası:
 * 1) müşteriye özel fiyat → 2) müşterinin fiyat listesindeki miktar kademesi → 3) varsayılan toptan liste kademesi
 * → 4) ürün kartındaki taban toptan fiyatı. Süresi geçen özel fiyat uygulanmaz.
 */
export function SpecialPricesTab({ customer }: { customer: CustomerDetail }) {
  const { can } = useAuth()
  const confirm = useConfirm()
  const canEdit = can(P.PricingManage)
  const [dialog, setDialog] = useState<{ open: boolean; row: SpecialPrice | null }>({ open: false, row: null })

  const prices = useQuery({ queryKey: [keys.customers, customer.id, 'special-prices'], queryFn: () => pricingApi.specialPrices(customer.id) })
  const rows = prices.data ?? []

  const remove = useMutation({
    mutationFn: (row: SpecialPrice) => pricingApi.removeSpecialPrice(customer.id, row.productVariantId),
    onSuccess: async (_, row) => {
      toast.success(`${row.displayName} için özel fiyat kaldırıldı.`)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const askRemove = async (row: SpecialPrice) => {
    const ok = await confirm({
      title: 'Özel fiyat kaldırılsın mı?',
      description: `${row.displayName} için ${formatMoney(row.unitPrice)} özel fiyatı kaldırılır. Bundan sonraki siparişlerde fiyat listesindeki kademe fiyatı uygulanır; geçmiş siparişler değişmez.`,
      confirmText: 'Kaldır',
      destructive: true,
    })
    if (ok) remove.mutate(row)
  }

  return (
    <div className="space-y-4">
      <div className="flex gap-2.5 rounded-xl border bg-surface/60 px-4 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        <p>
          <span className="font-medium text-foreground">Öncelik:</span> süresi geçmemiş bir özel fiyat varsa sipariş miktarından bağımsız olarak
          fiyat listesindeki kademe fiyatlarının önüne geçer. Özel fiyat yoksa sırasıyla müşterinin fiyat listesindeki miktar kademesi
          ({customer.priceListName ?? 'atanmamış'}), varsayılan toptan liste kademesi ve ürün kartındaki taban toptan fiyat uygulanır.
          “Liste fiyatı” ürün kartındaki taban toptan fiyattır (KDV hariç).
        </p>
      </div>

      <SectionCard
        title="Özel fiyatlar"
        description={prices.data ? `${rows.length} ürün${rows.some((r) => r.isExpired) ? ` · ${rows.filter((r) => r.isExpired).length} süresi geçmiş` : ''}` : undefined}
        actions={
          canEdit && (
            <Button size="sm" onClick={() => setDialog({ open: true, row: null })}>
              <Plus /> Özel fiyat ekle
            </Button>
          )
        }
        flush
      >
        {prices.isError && !prices.data ? (
          <ErrorState message={errorMessage(prices.error)} onRetry={() => void prices.refetch()} />
        ) : !prices.data ? (
          <TableSkeleton rows={4} columns={5} />
        ) : rows.length === 0 ? (
          <EmptyState
            compact
            icon={Tag}
            title="Bu müşteriye özel fiyat tanımlı değil."
            description="Siparişlerde fiyat listesindeki miktar kademeleri uygulanır."
            action={canEdit ? <Button size="sm" variant="outline" onClick={() => setDialog({ open: true, row: null })}><Plus /> Özel fiyat ekle</Button> : undefined}
          />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block scrollbar-thin">
              <table className="w-full text-sm">
                <thead className="bg-surface/70">
                  <tr className="border-b text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    <th className="h-10 px-4 text-left">Ürün</th>
                    <th className="h-10 px-4 text-right">Liste fiyatı</th>
                    <th className="h-10 px-4 text-right">Özel fiyat</th>
                    <th className="h-10 px-4 text-right">Fark</th>
                    <th className="hidden h-10 px-4 text-left lg:table-cell">Geçerlilik</th>
                    <th className="hidden h-10 px-4 text-left xl:table-cell">Not</th>
                    {canEdit && <th className="h-10 w-24 px-4" />}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={cn('border-b last:border-0 hover:bg-muted/40', r.isExpired && 'opacity-60')}>
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{r.displayName}</div>
                        <div className="text-xs text-muted-foreground">{r.sku}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right text-muted-foreground tabular">{formatMoney(r.listPrice)}</td>
                      <td className="px-4 py-2.5 text-right font-medium tabular">{formatMoney(r.unitPrice)}</td>
                      <td className="px-4 py-2.5 text-right"><Diff percent={r.discountPercent} /></td>
                      <td className="hidden px-4 py-2.5 lg:table-cell"><Validity row={r} /></td>
                      <td className="hidden max-w-56 truncate px-4 py-2.5 text-muted-foreground xl:table-cell" title={r.note ?? undefined}>{r.note || '—'}</td>
                      {canEdit && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <Button variant="ghost" size="icon-sm" aria-label="Düzenle" onClick={() => setDialog({ open: true, row: r })}><Pencil /></Button>
                          <Button variant="ghost" size="icon-sm" aria-label="Kaldır" disabled={remove.isPending} onClick={() => void askRemove(r)}><Trash2 /></Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y md:hidden">
              {rows.map((r) => (
                <li key={r.id} className={cn('px-4 py-3 text-sm', r.isExpired && 'opacity-60')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{r.displayName}</div>
                      <div className="text-xs text-muted-foreground">{r.sku}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-medium tabular">{formatMoney(r.unitPrice)}</div>
                      <div className="text-xs text-muted-foreground tabular line-through">{formatMoney(r.listPrice)}</div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2"><Diff percent={r.discountPercent} /><Validity row={r} /></div>
                    {canEdit && (
                      <div className="flex">
                        <Button variant="ghost" size="icon-sm" aria-label="Düzenle" onClick={() => setDialog({ open: true, row: r })}><Pencil /></Button>
                        <Button variant="ghost" size="icon-sm" aria-label="Kaldır" disabled={remove.isPending} onClick={() => void askRemove(r)}><Trash2 /></Button>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </SectionCard>
      {!canEdit && <p className="text-xs text-muted-foreground">Özel fiyatları yalnızca fiyat yönetimi yetkisi olan kullanıcılar değiştirebilir.</p>}

      <SpecialPriceDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((s) => ({ ...s, open }))}
        customerId={customer.id}
        row={dialog.row}
        existing={rows}
      />
    </div>
  )
}

function Diff({ percent }: { percent: number | null }) {
  if (percent === null) return <span className="text-muted-foreground">—</span>
  if (Math.abs(percent) < 0.05) return <span className="text-xs text-muted-foreground">liste fiyatı</span>
  return percent > 0 ? (
    <StatusBadge tone="success" dot={false}>{formatPercent(percent, 1)} indirim</StatusBadge>
  ) : (
    <StatusBadge tone="warning" dot={false}>{formatPercent(-percent, 1)} fazla</StatusBadge>
  )
}

function Validity({ row }: { row: SpecialPrice }) {
  if (row.isExpired) return <StatusBadge tone="danger">Süresi geçti · {formatDate(row.validUntil)}</StatusBadge>
  if (row.validUntil) return <span className="text-xs text-muted-foreground">{formatDate(row.validUntil)} tarihine kadar</span>
  return <span className="text-xs text-muted-foreground">Süresiz</span>
}

const schema = z
  .object({
    variantId: z.number().nullable(),
    unitPrice: z.number().nullable(),
    validUntil: z.string().nullable(),
    note: z.string().trim().max(500, 'En fazla 500 karakter.'),
  })
  .superRefine((v, ctx) => {
    if (!v.variantId) ctx.addIssue({ code: 'custom', path: ['variantId'], message: 'Ürün seçin.' })
    if (!v.unitPrice || v.unitPrice <= 0) ctx.addIssue({ code: 'custom', path: ['unitPrice'], message: 'Özel fiyat sıfırdan büyük olmalı.' })
    if (v.validUntil && v.validUntil < toIsoDate(new Date())) ctx.addIssue({ code: 'custom', path: ['validUntil'], message: 'Geçerlilik tarihi bugünden önce olamaz.' })
  })
type Values = z.infer<typeof schema>

function SpecialPriceDialog({ open, onOpenChange, customerId, row, existing }: {
  open: boolean; onOpenChange: (open: boolean) => void; customerId: number; row: SpecialPrice | null; existing: SpecialPrice[]
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{row ? 'Özel fiyatı düzenle' : 'Özel fiyat ekle'}</DialogTitle>
          <DialogDescription>Bu müşteriye verilen siparişlerde seçilen ürün, miktardan bağımsız olarak bu fiyattan (KDV hariç) satılır.</DialogDescription>
        </DialogHeader>
        {/* İçerik diyalog her açıldığında yeniden kurulur; form varsayılanları satırdan gelir. */}
        <SpecialPriceForm key={row?.id ?? 'new'} customerId={customerId} row={row} existing={existing} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function SpecialPriceForm({ customerId, row, existing, onDone }: { customerId: number; row: SpecialPrice | null; existing: SpecialPrice[]; onDone: () => void }) {
  const { can } = useAuth()
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: row
      ? { variantId: row.productVariantId, unitPrice: row.unitPrice, validUntil: row.validUntil, note: row.note ?? '' }
      : { variantId: null, unitPrice: null, validUntil: null, note: '' },
  })
  const errors = form.formState.errors
  const [variant, setVariant] = useState<{ label: string; listPrice: number } | null>(row ? { label: row.displayName, listPrice: row.listPrice } : null)
  const unitPrice = useWatch({ control: form.control, name: 'unitPrice' })
  const variantId = useWatch({ control: form.control, name: 'variantId' })
  const duplicate = !row && variantId ? existing.find((e) => e.productVariantId === variantId) : undefined

  const mutation = useMutation({
    mutationFn: (v: Values) => pricingApi.setSpecialPrice(customerId, v.variantId!, { unitPrice: v.unitPrice!, validUntil: v.validUntil, note: v.note.trim() || null }),
    onSuccess: async (saved) => {
      toast.success(`${saved.displayName}: özel fiyat ${formatMoney(saved.unitPrice)} olarak kaydedildi.`)
      await invalidateBusinessData()
      onDone()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.errors?.unitPrice?.[0]) form.setError('unitPrice', { message: e.errors.unitPrice[0] })
      else toast.error(errorMessage(e))
    },
  })

  const discount = variant && unitPrice && variant.listPrice > 0 ? ((variant.listPrice - unitPrice) / variant.listPrice) * 100 : null

  return (
    <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => mutation.mutate(v))}>
      <Field label="Ürün" required error={errors.variantId?.message} hint={duplicate ? 'Bu ürün için özel fiyat zaten var; kaydederseniz güncellenir.' : undefined}>
        <Controller
          control={form.control}
          name="variantId"
          render={({ field }) => (
            <VariantPicker
              value={field.value}
              selectedLabel={variant?.label ?? null}
              disabled={!!row}
              showCost={can(P.CostsView)}
              invalid={!!errors.variantId}
              onChange={(v) => {
                field.onChange(v?.id ?? null)
                setVariant(v ? { label: v.displayName, listPrice: v.wholesalePrice } : null)
              }}
            />
          )}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Özel fiyat (KDV hariç)"
          required
          error={errors.unitPrice?.message}
          hint={variant ? `Liste fiyatı ${formatMoney(variant.listPrice)}${discount !== null ? ` · ${discount >= 0 ? `${formatPercent(discount, 1)} indirim` : `${formatPercent(-discount, 1)} fazla`}` : ''}` : undefined}
        >
          <Controller
            control={form.control}
            name="unitPrice"
            render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} prefix="₺" min={0} invalid={!!errors.unitPrice} />}
          />
        </Field>
        <Field label="Geçerlilik" hint="Boşsa süresiz" error={errors.validUntil?.message}>
          <Controller control={form.control} name="validUntil" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable placeholder="Süresiz" />} />
        </Field>
      </div>
      <Field label="Not" htmlFor="sp-note" error={errors.note?.message}>
        <Input id="sp-note" placeholder="Örn. 2026 yıllık anlaşma" maxLength={500} {...form.register('note')} />
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>Vazgeç</Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending && <Loader2 className="animate-spin" />}
          Kaydet
        </Button>
      </DialogFooter>
    </form>
  )
}
