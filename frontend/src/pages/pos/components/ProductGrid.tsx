import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { PackageSearch } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, ErrorState } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatMoney, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { keys, variantsApi } from '@/services'
import type { VariantLookup } from '@/types'

interface Props {
  search: string
  categoryId: number | null
  warehouseId: number | null
  inStockOnly: boolean
  /** Sepetteki adetler (kart üstünde rozet). */
  cartQuantities: Map<number, number>
  onAdd: (variant: VariantLookup) => void
}

const PAGE = 36

/** POS ürün ızgarası: dokunmatik ekran için büyük kartlar; stok seçili mağaza deposuna göredir. */
export function ProductGrid({ search, categoryId, warehouseId, inStockOnly, cartQuantities, onAdd }: Props) {
  const [limit, setLimit] = useState(PAGE)
  const [lastKey, setLastKey] = useState('')
  const filterKey = `${search}|${categoryId}|${warehouseId}|${inStockOnly}`
  if (filterKey !== lastKey) {
    setLastKey(filterKey)
    setLimit(PAGE)
  }

  const query = useQuery({
    queryKey: [keys.variants, 'pos', search, categoryId, warehouseId, inStockOnly, limit],
    queryFn: async () => {
      const page = await variantsApi.lookup({
        search: search || undefined, categoryId: categoryId ?? undefined, warehouseId: warehouseId ?? undefined, onlyActive: true,
        inStock: inStockOnly || undefined, pageSize: limit,
      })
      return page
    },
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })

  if (query.isLoading) {
    return (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2.5">
        {Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}
      </div>
    )
  }
  if (query.error) return <ErrorState message={(query.error as Error).message} onRetry={() => void query.refetch()} />

  const items = query.data?.items ?? []
  if (items.length === 0) {
    return (
      <EmptyState
        icon={PackageSearch}
        title={search ? `"${search}" için ürün bulunamadı.` : 'Bu filtrede satışa açık ürün yok.'}
        description={inStockOnly ? 'Yalnız stokta olanlar gösteriliyor; filtreyi kapatarak tüm ürünleri görebilirsiniz.' : 'Barkodu okutmayı ya da farklı bir arama yapmayı deneyin.'}
      />
    )
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2.5">
        {items.map((v) => {
          const inCart = cartQuantities.get(v.id) ?? 0
          const out = v.stock <= 0
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => onAdd(v)}
              className={cn(
                'group relative flex min-h-32 flex-col rounded-xl border bg-card p-3 text-left shadow-soft transition-all hover:-translate-y-px hover:border-foreground/20 hover:shadow-lift active:translate-y-0',
                out && 'opacity-60',
                inCart > 0 && 'border-gold/50 ring-1 ring-gold/30',
              )}
            >
              <div className="flex items-start gap-2.5">
                {v.imageUrl ? (
                  <img src={v.imageUrl} alt="" className="size-10 shrink-0 rounded-lg border object-cover" />
                ) : (
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-gradient-to-br from-gold-soft to-surface font-brand text-sm font-semibold text-gold">
                    {v.productName.slice(0, 1)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="line-clamp-2 text-sm leading-tight font-medium">{v.productName}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">{v.name}</div>
                </div>
              </div>
              <div className="mt-auto flex items-end justify-between gap-2 pt-3">
                <span className="text-base font-semibold tabular">{formatMoney(v.retailPrice)}</span>
                <span className={cn('text-[11px] tabular', out ? 'text-danger' : v.stock < 5 ? 'text-warning' : 'text-muted-foreground')}>
                  {out ? 'Stokta yok' : `${formatNumber(v.stock)} adet`}
                </span>
              </div>
              {inCart > 0 && (
                <span className="absolute -top-2 -right-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-gold px-1.5 text-xs font-semibold text-gold-foreground tabular">
                  {inCart}
                </span>
              )}
            </button>
          )
        })}
      </div>
      {(query.data?.totalCount ?? 0) > items.length && (
        <div className="flex justify-center">
          <Button variant="outline" size="sm" onClick={() => setLimit((l) => l + PAGE)} disabled={query.isFetching}>
            Daha fazla göster ({formatNumber((query.data?.totalCount ?? 0) - items.length)} ürün daha)
          </Button>
        </div>
      )}
    </div>
  )
}
