import { useMutation } from '@tanstack/react-query'
import { Camera, PackageSearch, Search } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/data/layout-blocks'
import { BarcodeScanner } from '@/components/mobile/BarcodeScanner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { formatMoney, formatNumber } from '@/lib/format'
import { assetUrl } from '@/lib/platform'
import { variantsApi } from '@/services'
import type { BarcodeLookup } from '@/types'

/** Barkod sorgula: kamerayla ya da elle okutulan barkodun ürünü, satış fiyatı ve stoğu (maliyet gösterilmez). */
export default function BarcodeLookupPage() {
  usePageTitle('Barkod sorgula')
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [history, setHistory] = useState<BarcodeLookup[]>([])
  const lookup = useMutation({
    mutationFn: (c: string) => variantsApi.byBarcode(c),
    onSuccess: (r) => setHistory((h) => [r, ...h.filter((x) => x.code !== r.code)].slice(0, 10)),
  })
  const run = (c: string) => {
    const v = c.trim()
    if (v) lookup.mutate(v)
  }
  const result = lookup.data
  const notFound = lookup.error instanceof ApiError && lookup.error.status === 404

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <PageHeader title="Barkod sorgula" description="Kamerayla ya da elle barkod okutun; ürün, fiyat ve stok görünür." />
      <Button size="lg" className="h-14 w-full text-base" onClick={() => setOpen(true)}><Camera /> Kamerayla okut</Button>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(code) }}>
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Barkod (EAN-13, EAN-8, Code 128)" className="h-11" inputMode="numeric" />
        <Button type="submit" className="h-11" disabled={lookup.isPending}><Search /> Sorgula</Button>
      </form>
      <BarcodeScanner open={open} onOpenChange={setOpen} onDetected={(c) => { setOpen(false); setCode(c); run(c) }} allowManual={false} />

      {notFound && <Alert variant="destructive"><AlertDescription>"{lookup.variables}" barkodlu ürün bulunamadı.</AlertDescription></Alert>}
      {lookup.isError && !notFound && <Alert variant="destructive"><AlertDescription>{errorMessage(lookup.error)}</AlertDescription></Alert>}
      {result && (
        <div className="flex gap-4 rounded-xl border bg-card p-4 shadow-soft">
          {result.variant.imageUrl ? (
            <img src={assetUrl(result.variant.imageUrl)} alt="" className="size-20 rounded-lg object-cover" />
          ) : (
            <div className="flex size-20 items-center justify-center rounded-lg bg-muted"><PackageSearch className="size-8 text-muted-foreground" /></div>
          )}
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            <Link to={`/products/${result.variant.productId}`} className="block font-semibold hover:underline">{result.variant.displayName}</Link>
            <div className="text-xs text-muted-foreground">SKU {result.variant.sku} · Barkod {result.code}{result.multiplier > 1 ? ` · ${result.multiplier} adetlik koli` : ''}</div>
            <div className="flex justify-between"><span className="text-muted-foreground">Perakende fiyat</span><b>{formatMoney(result.variant.retailPrice)}</b></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Toptan fiyat</span><span>{formatMoney(result.variant.wholesalePrice)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Stok (tüm depolar)</span><span>{formatNumber(result.variant.totalStock)} adet</span></div>
            {!result.variant.isActive && <div className="text-xs text-warning">Bu ürün satışa kapalı.</div>}
          </div>
        </div>
      )}
      {history.length > 1 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-muted-foreground">Son okutulanlar</div>
          {history.slice(1).map((h) => (
            <button key={h.code} type="button" className="flex w-full justify-between rounded-lg border px-3 py-2 text-left text-sm hover:bg-surface" onClick={() => run(h.code)}>
              <span className="truncate">{h.variant.displayName}</span><span className="text-muted-foreground">{formatMoney(h.variant.retailPrice)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
