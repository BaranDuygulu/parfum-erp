import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2, Minus, Plus, Search, Send, Trash2, UserPlus } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useDebounce, usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { formatMoney, formatNumber } from '@/lib/format'
import { queryClient } from '@/lib/query'
import { keys, portalApi } from '@/services'
import type { PortalProduct, PortalSaleInput } from '@/types'
import { lineAmounts } from '../intermediaries/intermediary-math'
import { enqueue, isNetworkError } from './outbox'

interface Line { product: PortalProduct; quantity: number; endUnitPrice: number }

const methods = [
  { value: 'Cash', label: 'Nakit' }, { value: 'Card', label: 'Kart' }, { value: 'BankTransfer', label: 'Havale / EFT' }, { value: 'Other', label: 'Diğer' },
]

/**
 * Aracının kendi müşterisine satışı: yalnız ELİNDEKİ ürünlerden. Fiyatı aracı belirler (referans fiyat öneri olarak gelir), KDV dahil/hariç seçer.
 * Ana işletmenin stoğu, cirosu ve aracının ana işletmeye borcu değişmez.
 * İnternet yoksa satış telefonda bekletilir ve bağlantı gelince aynı kimlikle gönderilir (mükerrer satış oluşmaz).
 */
export default function PortalSalePage() {
  usePageTitle('Aracı · Yeni satış')
  const [search, setSearch] = useState('')
  const debounced = useDebounce(search.trim(), 300)
  const [lines, setLines] = useState<Line[]>([])
  const [customerId, setCustomerId] = useState<number | null>(null)
  const [newCustomer, setNewCustomer] = useState('')
  const [collect, setCollect] = useState<number | null>(null)
  const [method, setMethod] = useState('Cash')
  const [done, setDone] = useState<string | null>(null)
  const [includesVat, setIncludesVat] = useState(true)
  const [confirming, setConfirming] = useState(false)
  const requestId = useRef(crypto.randomUUID())

  const products = useQuery({ queryKey: [keys.portal, 'products', debounced], queryFn: () => portalApi.products(debounced || undefined) })
  const customers = useQuery({ queryKey: [keys.portal, 'customers'], queryFn: () => portalApi.customers() })
  const amounts = lines.map((l) => lineAmounts(l.quantity, l.endUnitPrice, l.product.vatRate, includesVat))
  const net = amounts.reduce((s, a) => s + a.net, 0)
  const vat = amounts.reduce((s, a) => s + a.vat, 0)
  const endTotal = net + vat
  const purchaseTotal = lines.reduce((s, l) => s + l.quantity * l.product.purchasePrice, 0)
  const overStock = lines.find((l) => l.quantity > l.product.available)
  const zeroPrice = lines.find((l) => !(l.endUnitPrice > 0))

  const add = (p: PortalProduct) => setLines((ls) => {
    const found = ls.find((l) => l.product.productVariantId === p.productVariantId)
    if (p.available <= 0) return ls
    return found ? ls.map((l) => (l === found ? { ...l, quantity: Math.min(l.quantity + 1, p.available) } : l)) : [...ls, { product: p, quantity: 1, endUnitPrice: 0 }]
  })
  const update = (id: number, changes: Partial<Line>) => setLines((ls) => ls.map((l) => (l.product.productVariantId === id ? { ...l, ...changes } : l)).filter((l) => l.quantity > 0))

  const reset = (message: string) => {
    setLines([]); setCollect(null); setCustomerId(null); setNewCustomer(''); setDone(message); setConfirming(false)
    requestId.current = crypto.randomUUID()
    void queryClient.invalidateQueries({ queryKey: [keys.portal] })
  }

  const submit = useMutation({
    mutationFn: async () => {
      let cid = customerId
      if (!cid && newCustomer.trim()) cid = (await portalApi.createCustomer({ name: newCustomer.trim(), phone: null, notes: null })).id
      const input: PortalSaleInput = {
        clientRequestId: requestId.current,
        customerId: cid,
        lines: lines.map((l) => ({ productVariantId: l.product.productVariantId, quantity: l.quantity, endUnitPrice: l.endUnitPrice })),
        notes: null,
        collection: collect && collect > 0 ? { amount: collect, method } : null,
        pricesIncludeVat: includesVat,
      }
      try {
        const sale = await portalApi.createSale(input)
        return { sent: true as const, label: sale.saleNo }
      } catch (e) {
        if (!isNetworkError(e)) throw e
        enqueue({ id: input.clientRequestId, kind: 'sale', payload: input, createdAt: new Date().toISOString(),
          label: `${lines.length} kalem · ${formatMoney(endTotal)}` })
        return { sent: false as const, label: '' }
      }
    },
    onSuccess: (r) => reset(r.sent
      ? `Satış kaydedildi (${r.label}).`
      : 'İnternet yok: satış telefonda bekletildi, bağlantı gelince otomatik gönderilecek.'),
    onError: (e) => { setConfirming(false); toast.error(errorMessage(e), { duration: 10000 }) },
  })

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Yeni satış</h1>
        <p className="text-sm text-muted-foreground">Elinizdeki ürünlerden müşterinize satış. Fiyatı siz belirlersiniz.</p>
      </div>
      {done && (
        <Alert><CheckCircle2 /><AlertDescription className="flex items-center justify-between gap-2">{done}<Button size="sm" variant="ghost" onClick={() => setDone(null)}>Tamam</Button></AlertDescription></Alert>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Ürün adı, kodu ya da barkod" className="h-12 pl-11 text-base" enterKeyHint="search" />
      </div>
      <ul className="max-h-72 divide-y overflow-y-auto rounded-xl border bg-card">
        {products.isLoading && <li className="p-4 text-sm text-muted-foreground">Yükleniyor…</li>}
        {products.data?.length === 0 && <li className="p-4 text-sm text-muted-foreground">Elinizde satılabilecek ürün yok. Ana işletmeden ürün aldığınızda burada görünür.</li>}
        {products.data?.map((p) => (
          <li key={p.productVariantId}>
            <button type="button" onClick={() => add(p)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left active:bg-surface">
              <span className="min-w-0">
                <span className="block truncate font-medium">{p.productName}</span>
                <span className="block text-xs text-muted-foreground">
                  Elinizde <b className="text-foreground">{formatNumber(p.available)} adet</b> · Alışınız {formatMoney(p.purchasePrice)} + KDV · Referans {formatMoney(p.referencePrice)}
                </span>
              </span>
              <Plus className="size-5 shrink-0 text-gold" />
            </button>
          </li>
        ))}
      </ul>

      {lines.length > 0 && (
        <div className="space-y-3 rounded-xl border bg-card p-3">
          <div className="text-sm font-semibold">Sepet</div>
          {lines.map((l) => (
            <div key={l.product.productVariantId} className="space-y-2 border-b pb-3 last:border-0 last:pb-0">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium">{l.product.productName}</span>
                <Button size="icon" variant="ghost" aria-label="Sil" onClick={() => update(l.product.productVariantId, { quantity: 0 })}><Trash2 /></Button>
              </div>
              <div className="flex items-center gap-2">
                <Button size="icon" variant="outline" aria-label="Azalt" onClick={() => update(l.product.productVariantId, { quantity: l.quantity - 1 })}><Minus /></Button>
                <span className="w-10 text-center text-base tabular">{formatNumber(l.quantity)}</span>
                <Button size="icon" variant="outline" aria-label="Artır" disabled={l.quantity >= l.product.available}
                  onClick={() => update(l.product.productVariantId, { quantity: l.quantity + 1 })}><Plus /></Button>
                <NumberInput className="ml-auto h-10 w-36" value={l.endUnitPrice || null} prefix="₺" min={0}
                  onChange={(v) => update(l.product.productVariantId, { endUnitPrice: v ?? 0 })} placeholder="Fiyat" />
              </div>
              <div className="text-xs text-muted-foreground">
                Birim fiyatınız ({includesVat ? 'KDV dahil' : 'KDV hariç'}) · elinizde {formatNumber(l.product.available)} adet
              </div>
            </div>
          ))}
          <div className="space-y-1 border-t pt-2 text-sm">
            <ToggleGroup type="single" variant="outline" value={includesVat ? 'incl' : 'excl'} onValueChange={(v) => v && setIncludesVat(v === 'incl')} className="mb-2 w-full">
              <ToggleGroupItem value="incl" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Fiyatlar KDV dahil</ToggleGroupItem>
              <ToggleGroupItem value="excl" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">KDV hariç</ToggleGroupItem>
            </ToggleGroup>
            <div className="flex justify-between text-muted-foreground"><span>Net tutar</span><span className="tabular">{formatMoney(net)}</span></div>
            <div className="flex justify-between text-muted-foreground"><span>KDV</span><span className="tabular">{formatMoney(vat)}</span></div>
            <div className="flex justify-between text-base"><span>Müşterinin ödeyeceği</span><span className="font-semibold tabular">{formatMoney(endTotal)}</span></div>
            <div className="flex justify-between text-muted-foreground"><span>Alış tutarınız (KDV hariç)</span><span className="tabular">{formatMoney(purchaseTotal)}</span></div>
            <div className="flex justify-between text-muted-foreground"><span>Fiyat farkınız (KDV hariç)</span><span className="tabular">{formatMoney(net - purchaseTotal)}</span></div>
          </div>
        </div>
      )}

      <div className="space-y-3 rounded-xl border bg-card p-3">
        <Field label="Müşteri">
          <SelectField value={customerId ? String(customerId) : null} onChange={(v) => setCustomerId(v ? Number(v) : null)}
            emptyLabel="Müşteri seçilmedi" options={(customers.data ?? []).map((c) => ({ value: String(c.id), label: c.phone ? `${c.name} · ${c.phone}` : c.name }))} />
        </Field>
        {!customerId && (
          <Field label="ya da yeni müşteri adı" hint="Yazarsanız satışla birlikte müşterilerinize eklenir.">
            <div className="relative"><UserPlus className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={newCustomer} onChange={(e) => setNewCustomer(e.target.value)} className="h-11 pl-9" /></div>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Müşteriden aldığım">
            <NumberInput value={collect} onChange={setCollect} prefix="₺" min={0} className="h-11" />
          </Field>
          <Field label="Ödeme türü">
            <SelectField value={method} onChange={(v) => setMethod(v ?? 'Cash')} options={methods} />
          </Field>
        </div>
      </div>

      {overStock && <p className="text-sm text-danger">{overStock.product.productName}: elinizde {formatNumber(overStock.product.available)} adet var.</p>}
      {zeroPrice && <p className="text-sm text-warning">{zeroPrice.product.productName}: satış fiyatını girin.</p>}
      {confirming ? (
        <Alert>
          <AlertTriangle />
          <AlertTitle>Satışı onaylıyor musunuz?</AlertTitle>
          <AlertDescription>
            <p>{lines.length} kalem · müşterinin ödeyeceği {formatMoney(endTotal)}. Ürünler elinizdeki stoktan düşecek.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button size="lg" className="h-12" disabled={submit.isPending} onClick={() => submit.mutate()}>
                {submit.isPending ? <Loader2 className="animate-spin" /> : <Send />} Evet, kaydet
              </Button>
              <Button size="lg" variant="outline" className="h-12" disabled={submit.isPending} onClick={() => setConfirming(false)}>Vazgeç</Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : (
        <Button size="lg" className="h-14 w-full text-base" disabled={lines.length === 0 || !!overStock || !!zeroPrice} onClick={() => setConfirming(true)}>
          <Send /> Satışı kaydet · {formatMoney(endTotal)}
        </Button>
      )}
      <p className="text-center text-xs text-muted-foreground">
        Bu satış yalnız sizin kayıtlarınıza yazılır; ana işletmenin stoğu ve ana işletmeye borcunuz değişmez.
      </p>
    </div>
  )
}
