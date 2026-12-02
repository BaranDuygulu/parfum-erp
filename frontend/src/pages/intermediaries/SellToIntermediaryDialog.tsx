import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Handshake, Loader2, PackageMinus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { errorMessage } from '@/lib/api'
import { formatMoney, formatNumber } from '@/lib/format'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { intermediariesApi, keys } from '@/services'
import type { SaleDetail, VariantLookup } from '@/types'
import { lineAmounts } from './intermediary-math'

interface Line { key: string; variant: VariantLookup; quantity: number | null; unitPrice: number | null }

/**
 * Satıcı 1 → Satıcı 2: ana işletmenin aracıya satışı. Fiyat ELLE girilir (maliyetten otomatik hesaplanmaz).
 * Tamamlanınca merkez depo stoğu bir kez düşer, ürün aracının eline geçer, tutar aracının carisine borç yazılır.
 */
export function SellToIntermediaryDialog({ open, onOpenChange, intermediaryId }: {
  open: boolean; onOpenChange: (open: boolean) => void; intermediaryId?: number
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94svh] overflow-y-auto sm:max-w-3xl">
        <SellForm intermediaryId={intermediaryId} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function SellForm({ intermediaryId, onClose }: { intermediaryId?: number; onClose: () => void }) {
  const list = useQuery({ queryKey: [keys.intermediaries], queryFn: intermediariesApi.list })
  const [selected, setSelected] = useState<number | null>(intermediaryId ?? null)
  const [lines, setLines] = useState<Line[]>([])
  const [includesVat, setIncludesVat] = useState(false)
  const [notes, setNotes] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [done, setDone] = useState<SaleDetail | null>(null)
  // Aynı pencerede ikinci kez gönderim (çift tıklama, ağ tekrarı) yeni belge oluşturmaz.
  const [requestId] = useState(() => crypto.randomUUID().replaceAll('-', ''))

  const active = (list.data ?? []).filter((i) => i.isActive)
  const intermediary = active.find((i) => i.id === selected)

  const rows = lines.map((l) => {
    const a = l.quantity && l.unitPrice !== null ? lineAmounts(l.quantity, l.unitPrice, l.variant.vatRate, includesVat) : null
    const problem =
      !l.quantity || l.quantity <= 0 ? 'Miktar girin.'
        : !Number.isInteger(l.quantity) ? 'Miktar tam sayı olmalı.'
          : l.quantity > l.variant.stock ? `Merkez depoda ${formatNumber(l.variant.stock)} adet var.`
            : l.unitPrice === null || l.unitPrice <= 0 ? 'Satış fiyatını girin.'
              : null
    return { ...l, amounts: a, problem }
  })
  const totals = useMemo(() => rows.reduce((t, r) => (r.amounts ? { net: t.net + r.amounts.net, vat: t.vat + r.amounts.vat, total: t.total + r.amounts.total } : t),
    { net: 0, vat: 0, total: 0 }), [rows])
  const formProblem = !selected ? 'Aracı seçin.' : lines.length === 0 ? 'En az bir ürün ekleyin.' : rows.find((r) => r.problem)?.problem ?? null

  const mutation = useMutation({
    mutationFn: () => intermediariesApi.sellTo(selected!, {
      clientRequestId: requestId,
      pricesIncludeVat: includesVat,
      notes: notes.trim() || null,
      lines: lines.map((l) => ({ productVariantId: l.variant.id, quantity: l.quantity!, unitPrice: l.unitPrice! })),
    }),
    onSuccess: async (sale) => {
      setConfirming(false)
      setDone(sale)
      toast.success(`${sale.saleNo} kaydedildi`, { description: `${intermediary?.name ?? 'Aracı'} · ${formatMoney(sale.grandTotal)} carisine borç yazıldı.` })
      await invalidateBusinessData()
    },
    onError: () => setConfirming(false),
  })

  const add = (v: VariantLookup | null) => {
    if (!v) return
    if (lines.some((l) => l.variant.id === v.id)) {
      toast.info('Bu ürün zaten listede; miktarını değiştirin.')
      return
    }
    setLines((ls) => [...ls, { key: crypto.randomUUID(), variant: v, quantity: 1, unitPrice: null }])
  }
  const update = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)))

  if (done) {
    return (
      <div className="space-y-5 py-2 text-center">
        <CheckCircle2 className="mx-auto size-12 text-success" />
        <div>
          <DialogTitle className="text-xl">Aracıya satış tamamlandı</DialogTitle>
          <DialogDescription className="mt-1">
            {done.saleNo} · {intermediary?.name} · genel toplam {formatMoney(done.grandTotal)}
          </DialogDescription>
        </div>
        <ul className="mx-auto max-w-md space-y-1 text-left text-sm text-muted-foreground">
          <li>✓ Merkez depo stoğu düştü ({formatNumber(done.items.reduce((s, i) => s + i.quantity, 0))} adet).</li>
          <li>✓ Ürünler aracının elindeki stoğa eklendi.</li>
          <li>✓ {formatMoney(done.grandTotal)} aracının carisine borç yazıldı.</li>
          <li>✓ Ana işletme cirosuna yalnız bu satış ({formatMoney(done.netTotal)} KDV hariç) yazıldı.</li>
        </ul>
        <DialogFooter className="sm:justify-center">
          <Button variant="outline" asChild><Link to={`/sales/${done.id}`}>Satış belgesini aç</Link></Button>
          <Button size="lg" onClick={onClose}>Kapat</Button>
        </DialogFooter>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2"><Handshake className="size-5 text-gold" /> Aracıya satış yap</DialogTitle>
        <DialogDescription>
          Ana işletmeden aracıya ürün satışı. Fiyatı siz girersiniz. Stok merkez depodan bu satışta bir kez düşer, tutar aracının carisine borç yazılır.
        </DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Aracı" required>
          <SelectField
            value={selected ? String(selected) : null}
            onChange={(v) => setSelected(v ? Number(v) : null)}
            placeholder={list.isLoading ? 'Yükleniyor…' : 'Aracı seçin'}
            options={active.map((i) => ({ value: String(i.id), label: `${i.name} · borç ${formatMoney(i.balance)}` }))}
          />
        </Field>
        <Field label="Fiyatlar" hint="Girdiğiniz birim fiyat KDV dahil mi?">
          <ToggleGroup type="single" variant="outline" value={includesVat ? 'incl' : 'excl'} onValueChange={(v) => v && setIncludesVat(v === 'incl')} className="w-full">
            <ToggleGroupItem value="excl" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">KDV hariç</ToggleGroupItem>
            <ToggleGroupItem value="incl" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">KDV dahil</ToggleGroupItem>
          </ToggleGroup>
        </Field>
      </div>

      <Field label="Ürün ekle" hint="Ad, stok kodu ya da barkod yazın">
        <VariantPicker value={null} onChange={add} placeholder="Ürün ara ve ekle" />
      </Field>

      {lines.length > 0 && (
        <ul className="divide-y rounded-xl border">
          {rows.map((r) => (
            <li key={r.key} className="grid gap-3 p-3 sm:grid-cols-[1fr_7rem_9rem_auto] sm:items-start">
              <div className="min-w-0">
                <div className="truncate font-medium">{r.variant.displayName}</div>
                <div className="text-xs text-muted-foreground">
                  {r.variant.barcode ?? r.variant.sku} · KDV %{formatNumber(r.variant.vatRate)} ·{' '}
                  <span className={cn(r.quantity && r.quantity > r.variant.stock ? 'text-danger' : '')}>Merkez depo: {formatNumber(r.variant.stock)} adet</span>
                </div>
                {r.amounts && (
                  <div className="mt-1 text-xs tabular text-muted-foreground">
                    Net {formatMoney(r.amounts.net)} · KDV {formatMoney(r.amounts.vat)} · Toplam <span className="font-medium text-foreground">{formatMoney(r.amounts.total)}</span>
                  </div>
                )}
                {r.problem && <p className="mt-1 text-xs text-danger">{r.problem}</p>}
              </div>
              <Field label="Miktar">
                <NumberInput value={r.quantity} onChange={(v) => update(r.key, { quantity: v })} decimals={0} min={1} suffix="adet" />
              </Field>
              <Field label={includesVat ? 'Birim fiyat (KDV dahil)' : 'Birim fiyat (KDV hariç)'}>
                <NumberInput value={r.unitPrice} onChange={(v) => update(r.key, { unitPrice: v })} prefix="₺" min={0} placeholder="Fiyat girin" />
              </Field>
              <Button type="button" variant="ghost" size="icon" className="sm:mt-6" aria-label="Satırı kaldır"
                onClick={() => setLines((ls) => ls.filter((l) => l.key !== r.key))}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
        <Field label="Açıklama (isteğe bağlı)">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} rows={3} placeholder="Örn. Haftalık teslimat" />
        </Field>
        <dl className="space-y-1.5 rounded-xl bg-surface p-4 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Net tutar</dt><dd className="tabular">{formatMoney(totals.net)}</dd></div>
          <div className="flex justify-between"><dt className="text-muted-foreground">KDV</dt><dd className="tabular">{formatMoney(totals.vat)}</dd></div>
          <div className="flex justify-between border-t pt-1.5 text-base font-semibold"><dt>Genel toplam</dt><dd className="tabular">{formatMoney(totals.total)}</dd></div>
          <p className="pt-1 text-xs text-muted-foreground">Aracının carisine genel toplam kadar borç yazılır.</p>
        </dl>
      </div>

      {mutation.error != null && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>Satış kaydedilemedi</AlertTitle>
          <AlertDescription>{errorMessage(mutation.error)}</AlertDescription>
        </Alert>
      )}

      {confirming ? (
        <Alert>
          <PackageMinus />
          <AlertTitle>Onaylıyor musunuz?</AlertTitle>
          <AlertDescription>
            <p>
              <b>{intermediary?.name}</b> aracısına {formatNumber(rows.reduce((s, r) => s + (r.quantity ?? 0), 0))} adet ürün,
              genel toplam <b>{formatMoney(totals.total)}</b>. Merkez depo stoğu düşecek ve tutar aracının carisine borç yazılacak.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="lg" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
                {mutation.isPending && <Loader2 className="animate-spin" />} Evet, satışı tamamla
              </Button>
              <Button size="lg" variant="outline" onClick={() => setConfirming(false)} disabled={mutation.isPending}>Vazgeç</Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : (
        <DialogFooter className="items-center gap-3">
          {formProblem && <span className="text-sm text-warning sm:mr-auto">{formProblem}</span>}
          <Button variant="outline" size="lg" onClick={onClose}>Vazgeç</Button>
          <Button size="lg" className="sm:min-w-48" disabled={!!formProblem} onClick={() => setConfirming(true)}>İşlemi tamamla</Button>
        </DialogFooter>
      )}
    </div>
  )
}
