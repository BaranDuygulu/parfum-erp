import { useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Tags, Trash2 } from 'lucide-react'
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
import { formatNumber, initials } from '@/lib/format'
import { P } from '@/lib/permissions'
import { invalidateBusinessData, queryClient } from '@/lib/query'
import { cn } from '@/lib/utils'
import { catalogApi, keys } from '@/services'
import type { Brand } from '@/types'
import { BrandFormDialog } from './components/CatalogDialogs'

export default function BrandsPage() {
  usePageTitle('Markalar')
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { can } = useAuth()
  const canManage = can(P.ProductsManage)
  const list = useListParams()
  const active = list.get('active')
  const [dialog, setDialog] = useState<{ open: boolean; brand: Brand | null }>({ open: false, brand: null })

  const brands = useQuery({ queryKey: [keys.brands], queryFn: catalogApi.brands })

  const rows = useMemo(() => {
    const term = list.search.trim().toLocaleLowerCase('tr-TR')
    return (brands.data ?? []).filter((b) => {
      if (active !== undefined && b.isActive !== (active === 'true')) return false
      if (!term) return true
      return [b.name, b.description].some((t) => t?.toLocaleLowerCase('tr-TR').includes(term))
    })
  }, [brands.data, list.search, active])

  const filtered = !!list.search || active !== undefined
  const totalProducts = (brands.data ?? []).reduce((s, b) => s + b.productCount, 0)

  const remove = async (brand: Brand) => {
    const ok = await confirm({
      title: `${brand.name} silinsin mi?`,
      description:
        brand.productCount > 0
          ? `Bu markaya bağlı ${formatNumber(brand.productCount)} ürün var. Silebilmek için önce ürünlerin markasını değiştirin; dilerseniz markayı pasife alabilirsiniz.`
          : 'Marka listeden kaldırılır. Bu işlem geri alınamaz.',
      confirmText: 'Sil',
      destructive: true,
    })
    if (!ok) return
    try {
      await catalogApi.deleteBrand(brand.id)
      toast.success(`${brand.name} silindi.`)
      await Promise.all([queryClient.invalidateQueries({ queryKey: [keys.brands] }), invalidateBusinessData()])
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const actions = (b: Brand) =>
    canManage && (
      <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`${b.name} düzenle`} onClick={() => setDialog({ open: true, brand: b })}>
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
              aria-label={`${b.name} sil`}
              onClick={() => void remove(b)}
            >
              <Trash2 />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Sil</TooltipContent>
        </Tooltip>
      </div>
    )

  const monogram = (b: Brand) => (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-surface font-brand text-base font-semibold text-foreground/80">
      {initials(b.name)}
    </span>
  )

  const columns: DataColumn<Brand>[] = [
    {
      key: 'name',
      header: 'Marka',
      cell: (b) => (
        <div className="flex items-center gap-3">
          {monogram(b)}
          <span className="truncate font-medium">{b.name}</span>
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Açıklama',
      hideBelow: 'md',
      cell: (b) => <span className="line-clamp-2 max-w-md text-muted-foreground">{b.description || '—'}</span>,
    },
    {
      key: 'products',
      header: 'Ürün',
      align: 'right',
      cell: (b) => (
        <Link
          to={`/products?brandId=${b.id}`}
          onClick={(e) => e.stopPropagation()}
          className={cn('font-medium tabular hover:underline', b.productCount === 0 && 'text-muted-foreground')}
        >
          {formatNumber(b.productCount)}
        </Link>
      ),
    },
    {
      key: 'status',
      header: 'Durum',
      cell: (b) => (b.isActive ? <StatusBadge tone="success">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>),
    },
    ...(canManage ? [{ key: 'actions', header: <span className="sr-only">İşlemler</span>, align: 'right' as const, cell: actions }] : []),
  ]

  return (
    <div>
      <PageHeader
        title="Markalar"
        description={
          brands.data
            ? `${formatNumber(brands.data.length)} marka · ${formatNumber(totalProducts)} ürün. Bir markaya tıklayarak ürünlerini görebilirsiniz.`
            : 'Ürünlerin bağlı olduğu markalar ve koleksiyonlar.'
        }
        actions={
          canManage && (
            <Button onClick={() => setDialog({ open: true, brand: null })}>
              <Plus /> Yeni marka
            </Button>
          )
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Marka adı veya açıklama…" />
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
        data={brands.data ? rows : undefined}
        getRowId={(b) => b.id}
        loading={brands.isLoading}
        error={brands.error}
        onRetry={() => void brands.refetch()}
        onRowClick={(b) => navigate(`/products?brandId=${b.id}`)}
        rowClassName={(b) => (!b.isActive ? 'opacity-70' : undefined)}
        mobileCard={(b) => (
          <div className="flex items-start gap-3 px-4 py-3.5">
            {monogram(b)}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{b.name}</span>
                {!b.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
              </div>
              {b.description && <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{b.description}</p>}
              <p className="mt-1 text-xs text-muted-foreground tabular">{formatNumber(b.productCount)} ürün</p>
            </div>
            {actions(b)}
          </div>
        )}
        empty={{
          icon: Tags,
          title: filtered ? 'Filtreye uyan marka bulunamadı.' : 'Henüz marka yok.',
          description: filtered ? undefined : 'Ürünlerinizi marka ve koleksiyonlara göre gruplamak için bir marka ekleyin.',
          action:
            canManage && !filtered ? (
              <Button size="sm" onClick={() => setDialog({ open: true, brand: null })}>
                <Plus /> Yeni marka
              </Button>
            ) : undefined,
        }}
      />

      <BrandFormDialog open={dialog.open} onOpenChange={(open) => setDialog((d) => ({ ...d, open }))} brand={dialog.brand} />
    </div>
  )
}
