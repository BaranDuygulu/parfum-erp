import { useMutation, useQuery } from '@tanstack/react-query'
import { MoreHorizontal, Pencil, Plus, Star, Tags, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { useConfirm } from '@/components/forms/confirm'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { priceListTypeLabels } from '@/lib/labels'
import { invalidateBusinessData } from '@/lib/query'
import { keys, pricingApi } from '@/services'
import type { PriceList, PriceListType } from '@/types'
import { PriceListDialog } from './PriceListDialog'

const normalize = (text: string) => text.toLocaleLowerCase('tr-TR')

/** Fiyat listeleri: perakende/toptan listeler, varsayılanlar, kademe ve müşteri sayıları. */
export default function PriceListsPage() {
  usePageTitle('Fiyat listeleri')
  const navigate = useNavigate()
  const confirm = useConfirm()
  const list = useListParams()
  const type = list.get('type') as PriceListType | undefined
  const [dialog, setDialog] = useState<PriceList | 'new' | null>(null)

  const lists = useQuery({ queryKey: [keys.priceLists], queryFn: pricingApi.lists })

  const remove = useMutation({
    mutationFn: (l: PriceList) => pricingApi.delete(l.id),
    onSuccess: async (_, l) => {
      toast.success(`${l.name} silindi.`)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const term = normalize(list.search.trim())
  const filtered = useMemo(
    () =>
      (lists.data ?? []).filter(
        (l) => (!type || l.type === type) && (!term || normalize(`${l.name} ${l.description ?? ''}`).includes(term)),
      ),
    [lists.data, type, term],
  )

  const askDelete = async (l: PriceList) => {
    if (await confirm({
      title: `"${l.name}" silinsin mi?`,
      description: `Listedeki ${formatNumber(l.tierCount)} kademe fiyatı da silinir. Bu işlem geri alınamaz.`,
      confirmText: 'Listeyi sil',
      destructive: true,
    })) remove.mutate(l)
  }

  const deleteBlock = (l: PriceList) =>
    l.isDefault ? 'Varsayılan liste silinemez; önce başka bir listeyi varsayılan yapın.' : l.customerCount > 0 ? 'Bu listeye atanmış müşteriler var.' : null

  const columns: DataColumn<PriceList>[] = [
    {
      key: 'name',
      header: 'Liste',
      mobile: 'title',
      cell: (l) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-medium">
            <span className="truncate">{l.name}</span>
            {l.isDefault && <Star className="size-3.5 shrink-0 fill-gold text-gold" aria-label="Varsayılan" />}
          </div>
          {l.description && <div className="truncate text-xs text-muted-foreground">{l.description}</div>}
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Tür',
      mobile: 'subtitle',
      cell: (l) => (
        <div className="flex flex-wrap gap-1">
          <StatusBadge tone={l.type === 'Wholesale' ? 'info' : 'neutral'} dot={false}>{priceListTypeLabels[l.type]}</StatusBadge>
          {l.isDefault && <StatusBadge tone="gold" dot={false}>Varsayılan</StatusBadge>}
        </div>
      ),
    },
    {
      key: 'vat',
      header: 'Fiyatlar',
      hideBelow: 'lg',
      cell: (l) => <span className="text-sm">{l.pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'}</span>,
    },
    {
      key: 'items',
      header: 'Kalemler',
      align: 'right',
      label: 'Kalemler',
      cell: (l) =>
        l.tierCount === 0 ? (
          <span className="text-sm text-muted-foreground">Kademe yok</span>
        ) : (
          <span className="text-sm whitespace-nowrap tabular">
            {formatNumber(l.variantCount)} ürün <span className="text-muted-foreground">· {formatNumber(l.tierCount)} kademe</span>
          </span>
        ),
    },
    {
      key: 'customers',
      header: 'Müşteri',
      align: 'right',
      label: 'Bağlı müşteri',
      cell: (l) => <span className="tabular">{formatNumber(l.customerCount)}</span>,
    },
    {
      key: 'status',
      header: 'Durum',
      hideBelow: 'md',
      cell: (l) => (l.isActive ? <StatusBadge tone="success">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>),
    },
    {
      key: 'actions',
      header: <span className="sr-only">İşlemler</span>,
      align: 'right',
      mobile: 'value',
      cell: (l) => {
        const block = deleteBlock(l)
        return (
          <div onClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={`${l.name} için işlemler`}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={() => navigate(`/settings/price-lists/${l.id}`)}>
                  <Tags /> Kademe fiyatları
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setDialog(l)}>
                  <Pencil /> Listeyi düzenle
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" disabled={!!block} onSelect={() => void askDelete(l)}>
                  <Trash2 /> Sil
                </DropdownMenuItem>
                {block && <p className="px-2 pb-1.5 text-[11px] text-muted-foreground">{block}</p>}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )
      },
    },
  ]

  return (
    <div>
      <PageHeader
        title="Fiyat listeleri"
        description="Perakende ve toptan fiyat listeleri. Toptan listelerde miktar kademeleri tanımlanır; müşteriye atanan liste siparişte fiyatı belirler."
        actions={
          <Button onClick={() => setDialog('new')}>
            <Plus /> Yeni liste
          </Button>
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Liste adı…" />
        <SelectField
          className="sm:w-44"
          value={type ?? null}
          onChange={(v) => list.setFilter('type', v)}
          emptyLabel="Tüm türler"
          options={(['Retail', 'Wholesale'] as const).map((t) => ({ value: t, label: priceListTypeLabels[t] }))}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={lists.data ? filtered : undefined}
        getRowId={(l) => l.id}
        loading={lists.isLoading}
        error={lists.error}
        onRetry={() => void lists.refetch()}
        onRowClick={(l) => navigate(`/settings/price-lists/${l.id}`)}
        rowClassName={(l) => (!l.isActive ? 'opacity-70' : undefined)}
        empty={{
          icon: Tags,
          title: term || type ? 'Filtreye uyan fiyat listesi yok.' : 'Henüz fiyat listesi yok.',
          description: term || type ? undefined : 'Toptan müşterileriniz için kademeli fiyat listesi oluşturarak başlayın.',
          action: term || type ? undefined : (
            <Button size="sm" onClick={() => setDialog('new')}>
              <Plus /> Yeni liste
            </Button>
          ),
        }}
      />

      <PriceListDialog
        open={dialog !== null}
        list={dialog === 'new' ? null : dialog}
        onOpenChange={(open) => !open && setDialog(null)}
        onSaved={(saved) => {
          if (dialog === 'new') navigate(`/settings/price-lists/${saved.id}`)
        }}
      />
    </div>
  )
}
