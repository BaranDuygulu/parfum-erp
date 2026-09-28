import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ChevronDown, Factory, Loader2, Pencil, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { DetailList, MiniStat, SectionCard } from '@/components/data/layout-blocks'
import { ErrorState, PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { fragranceFamilyLabels, genderLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { keys, productsApi } from '@/services'
import type { ProductDetail, VariantDetail } from '@/types'
import { BarcodeManagerDialog } from './components/BarcodeManagerDialog'
import { LabelPrintDialog, type LabelSource } from './components/LabelPrintDialog'
import { ProductHistoryTabs } from './components/ProductHistoryTabs'
import { stockStatusOf } from './components/stock-helpers'
import { VariantCard } from './components/VariantCard'
import { ProductThumb } from './ProductsPage'

export default function ProductDetailPage() {
  const { id } = useParams()
  const productId = Number(id)
  const valid = Number.isInteger(productId) && productId > 0
  const product = useQuery({ queryKey: [keys.products, productId], queryFn: () => productsApi.get(productId), enabled: valid })
  usePageTitle(product.data?.name ?? 'Parfüm')

  if (!valid || product.isError) {
    const notFound = !valid || (product.error instanceof ApiError && product.error.status === 404)
    return (
      <div>
        <BackLink />
        <ErrorState
          message={notFound ? 'Ürün bulunamadı. Silinmiş olabilir.' : errorMessage(product.error)}
          onRetry={notFound ? undefined : () => void product.refetch()}
        />
      </div>
    )
  }
  if (!product.data) return <PageSkeleton />
  return <ProductView product={product.data} />
}

function BackLink() {
  return (
    <Link to="/products" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-3.5" /> Parfümler
    </Link>
  )
}

function ProductView({ product: p }: { product: ProductDetail }) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { can } = useAuth()
  const canManage = can(P.ProductsManage)
  const [deleting, setDeleting] = useState(false)
  const [barcodeVariantId, setBarcodeVariantId] = useState<number | null>(null)
  const [label, setLabel] = useState<{ open: boolean; code?: string }>({ open: false })

  const totalStock = p.variants.reduce((s, v) => s + v.stock, 0)
  const sold30 = p.variants.reduce((s, v) => s + v.soldLast30Days, 0)
  const activeVariants = p.variants.filter((v) => v.isActive)
  const prices = p.variants.map((v) => v.retailPrice)
  const minPrice = prices.length ? Math.min(...prices) : 0
  const maxPrice = prices.length ? Math.max(...prices) : 0
  const attention = p.variants.filter((v) => v.isActive && stockStatusOf(v.stock, v.minStock) !== 'ok').length
  const barcodeVariant = p.variants.find((v) => v.id === barcodeVariantId) ?? null

  const labelSources = useMemo<LabelSource[]>(
    () =>
      p.variants.flatMap((v: VariantDetail) => [
        ...(v.barcode ? [{ code: v.barcode, kind: `${v.name} · birincil`, title: `${p.name} ${v.name}`, subtitle: v.sku, price: v.retailPrice }] : []),
        ...v.barcodes.map((b) => ({
          code: b.code,
          kind: `${v.name} · ×${b.multiplier}`,
          title: `${p.name} ${v.name}`,
          subtitle: b.description || `${v.sku} · ${b.multiplier} adet`,
          price: null,
        })),
      ]),
    [p],
  )

  const remove = async () => {
    const ok = await confirm({
      title: `${p.name} silinsin mi?`,
      description:
        totalStock > 0
          ? `Üründe ${formatNumber(totalStock)} adet stok var; stoklu ürün silinemez. Satışı durdurmak için ürünü düzenleyip pasife alabilirsiniz.`
          : 'Ürün ve tüm varyantları listelerden kaldırılır. Geçmiş satış ve üretim kayıtları korunur.',
      confirmText: 'Sil',
      destructive: true,
    })
    if (!ok) return
    setDeleting(true)
    try {
      await productsApi.delete(p.id)
      toast.success(`${p.name} silindi.`)
      // Önce sayfadan çık: silinen kaydın sorgusu yeniden çekilip 404 göstermesin.
      navigate('/products', { replace: true })
      void invalidateBusinessData()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setDeleting(false)
    }
  }

  const produceAction =
    can(P.ProductionManage) &&
    (activeVariants.length === 1 ? (
      <Button variant="outline" asChild>
        <Link to={`/production/orders?new=1&variantId=${activeVariants[0].id}`}>
          <Factory /> Üret
        </Link>
      </Button>
    ) : activeVariants.length > 1 ? (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">
            <Factory /> Üret <ChevronDown className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Hangi boyut üretilecek?</DropdownMenuLabel>
          {activeVariants.map((v) => (
            <DropdownMenuItem key={v.id} asChild>
              <Link to={`/production/orders?new=1&variantId=${v.id}`} className="flex justify-between gap-3">
                <span>{v.name}</span>
                <span className="text-xs text-muted-foreground tabular">{formatNumber(v.stock)} stokta</span>
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null)

  const meta = [p.brandName, p.categoryName, genderLabels[p.gender], fragranceFamilyLabels[p.fragranceFamily]].filter(Boolean).join(' · ')
  const hasNotes = !!(p.topNotes || p.heartNotes || p.baseNotes)

  return (
    <div className="space-y-6">
      <div>
        <BackLink />
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex min-w-0 items-center gap-4">
            <ProductThumb product={p} size="lg" />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-brand text-3xl leading-none font-semibold tracking-tight text-balance">{p.name}</h1>
                {p.isActive ? <StatusBadge tone="success">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>}
              </div>
              <p className="text-sm text-muted-foreground">{meta}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {produceAction}
            {canManage && (
              <>
                <Button variant="outline" asChild>
                  <Link to={`/products/${p.id}/edit`}>
                    <Pencil /> Düzenle
                  </Link>
                </Button>
                <Button variant="destructive" onClick={() => void remove()} disabled={deleting}>
                  {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />} Sil
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Toplam stok" value={`${formatNumber(totalStock)} adet`} tone={totalStock <= 0 ? 'danger' : 'default'} />
        <MiniStat label="Son 30 gün satış" value={`${formatNumber(sold30)} adet`} />
        <MiniStat
          label="Perakende fiyat"
          value={minPrice === maxPrice ? formatMoney(minPrice) : `${formatMoney(minPrice, { whole: true })} – ${formatMoney(maxPrice, { whole: true })}`}
        />
        <MiniStat
          label="Varyant"
          value={
            <span>
              {formatNumber(activeVariants.length)} aktif
              {attention > 0 && <span className="ml-1.5 text-sm font-medium text-warning">· {attention} kritik</span>}
            </span>
          }
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Ürün bilgisi" className="lg:col-span-2">
          <div className="space-y-5">
            {p.description ? <p className="text-sm leading-relaxed text-pretty">{p.description}</p> : <p className="text-sm text-muted-foreground">Açıklama girilmemiş.</p>}
            {hasNotes && (
              <div className="grid gap-3 sm:grid-cols-3">
                {[
                  { label: 'Üst notalar', value: p.topNotes },
                  { label: 'Kalp notaları', value: p.heartNotes },
                  { label: 'Alt notalar', value: p.baseNotes },
                ].map((n) => (
                  <div key={n.label} className="rounded-lg border bg-surface/50 px-3 py-2.5">
                    <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{n.label}</div>
                    <div className="mt-1 text-sm">{n.value || '—'}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SectionCard>
        <SectionCard title="Künye">
          <DetailList
            columns={1}
            items={[
              { label: 'Marka', value: p.brandName ?? 'Markasız' },
              { label: 'Kategori', value: p.categoryName ?? 'Kategorisiz' },
              { label: 'Cinsiyet', value: genderLabels[p.gender] },
              { label: 'Koku ailesi', value: fragranceFamilyLabels[p.fragranceFamily] },
              { label: 'Kayıt tarihi', value: formatDate(p.createdAt) },
            ]}
          />
        </SectionCard>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Varyantlar</h2>
            <p className="text-sm text-muted-foreground">Her boyut ayrı stok kalemidir; fiyat, barkod, koli içi adet ve reçetesi ayrıdır.</p>
          </div>
        </div>
        {p.variants.length === 0 ? (
          <SectionCard>
            <p className="text-sm text-muted-foreground">Bu ürünün varyantı yok. Satış ve üretim için ürünü düzenleyip en az bir boyut ekleyin.</p>
          </SectionCard>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {p.variants.map((v) => (
              <VariantCard
                key={v.id}
                variant={v}
                onManageBarcodes={() => setBarcodeVariantId(v.id)}
                onPrintLabel={(code) => setLabel({ open: true, code })}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Geçmiş</h2>
        <ProductHistoryTabs product={p} />
      </section>

      <BarcodeManagerDialog
        open={barcodeVariant !== null}
        onOpenChange={(open) => !open && setBarcodeVariantId(null)}
        productName={p.name}
        variant={barcodeVariant}
        canManage={canManage}
        onPrint={(code) => setLabel({ open: true, code })}
      />
      <LabelPrintDialog open={label.open} onOpenChange={(open) => setLabel((l) => ({ ...l, open }))} sources={labelSources} initialCode={label.code} />
    </div>
  )
}
