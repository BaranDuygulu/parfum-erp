import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Plus, Sparkles } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber } from '@/lib/format'
import { fragranceFamilyLabels, genderLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { catalogApi, keys, productsApi } from '@/services'
import type { ProductListItem, StockStatus } from '@/types'
import { assetUrl } from '@/lib/platform'

/**
 * KANONİK LİSTE SAYFASI ÖRNEĞİ — diğer liste sayfaları bu kalıbı izler:
 * useListParams (URL'de durum) → useQuery (keepPreviousData) → FilterBar + DataTable (mobilde kart) → satıra tıklayınca detay.
 */
export default function ProductsPage() {
  usePageTitle('Parfümler')
  const navigate = useNavigate()
  const { can } = useAuth()
  const list = useListParams({ sortBy: 'name' })
  const categoryId = list.getNumber('categoryId')
  const brandId = list.getNumber('brandId')
  const stockStatus = list.get('stockStatus') as StockStatus | undefined
  const active = list.get('active')

  const query = { ...list.query, categoryId, brandId, stockStatus, isActive: active === undefined ? undefined : active === 'true' }
  const products = useQuery({ queryKey: [keys.products, query], queryFn: () => productsApi.list(query), placeholderData: keepPreviousData })
  const categories = useQuery({ queryKey: [keys.categories], queryFn: catalogApi.categories, staleTime: 5 * 60_000 })
  const brands = useQuery({ queryKey: [keys.brands], queryFn: catalogApi.brands, staleTime: 5 * 60_000 })
  const showCost = can(P.CostsView)

  const columns: DataColumn<ProductListItem>[] = [
    {
      key: 'name',
      header: 'Parfüm',
      sortKey: 'name',
      mobile: 'title',
      cell: (p) => (
        <div className="flex items-center gap-3">
          <ProductThumb product={p} />
          <div className="min-w-0">
            <div className="truncate font-medium">{p.name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {[p.brandName, p.categoryName].filter(Boolean).join(' · ')}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'variants',
      header: 'Varyantlar',
      mobile: 'subtitle',
      cell: (p) => (
        <div className="flex flex-wrap gap-1">
          {p.variants.map((v) => (
            <span
              key={v.id}
              title={`${v.sku} · stok ${formatNumber(v.stock)}`}
              className={cn(
                'rounded-md border px-1.5 py-0.5 text-[11px] tabular',
                v.stockStatus === 'out' && 'border-danger/30 bg-danger-soft text-danger',
                v.stockStatus === 'low' && 'border-warning/30 bg-warning-soft text-warning',
                !v.isActive && 'opacity-50',
              )}
            >
              {v.name}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'family',
      header: 'Koku ailesi',
      hideBelow: 'lg',
      cell: (p) => (
        <span className="text-sm">
          {fragranceFamilyLabels[p.fragranceFamily]}
          <span className="text-muted-foreground"> · {genderLabels[p.gender]}</span>
        </span>
      ),
    },
    {
      key: 'price',
      header: 'Perakende',
      align: 'right',
      label: 'Fiyat',
      cell: (p) => (
        <span className="tabular">
          {p.minRetailPrice === p.maxRetailPrice ? formatMoney(p.minRetailPrice) : `${formatMoney(p.minRetailPrice, { whole: true })} – ${formatMoney(p.maxRetailPrice, { whole: true })}`}
        </span>
      ),
    },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Maliyet (100 ml)',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          cell: (p: ProductListItem) => {
            const main = [...p.variants].sort((a, b) => b.volumeMl - a.volumeMl)[0]
            return <span className="text-muted-foreground tabular">{main?.unitCost != null ? formatMoney(main.unitCost) : '—'}</span>
          },
        }]
      : []),
    {
      key: 'stock',
      header: 'Toplam stok',
      align: 'right',
      mobile: 'value',
      cell: (p) => <span className={cn('font-medium tabular', p.totalStock <= 0 && 'text-danger')}>{formatNumber(p.totalStock)} adet</span>,
    },
    {
      key: 'status',
      header: 'Durum',
      hideBelow: 'md',
      cell: (p) => (p.isActive ? <StatusBadge tone="success">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>),
    },
  ]

  return (
    <div>
      <PageHeader
        title="Parfümler"
        description="Ürünler ve boyut varyantları (SKU). Her varyantın ayrı fiyatı, barkodu, koli içi adedi ve reçetesi vardır."
        actions={
          can(P.ProductsManage) && (
            <Button asChild>
              <Link to="/products/new">
                <Plus /> Yeni parfüm
              </Link>
            </Button>
          )
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Ürün adı, SKU veya barkod…" />
        <SelectField
          className="sm:w-48"
          value={categoryId ? String(categoryId) : null}
          onChange={(v) => list.setFilter('categoryId', v)}
          emptyLabel="Tüm kategoriler"
          options={(categories.data ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
        />
        <SelectField
          className="sm:w-44"
          value={brandId ? String(brandId) : null}
          onChange={(v) => list.setFilter('brandId', v)}
          emptyLabel="Tüm markalar"
          options={(brands.data ?? []).map((b) => ({ value: String(b.id), label: b.name }))}
        />
        <SelectField
          className="sm:w-44"
          value={stockStatus ?? null}
          onChange={(v) => list.setFilter('stockStatus', v)}
          emptyLabel="Tüm stok durumları"
          options={[
            { value: 'low', label: 'Kritik stokta' },
            { value: 'out', label: 'Stokta yok' },
          ]}
        />
        <SelectField
          className="sm:w-36"
          value={active ?? null}
          onChange={(v) => list.setFilter('active', v)}
          emptyLabel="Aktif + pasif"
          options={[
            { value: 'true', label: 'Aktif' },
            { value: 'false', label: 'Pasif' },
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={products.data?.items}
        getRowId={(p) => p.id}
        loading={products.isLoading || products.isFetching}
        error={products.error}
        onRetry={() => void products.refetch()}
        onRowClick={(p) => navigate(`/products/${p.id}`)}
        sort={{ sortBy: list.sortBy, desc: list.desc, onSortChange: list.setSort }}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: products.data?.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: Sparkles,
          title: list.search || categoryId || brandId || stockStatus ? 'Filtreye uyan ürün bulunamadı.' : 'Henüz ürün bulunmuyor.',
          description: 'Yeni bir parfüm ekleyerek başlayın; varyantlarını (30/50/100 ml) aynı ekrandan tanımlayabilirsiniz.',
          action: can(P.ProductsManage) ? (
            <Button asChild size="sm">
              <Link to="/products/new"><Plus /> Yeni parfüm</Link>
            </Button>
          ) : undefined,
        }}
      />
    </div>
  )
}

/** Ürün görseli yoksa baş harfli, koku ailesine göre tonlu yer tutucu. */
export function ProductThumb({ product, size = 'md' }: { product: Pick<ProductListItem, 'name' | 'imageUrl'>; size?: 'md' | 'lg' }) {
  const cls = size === 'lg' ? 'size-20 rounded-xl text-2xl' : 'size-10 rounded-lg text-sm'
  if (product.imageUrl) return <img src={assetUrl(product.imageUrl)} alt={product.name} className={cn(cls, 'shrink-0 border object-cover')} />
  return (
    <div className={cn(cls, 'flex shrink-0 items-center justify-center border bg-gradient-to-br from-gold-soft to-surface font-brand font-semibold text-gold')}>
      {product.name.slice(0, 1)}
    </div>
  )
}
