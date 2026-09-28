import { useQuery } from '@tanstack/react-query'
import { FlaskConical, Info, Plus } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatRelative } from '@/lib/format'
import { P } from '@/lib/permissions'
import { keys, recipesApi } from '@/services'
import type { RecipeListItem } from '@/types'

type SortKey = 'name' | 'cost' | 'items' | 'updated'

const sorters: Record<SortKey, (a: RecipeListItem, b: RecipeListItem) => number> = {
  name: (a, b) => a.productName.localeCompare(b.productName, 'tr') || a.variantName.localeCompare(b.variantName, 'tr', { numeric: true }),
  cost: (a, b) => (a.unitCost ?? -1) - (b.unitCost ?? -1),
  items: (a, b) => a.itemCount - b.itemCount,
  updated: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
}

/** Reçeteler (ürün başına versiyonlu malzeme listesi). Liste sunucudan tek seferde gelir; sıralama ve sayfalama ekranda yapılır. */
export default function RecipesPage() {
  usePageTitle('Reçeteler')
  const navigate = useNavigate()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const list = useListParams({ sortBy: 'name' })

  const recipes = useQuery({
    queryKey: [keys.recipes, 'list', list.search],
    queryFn: () => recipesApi.list(list.search || undefined),
    placeholderData: (prev) => prev,
  })

  const sortKey = (list.sortBy as SortKey) in sorters ? (list.sortBy as SortKey) : 'name'
  const sorted = useMemo(() => {
    const rows = [...(recipes.data ?? [])].sort(sorters[sortKey])
    return list.desc ? rows.reverse() : rows
  }, [recipes.data, sortKey, list.desc])
  const pageRows = sorted.slice((list.page - 1) * list.pageSize, list.page * list.pageSize)

  const columns: DataColumn<RecipeListItem>[] = [
    {
      key: 'product',
      header: 'Ürün / varyant',
      sortKey: 'name',
      mobile: 'title',
      cell: (r) => (
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-surface text-muted-foreground">
            <FlaskConical className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate font-medium">
              {r.productName} <span className="text-muted-foreground">{r.variantName}</span>
            </div>
            <div className="truncate text-xs text-muted-foreground">{r.sku}{r.name !== `${r.productName} ${r.variantName}` && ` · ${r.name}`}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'version',
      header: 'Aktif versiyon',
      mobile: 'subtitle',
      cell: (r) =>
        r.activeVersionNo !== null ? (
          <span className="inline-flex items-center gap-2 text-sm">
            <StatusBadge tone="gold" dot={false}>v{r.activeVersionNo}</StatusBadge>
            {r.versionCount > 1 && <span className="text-xs text-muted-foreground">{r.versionCount} versiyon</span>}
          </span>
        ) : (
          <StatusBadge tone="warning">Aktif versiyon yok</StatusBadge>
        ),
    },
    {
      key: 'items',
      header: 'Kalem',
      sortKey: 'items',
      align: 'right',
      hideBelow: 'md',
      label: 'Kalem',
      cell: (r) => <span className="tabular">{r.itemCount}</span>,
    },
    ...(showCost
      ? [
          {
            key: 'cost',
            header: 'Birim maliyet',
            sortKey: 'cost',
            align: 'right' as const,
            mobile: 'value' as const,
            cell: (r: RecipeListItem) => <span className="font-medium tabular">{formatMoney(r.unitCost)}</span>,
          },
          {
            key: 'stockCost',
            header: 'Stok ort. maliyeti',
            align: 'right' as const,
            hideBelow: 'xl' as const,
            label: 'Stok ort. maliyeti',
            cell: (r: RecipeListItem) => (
              <span className="text-muted-foreground tabular" title="Stoktaki ürünün üretimlerden oluşan ağırlıklı ortalama maliyeti">
                {formatMoney(r.productUnitCost)}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'updated',
      header: 'Son güncelleme',
      sortKey: 'updated',
      hideBelow: 'lg',
      label: 'Güncelleme',
      cell: (r) => (
        <span className="text-sm whitespace-nowrap" title={formatDate(r.updatedAt)}>
          {formatRelative(r.updatedAt)}
        </span>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="Reçeteler"
        description="Her ürün boyutunun (varyant) malzeme listesi. Reçeteler versiyonludur: değişiklik yeni versiyon olarak kaydedilir, geçmiş üretimler kendi versiyonuyla izlenir."
        actions={
          can(P.RecipesManage) && (
            <Button asChild>
              <Link to="/production/recipes/new">
                <Plus /> Yeni reçete
              </Link>
            </Button>
          )
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Ürün adı, SKU veya reçete adı…" />
        {showCost && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground sm:ml-auto">
            <Info className="size-3.5 shrink-0" />
            Maliyetler malzemelerin güncel ağırlıklı ortalama maliyetinden otomatik hesaplanır.
          </p>
        )}
      </FilterBar>

      <DataTable
        columns={columns}
        data={recipes.data ? pageRows : undefined}
        getRowId={(r) => r.id}
        loading={recipes.isLoading || recipes.isFetching}
        error={recipes.error}
        onRetry={() => void recipes.refetch()}
        onRowClick={(r) => navigate(`/production/recipes/${r.id}`)}
        sort={{ sortBy: sortKey, desc: list.desc, onSortChange: list.setSort }}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: sorted.length,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: FlaskConical,
          title: list.search ? 'Aramaya uyan reçete bulunamadı.' : 'Henüz reçete bulunmuyor.',
          description: 'Reçete, bir ürün boyutunu üretmek için gereken esans, alkol ve ambalaj miktarlarını tanımlar.',
          action: can(P.RecipesManage) ? (
            <Button asChild size="sm">
              <Link to="/production/recipes/new"><Plus /> Yeni reçete</Link>
            </Button>
          ) : undefined,
        }}
      />
    </div>
  )
}
