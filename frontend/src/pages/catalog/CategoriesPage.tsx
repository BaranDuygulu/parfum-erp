import { useQuery } from '@tanstack/react-query'
import { CornerDownRight, FolderTree, Pencil, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { useConfirm } from '@/components/forms/confirm'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { invalidateBusinessData, queryClient } from '@/lib/query'
import { cn } from '@/lib/utils'
import { catalogApi, keys } from '@/services'
import type { Category } from '@/types'
import { CategoryFormDialog } from './components/CatalogDialogs'

interface CategoryRow extends Category {
  depth: number
  childNames: string[]
}

/** Kategorileri ağaç sırasına dizer: her üst kategorinin hemen altında alt kategorileri (girintili). */
function toTree(categories: Category[]): CategoryRow[] {
  const ids = new Set(categories.map((c) => c.id))
  const children = new Map<number | null, Category[]>()
  for (const c of categories) {
    const parent = c.parentId !== null && ids.has(c.parentId) ? c.parentId : null
    children.set(parent, [...(children.get(parent) ?? []), c])
  }
  const rows: CategoryRow[] = []
  const visited = new Set<number>()
  const walk = (parent: number | null, depth: number) => {
    const list = [...(children.get(parent) ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'tr'))
    for (const c of list) {
      if (visited.has(c.id)) continue
      visited.add(c.id)
      rows.push({ ...c, depth, childNames: (children.get(c.id) ?? []).map((x) => x.name) })
      walk(c.id, depth + 1)
    }
  }
  walk(null, 0)
  // Birbirini üst gösteren (döngüdeki) kayıtlar da listede görünsün.
  for (const c of categories) if (!visited.has(c.id)) rows.push({ ...c, depth: 0, childNames: [] })
  return rows
}

export default function CategoriesPage() {
  usePageTitle('Kategoriler')
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { can } = useAuth()
  const canManage = can(P.ProductsManage)
  const list = useListParams()
  const active = list.get('active')
  const [dialog, setDialog] = useState<{ open: boolean; category: Category | null }>({ open: false, category: null })

  const categories = useQuery({ queryKey: [keys.categories], queryFn: catalogApi.categories })

  const rows = useMemo(() => {
    const tree = toTree(categories.data ?? [])
    const term = list.search.trim().toLocaleLowerCase('tr-TR')
    return tree.filter((c) => {
      if (active !== undefined && c.isActive !== (active === 'true')) return false
      if (!term) return true
      return [c.name, c.description, c.parentName].some((t) => t?.toLocaleLowerCase('tr-TR').includes(term))
    })
  }, [categories.data, list.search, active])

  const filtered = !!list.search || active !== undefined
  const totalProducts = (categories.data ?? []).reduce((s, c) => s + c.productCount, 0)

  const remove = async (category: Category) => {
    const children = (categories.data ?? []).filter((c) => c.parentId === category.id)
    const ok = await confirm({
      title: `${category.name} silinsin mi?`,
      description:
        category.productCount > 0
          ? `Bu kategoride ${formatNumber(category.productCount)} ürün var. Silebilmek için önce ürünleri başka kategoriye taşıyın; dilerseniz kategoriyi pasife alabilirsiniz.`
          : children.length > 0
            ? `Alt kategorileri var (${children.map((c) => c.name).join(', ')}). Silmeden önce bunları başka bir üst kategoriye bağlamanız önerilir.`
            : 'Kategori listeden kaldırılır. Bu işlem geri alınamaz.',
      confirmText: 'Sil',
      destructive: true,
    })
    if (!ok) return
    try {
      await catalogApi.deleteCategory(category.id)
      toast.success(`${category.name} silindi.`)
      await Promise.all([queryClient.invalidateQueries({ queryKey: [keys.categories] }), invalidateBusinessData()])
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const actions = (c: CategoryRow) =>
    canManage && (
      <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`${c.name} düzenle`} onClick={() => setDialog({ open: true, category: c })}>
              <Pencil />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Düzenle</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-danger"
              aria-label={`${c.name} sil`}
              onClick={() => void remove(c)}
            >
              <Trash2 />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Sil</TooltipContent>
        </Tooltip>
      </div>
    )

  const columns: DataColumn<CategoryRow>[] = [
    {
      key: 'name',
      header: 'Kategori',
      cell: (c) => (
        <div className="flex items-center gap-2" style={{ paddingLeft: `${c.depth * 1.25}rem` }}>
          {c.depth > 0 && <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground" />}
          <div className="min-w-0">
            <div className="truncate font-medium">{c.name}</div>
            {c.childNames.length > 0 && <div className="text-xs text-muted-foreground">{c.childNames.length} alt kategori</div>}
          </div>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Açıklama',
      hideBelow: 'md',
      cell: (c) => <span className="line-clamp-2 max-w-md text-muted-foreground">{c.description || '—'}</span>,
    },
    {
      key: 'products',
      header: 'Ürün',
      align: 'right',
      cell: (c) => (
        <Link
          to={`/products?categoryId=${c.id}`}
          onClick={(e) => e.stopPropagation()}
          className={cn('font-medium tabular hover:underline', c.productCount === 0 && 'text-muted-foreground')}
        >
          {formatNumber(c.productCount)}
        </Link>
      ),
    },
    {
      key: 'status',
      header: 'Durum',
      cell: (c) => (c.isActive ? <StatusBadge tone="success">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>),
    },
    ...(canManage ? [{ key: 'actions', header: <span className="sr-only">İşlemler</span>, align: 'right' as const, cell: actions }] : []),
  ]

  return (
    <div>
      <PageHeader
        title="Kategoriler"
        description={
          categories.data
            ? `${formatNumber(categories.data.length)} kategori · ${formatNumber(totalProducts)} ürün. Bir kategoriye tıklayarak ürünlerini görebilirsiniz.`
            : 'Ürünleri gruplamak için kullanılan kategoriler.'
        }
        actions={
          canManage && (
            <Button onClick={() => setDialog({ open: true, category: null })}>
              <Plus /> Yeni kategori
            </Button>
          )
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Kategori adı veya açıklama…" />
        <SelectField
          className="sm:w-40"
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
        data={categories.data ? rows : undefined}
        getRowId={(c) => c.id}
        loading={categories.isLoading}
        error={categories.error}
        onRetry={() => void categories.refetch()}
        onRowClick={(c) => navigate(`/products?categoryId=${c.id}`)}
        rowClassName={(c) => (!c.isActive ? 'opacity-70' : undefined)}
        mobileCard={(c) => (
          <div className="flex items-start gap-3 px-4 py-3.5">
            <div className="min-w-0 flex-1" style={{ paddingLeft: `${Math.min(c.depth, 3) * 0.875}rem` }}>
              <div className="flex flex-wrap items-center gap-2">
                {c.depth > 0 && <CornerDownRight className="size-3.5 text-muted-foreground" />}
                <span className="font-medium">{c.name}</span>
                {!c.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
              </div>
              {c.description && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{c.description}</p>}
              <p className="mt-1 text-xs text-muted-foreground tabular">{formatNumber(c.productCount)} ürün</p>
            </div>
            {actions(c)}
          </div>
        )}
        empty={{
          icon: FolderTree,
          title: filtered ? 'Filtreye uyan kategori bulunamadı.' : 'Henüz kategori yok.',
          description: filtered ? undefined : 'Ürünlerinizi Eau de Parfum, Extrait, Numune gibi kategorilerle gruplayın.',
          action:
            canManage && !filtered ? (
              <Button size="sm" onClick={() => setDialog({ open: true, category: null })}>
                <Plus /> Yeni kategori
              </Button>
            ) : undefined,
        }}
      />

      <CategoryFormDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        category={dialog.category}
        categories={categories.data ?? []}
      />
    </div>
  )
}
