import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2, Save } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { LabelBadge } from '@/components/data/badges'
import { PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { ErrorState, PageSkeleton } from '@/components/data/states'
import { CustomerPicker } from '@/components/forms/EntityPicker'
import { DatePicker, Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Textarea } from '@/components/ui/textarea'
import { useDebounce, useHotkey, usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { orderStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { customersApi, keys, ordersApi, pricingApi, variantsApi, warehousesApi } from '@/services'
import type { QuoteRequest, VariantLookup, WholesaleOrderDetail, WholesaleOrderInput } from '@/types'
import { OrderLinesEditor } from './components/OrderLinesEditor'
import { computeLine, lineFromItem, lineFromVariant, validateLine, type OrderLine } from './components/order-form'
import { sumCalc } from './components/order-utils'

/** /orders/new (?customerId=) ve /orders/:id/edit. Düzenleme yalnız taslak/onaylı ve hiç sevk edilmemiş siparişte. */
export default function OrderFormPage() {
  const { id } = useParams()
  const editId = id ? Number(id) : null
  const [params] = useSearchParams()
  const presetCustomerId = Number(params.get('customerId')) || null
  const navigate = useNavigate()
  usePageTitle(editId ? 'Siparişi düzenle' : 'Yeni toptan sipariş')

  const order = useQuery({
    queryKey: [keys.orders, 'detail', editId],
    queryFn: () => ordersApi.get(editId!),
    enabled: !!editId && Number.isInteger(editId) && editId > 0,
  })

  useEffect(() => {
    if (order.data && !order.data.canEdit) {
      toast.info(`${order.data.orderNo} düzenlenemez`, {
        id: 'order-not-editable',
        description: 'Yalnızca taslak veya onaylı ve hiç sevk edilmemiş siparişler düzenlenebilir.',
      })
      navigate(`/orders/${order.data.id}`, { replace: true })
    }
  }, [order.data, navigate])

  if (editId !== null) {
    if (!Number.isInteger(editId) || editId <= 0 || order.isError) {
      return (
        <div>
          <PageHeader title="Siparişi düzenle" back={{ to: '/orders', label: 'Siparişler' }} />
          <div className="rounded-xl border bg-card shadow-soft">
            <ErrorState message={order.isError ? errorMessage(order.error) : 'Geçersiz sipariş.'} onRetry={order.isError ? () => void order.refetch() : undefined} />
          </div>
        </div>
      )
    }
    if (!order.data || !order.data.canEdit) return <PageSkeleton />
    return <OrderForm key={order.data.id} initial={order.data} />
  }
  return <OrderForm key={`new-${presetCustomerId ?? ''}`} presetCustomerId={presetCustomerId} />
}

function OrderForm({ initial, presetCustomerId }: { initial?: WholesaleOrderDetail; presetCustomerId?: number | null }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const canOverride = can(P.PriceOverride)
  const showCost = can(P.CostsView)
  const canSeeCustomer = can(P.CustomersView)
  const isEdit = !!initial
  const willConfirm = !initial || initial.status === 'Draft'

  const [customerId, setCustomerId] = useState<number | null>(initial?.customerId ?? presetCustomerId ?? null)
  const [customerLabel, setCustomerLabel] = useState<string | null>(initial?.customerName ?? null)
  const [priceListId, setPriceListId] = useState<number | null>(initial?.priceListId ?? null)
  const [warehouseId, setWarehouseId] = useState<number | null>(initial?.warehouseId ?? null)
  const [paymentTermDays, setPaymentTermDays] = useState<number | null>(initial?.paymentTermDays ?? null)
  const [requestedDate, setRequestedDate] = useState<string | null>(initial?.requestedDeliveryDate ?? null)
  const [shippingCompany, setShippingCompany] = useState(initial?.shippingCompany ?? '')
  const [shippingAddress, setShippingAddress] = useState(initial?.shippingAddress ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const [lines, setLines] = useState<OrderLine[]>(() => initial?.items.map((i) => lineFromItem(i, canOverride)) ?? [])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<{ title: string; message: string; creditLimit?: boolean } | null>(null)

  // ---- Referans veriler ----
  const customer = useQuery({
    queryKey: [keys.customers, 'detail', customerId],
    queryFn: () => customersApi.get(customerId!),
    enabled: !!customerId && canSeeCustomer,
  })
  const priceLists = useQuery({ queryKey: [keys.priceLists], queryFn: pricingApi.lists, staleTime: 5 * 60_000 })
  const warehouses = useQuery({ queryKey: [keys.warehouses], queryFn: warehousesApi.list, staleTime: 5 * 60_000 })

  // ---- Sunucu fiyat teklifi (özel fiyat → kademe → liste) ----
  const quoteReq = useMemo<QuoteRequest | null>(
    () =>
      lines.length === 0
        ? null
        : { customerId, priceListId, lines: lines.map((l) => ({ productVariantId: l.variantId, quantity: Math.max(1, Math.floor(l.units ?? 0)) })) },
    [customerId, priceListId, lines],
  )
  const debouncedReq = useDebounce(quoteReq, 300)
  const quote = useQuery({
    queryKey: ['pricing-quote', debouncedReq],
    queryFn: () => pricingApi.quote(debouncedReq!),
    enabled: !!debouncedReq,
    placeholderData: keepPreviousData,
  })
  const quotePending = quote.isFetching || JSON.stringify(debouncedReq) !== JSON.stringify(quoteReq)
  const quoteByVariant = useMemo(() => new Map((quote.data?.lines ?? []).map((q) => [q.productVariantId, q])), [quote.data])
  const pricesIncludeVat = quote.data?.pricesIncludeVat ?? initial?.pricesIncludeVat ?? false

  // ---- Depo stoğu + varyant bilgisi (minimum miktar, maliyet) ----
  const variantIds = useMemo(() => [...new Set(lines.map((l) => l.variantId))], [lines])
  const variantQueries = useQueries({
    queries: variantIds.map((vid) => ({
      queryKey: [keys.variants, 'single', vid, warehouseId],
      queryFn: () => variantsApi.get(vid, warehouseId ?? undefined),
      staleTime: 30_000,
    })),
  })
  const variantInfo = new Map<number, VariantLookup | undefined>(variantIds.map((vid, i) => [vid, variantQueries[i]?.data]))

  const rows = lines.map((l) => computeLine({ ...l, minQty: l.minQty ?? variantInfo.get(l.variantId)?.minWholesaleQuantity ?? null }, quoteByVariant.get(l.variantId), pricesIncludeVat))
  const totals = sumCalc(rows.flatMap((r) => (r.calc ? [r.calc] : [])))
  const totalUnits = lines.reduce((s, l) => s + (l.units ?? 0), 0)
  const totalCases = lines.reduce((s, l) => s + (l.caseSize > 0 ? Math.floor((l.units ?? 0) / l.caseSize) : 0), 0)
  const shortLines = rows.filter((r) => {
    const st = variantInfo.get(r.line.variantId)?.stock
    return st !== undefined && (r.line.units ?? 0) > st
  }).length
  const estCost = showCost
    ? rows.reduce<number | null>((s, r) => {
        const c = variantInfo.get(r.line.variantId)?.unitCost
        return s === null || c === null || c === undefined ? null : s + c * (r.line.units ?? 0)
      }, 0)
    : null

  const selectedWarehouse = warehouses.data?.find((w) => w.id === warehouseId)
  const warehouseLabel = selectedWarehouse?.name ?? 'Tüm depolar'
  const creditLimit = customer.data?.creditLimit ?? initial?.customerCreditLimit ?? 0
  const balance = customer.data?.analytics.balance ?? initial?.customerBalance ?? 0
  const projected = balance + totals.total
  const exceedsCredit = creditLimit > 0 && projected > creditLimit

  // ---- Satır işlemleri ----
  const clearError = (...k: string[]) =>
    setErrors((e) => {
      if (!k.some((x) => x in e)) return e
      const next = { ...e }
      for (const x of k) delete next[x]
      return next
    })

  const addLine = (v: VariantLookup) => {
    if (lines.some((l) => l.variantId === v.id)) {
      toast.info(`${v.displayName} zaten siparişte`, { description: 'Mevcut satırın miktarını değiştirin.' })
      return
    }
    queryClient.setQueryData([keys.variants, 'single', v.id, warehouseId], v)
    setLines((ls) => [...ls, lineFromVariant(v)])
    clearError('lines')
  }
  const updateLine = (key: string, patch: Partial<OrderLine>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))
    clearError(key)
    setFormError(null)
  }
  const removeLine = (key: string) => {
    setLines((ls) => ls.filter((l) => l.key !== key))
    clearError(key)
  }

  // ---- Kaydet ----
  const buildInput = (confirm: boolean): WholesaleOrderInput => ({
    customerId: customerId!,
    warehouseId,
    priceListId,
    requestedDeliveryDate: requestedDate,
    paymentTermDays,
    shippingAddress: shippingAddress.trim() || null,
    shippingCompany: shippingCompany.trim() || null,
    notes: notes.trim() || null,
    confirm,
    lines: lines.map((l) => ({
      productVariantId: l.variantId,
      quantity: l.units,
      unitPrice: canOverride && !l.isGift ? l.priceOverride : null,
      discountPercent: l.isGift ? 0 : l.discountPercent ?? 0,
      isGift: l.isGift,
    })),
  })

  const validate = () => {
    const next: Record<string, string> = {}
    if (!customerId) next.customer = 'Müşteri seçilmeli.'
    if (lines.length === 0) next.lines = 'Siparişte en az bir ürün olmalı.'
    for (const r of rows) {
      const err = validateLine(r.line)
      if (err) next[r.line.key] = err
    }
    if (paymentTermDays !== null && (paymentTermDays < 0 || paymentTermDays > 365 || !Number.isInteger(paymentTermDays))) next.paymentTermDays = 'Vade 0–365 gün arasında olmalı.'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const mutation = useMutation({
    mutationFn: (confirm: boolean) => (initial ? ordersApi.update(initial.id, buildInput(confirm)) : ordersApi.create(buildInput(confirm))),
    onSuccess: async (saved) => {
      toast.success(
        initial ? `${saved.orderNo} güncellendi` : `${saved.orderNo} oluşturuldu`,
        { description: `${orderStatusLabels[saved.status][0]} · ${formatMoney(saved.grandTotal)}` },
      )
      await invalidateBusinessData()
      navigate(`/orders/${saved.id}`)
    },
    onError: (e) => {
      if (e instanceof ApiError) {
        if (e.errors) {
          const next: Record<string, string> = {}
          for (const [key, messages] of Object.entries(e.errors)) {
            const msg = messages[0] ?? ''
            const m = /^lines\[(\d+)\]/.exec(key)
            const line = m ? lines[Number(m[1])] : undefined
            if (line) next[line.key] = msg
            else if (key === 'customerId') next.customer = msg
            else if (key === 'lines') next.lines = msg
            else if (key === 'paymentTermDays') next.paymentTermDays = msg
            else if (key === 'notes') next.notes = msg
          }
          setErrors(next)
        }
        if (e.code === 'credit_limit') {
          setFormError({ title: 'Kredi limiti aşılıyor', message: e.message, creditLimit: true })
        } else {
          setFormError({ title: 'Sipariş kaydedilemedi', message: e.message })
        }
      }
      toast.error(errorMessage(e))
    },
  })

  const save = (confirm: boolean) => {
    if (mutation.isPending) return
    setFormError(null)
    if (!validate()) {
      toast.error('Eksik ya da hatalı alanlar var.', { description: 'İşaretli alanları kontrol edin.' })
      return
    }
    mutation.mutate(confirm)
  }

  useHotkey('ctrl+s', () => save(false))

  const priceListOptions = (priceLists.data ?? [])
    .filter((p) => (p.type === 'Wholesale' && p.isActive) || p.id === priceListId)
    .map((p) => ({ value: String(p.id), label: `${p.name}${p.pricesIncludeVat ? ' (KDV dahil)' : ''}` }))
  const warehouseOptions = (warehouses.data ?? [])
    .filter((w) => w.isActive || w.id === warehouseId)
    .map((w) => ({ value: String(w.id), label: w.name }))
  const c = customer.data

  return (
    <div>
      <PageHeader
        back={initial ? { to: `/orders/${initial.id}`, label: initial.orderNo } : { to: '/orders', label: 'Toptan siparişler' }}
        title={initial ? `${initial.orderNo} · düzenle` : 'Yeni toptan sipariş'}
        badge={initial && <LabelBadge value={initial.status} map={orderStatusLabels} />}
        description="Birim fiyatlar sunucudan gelir: müşteriye özel fiyat → fiyat listesindeki miktar kademesi → taban toptan fiyatı."
      />

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          save(false)
        }}
        className="grid gap-4 lg:grid-cols-3"
      >
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <SectionCard title="Müşteri ve koşullar">
            <div className="space-y-4">
              <Field label="Müşteri" required error={errors.customer}>
                <CustomerPicker
                  type="Wholesale"
                  value={customerId}
                  invalid={!!errors.customer}
                  selectedLabel={customerLabel ?? c?.displayName ?? (customerId ? `Müşteri #${customerId}` : null)}
                  onChange={(cust) => {
                    setCustomerId(cust?.id ?? null)
                    setCustomerLabel(cust?.displayName ?? null)
                    setPriceListId(null)
                    setPaymentTermDays(null)
                    clearError('customer')
                    setFormError(null)
                  }}
                  placeholder="Toptan müşteri seçin"
                />
              </Field>

              {customerId && canSeeCustomer && (
                customer.isError ? (
                  <p className="text-xs text-danger">Müşteri bilgisi yüklenemedi: {errorMessage(customer.error)}</p>
                ) : (
                  <CustomerStrip
                    loading={!c}
                    priceListName={c?.priceListName ?? null}
                    paymentTermDays={c?.paymentTermDays ?? null}
                    balance={c?.analytics.balance ?? null}
                    creditLimit={c?.creditLimit ?? null}
                    creditAvailable={c?.analytics.creditAvailable ?? null}
                    overdue={c?.analytics.overdueAmount ?? 0}
                  />
                )
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Fiyat listesi" hint={priceListId === null ? 'Boşsa müşterinin listesi (yoksa varsayılan toptan liste) kullanılır.' : undefined}>
                  <SelectField
                    value={priceListId ? String(priceListId) : null}
                    onChange={(v) => {
                      setPriceListId(v ? Number(v) : null)
                      setFormError(null)
                    }}
                    emptyLabel={c?.priceListName ? `Müşterinin listesi (${c.priceListName})` : 'Müşterinin listesi'}
                    options={priceListOptions}
                  />
                </Field>
                <Field label="Sevk deposu" hint={warehouseId === null ? 'Boşsa ayarlardaki toptan deposu; stok bilgisi tüm depoların toplamıdır.' : undefined}>
                  <SelectField
                    value={warehouseId ? String(warehouseId) : null}
                    onChange={(v) => setWarehouseId(v ? Number(v) : null)}
                    emptyLabel="Varsayılan toptan deposu"
                    options={warehouseOptions}
                  />
                </Field>
                <Field label="Vade (gün)" error={errors.paymentTermDays} hint={paymentTermDays === null ? `Boşsa müşterinin vadesi${c ? ` (${c.paymentTermDays} gün)` : ''}.` : 'Sevk tarihinden itibaren.'}>
                  <NumberInput
                    value={paymentTermDays}
                    decimals={0}
                    min={0}
                    suffix="gün"
                    placeholder={c ? String(c.paymentTermDays) : undefined}
                    invalid={!!errors.paymentTermDays}
                    onChange={(v) => {
                      setPaymentTermDays(v)
                      clearError('paymentTermDays')
                    }}
                  />
                </Field>
                <Field label="İstenen teslim tarihi">
                  <DatePicker value={requestedDate} onChange={setRequestedDate} clearable placeholder="Seçilmedi" />
                </Field>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Ürünler"
            description={
              lines.length > 0
                ? `${lines.length} kalem · ${formatNumber(totalUnits)} adet${totalCases > 0 ? ` · ${formatNumber(totalCases)} tam koli` : ''}`
                : 'Miktarı adet ya da koli olarak girebilirsiniz.'
            }
            actions={quote.isError && <span className="text-xs text-danger">Fiyat alınamadı</span>}
            flush
          >
            {errors.lines && <p className="border-b bg-danger-soft px-4 py-2 text-sm text-danger">{errors.lines}</p>}
            <OrderLinesEditor
              rows={rows}
              variantInfo={variantInfo}
              warehouseId={warehouseId}
              warehouseLabel={warehouseLabel}
              pricesIncludeVat={pricesIncludeVat}
              quotePending={quotePending}
              canOverride={canOverride}
              showCost={showCost}
              errors={errors}
              onAdd={addLine}
              onUpdate={updateLine}
              onRemove={removeLine}
            />
          </SectionCard>

          <SectionCard title="Teslimat ve notlar">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Kargo firması" hint="Sevkiyatta kargo kaydı bu firma ile açılır.">
                <Input value={shippingCompany} onChange={(e) => setShippingCompany(e.target.value)} maxLength={200} placeholder="Örn. Sürat Kargo" />
              </Field>
              <Field label="Teslimat adresi" hint="Boşsa müşterinin kayıtlı adresi kullanılır.">
                <Textarea
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  rows={2}
                  maxLength={500}
                  placeholder={c ? [c.address, c.district, c.city].filter(Boolean).join(', ') || 'Adres' : 'Adres'}
                />
              </Field>
              <Field label="Notlar" error={errors.notes} className="sm:col-span-2">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={2000} placeholder="Siparişle ilgili notlar (yazdırılan sipariş belgesinde görünür)" />
              </Field>
            </div>
          </SectionCard>
        </div>

        <div className="min-w-0">
          <div className="space-y-4 lg:sticky lg:top-20">
            <SectionCard title="Özet" description={quote.data?.priceListName ? `Liste: ${quote.data.priceListName}` : undefined}>
              <dl className="space-y-2 text-sm">
                <SumRow label={`Ara toplam (${pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'})`} value={formatMoney(totals.gross)} />
                {totals.discount > 0 && <SumRow label="İskonto" value={`−${formatMoney(totals.discount)}`} />}
                <SumRow label="KDV hariç tutar" value={formatMoney(totals.net)} />
                <SumRow label="KDV" value={formatMoney(totals.vat)} />
                <div className="flex items-baseline justify-between border-t pt-2.5 text-base font-semibold">
                  <dt className="flex items-center gap-1.5">
                    Genel toplam {quotePending && lines.length > 0 && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                  </dt>
                  <dd className="tabular">{formatMoney(totals.total)}</dd>
                </div>
                {estCost !== null && lines.length > 0 && (
                  <SumRow
                    label="Tahmini brüt kâr"
                    value={`${formatMoney(totals.net - estCost)}${totals.net > 0 ? ` · ${formatPercent(((totals.net - estCost) / totals.net) * 100, 0)}` : ''}`}
                  />
                )}
              </dl>
              <p className="mt-3 text-[11px] text-muted-foreground">
                Tutarlar anlık tahmindir; kesin tutarı kaydederken sunucu hesaplar ve sipariş belgesinde gösterir.
              </p>

              {customerId && creditLimit > 0 && (
                <div className="mt-4 rounded-lg border bg-surface/60 p-3">
                  <div className="flex justify-between text-xs">
                    <span className="text-muted-foreground">Borç + bu sipariş / kredi limiti</span>
                    <span className={cn('font-medium tabular', exceedsCredit && 'text-danger')}>{formatPercent((projected / creditLimit) * 100, 0)}</span>
                  </div>
                  <Progress value={Math.min(100, (projected / creditLimit) * 100)} className={cn('mt-2 h-1.5', exceedsCredit ? '[&>div]:bg-danger' : '[&>div]:bg-gold')} />
                  <div className="mt-1.5 text-xs text-muted-foreground tabular">
                    {formatMoney(projected, { whole: true })} / {formatMoney(creditLimit, { whole: true })}
                  </div>
                </div>
              )}

              {exceedsCredit && willConfirm && (
                <Alert className="mt-3 border-warning/40 bg-warning-soft text-warning">
                  <AlertTriangle />
                  <AlertTitle>Kredi limiti aşılıyor</AlertTitle>
                  <AlertDescription className="text-warning/90">
                    Onaylı kayıt reddedilir. Siparişi taslak olarak kaydedebilir, tahsilat ya da limit güncellemesinden sonra onaylayabilirsiniz.
                  </AlertDescription>
                </Alert>
              )}
              {shortLines > 0 && (
                <p className="mt-3 flex items-start gap-1.5 text-xs text-warning">
                  <AlertTriangle className="mt-px size-3.5 shrink-0" />
                  {shortLines} kalemde {warehouseLabel === 'Tüm depolar' ? 'toplam' : warehouseLabel} stok yetersiz. Bilgi amaçlıdır; sipariş kaydedilir, stok sevkiyatta kontrol edilir.
                </p>
              )}

              {formError && (
                <Alert variant="destructive" className="mt-3 border-danger/30 bg-danger-soft">
                  <AlertTriangle />
                  <AlertTitle>{formError.title}</AlertTitle>
                  <AlertDescription>
                    {formError.message}
                    {formError.creditLimit && willConfirm && ' Siparişi "Taslak olarak kaydet" ile kaydedebilirsiniz.'}
                  </AlertDescription>
                </Alert>
              )}

              <div className="mt-4 flex flex-col gap-2">
                {willConfirm ? (
                  <>
                    <Button type="button" size="lg" disabled={mutation.isPending} onClick={() => save(true)}>
                      {mutation.isPending && mutation.variables === true ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
                      Kaydet ve onayla
                    </Button>
                    <Button type="submit" variant="outline" disabled={mutation.isPending}>
                      {mutation.isPending && mutation.variables === false ? <Loader2 className="animate-spin" /> : <Save />}
                      Taslak olarak kaydet
                    </Button>
                  </>
                ) : (
                  <Button type="submit" size="lg" disabled={mutation.isPending}>
                    {mutation.isPending ? <Loader2 className="animate-spin" /> : <Save />}
                    Değişiklikleri kaydet
                  </Button>
                )}
                <p className="text-center text-[11px] text-muted-foreground">
                  {willConfirm ? 'Enter veya Ctrl+S taslak olarak kaydeder.' : 'Enter veya Ctrl+S ile kaydedilir.'}
                  {isEdit && ' Fiyatlar kayıtta yeniden hesaplanır.'}
                </p>
              </div>
            </SectionCard>
          </div>
        </div>
      </form>
    </div>
  )
}

function SumRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular">{value}</dd>
    </div>
  )
}

function CustomerStrip({
  loading, priceListName, paymentTermDays, balance, creditLimit, creditAvailable, overdue,
}: {
  loading: boolean
  priceListName: string | null
  paymentTermDays: number | null
  balance: number | null
  creditLimit: number | null
  creditAvailable: number | null
  overdue: number
}) {
  const items = [
    { label: 'Fiyat listesi', value: priceListName ?? 'Varsayılan' },
    { label: 'Vade', value: paymentTermDays === null ? '—' : `${paymentTermDays} gün` },
    { label: 'Cari bakiye', value: formatMoney(balance), tone: balance !== null && balance > 0 ? 'text-warning' : undefined },
    {
      label: 'Kredi limiti',
      value: creditLimit ? formatMoney(creditLimit, { whole: true }) : 'Limitsiz',
      sub: creditLimit && creditAvailable !== null ? `kullanılabilir ${formatMoney(creditAvailable, { whole: true })}` : undefined,
    },
  ]
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-4">
        {items.map((i) => (
          <div key={i.label} className="min-w-0 bg-surface/60 px-3 py-2">
            <dt className="text-[11px] text-muted-foreground">{i.label}</dt>
            <dd className={cn('truncate text-sm font-medium tabular', i.tone)}>{loading ? '…' : i.value}</dd>
            {!loading && i.sub && <dd className="truncate text-[11px] text-muted-foreground tabular">{i.sub}</dd>}
          </div>
        ))}
      </dl>
      {!loading && overdue > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-danger">
          <AlertTriangle className="size-3.5" /> Müşterinin {formatMoney(overdue)} vadesi geçmiş borcu var.
        </p>
      )}
    </div>
  )
}
