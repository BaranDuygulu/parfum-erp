import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Droplets, Lightbulb, PackageOpen, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatQuantity } from '@/lib/format'
import { materialTypeLabels, packagingMaterialTypes, rawMaterialTypes, stockStatusLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, materialsApi, stockApi } from '@/services'
import type { MaterialKind, MaterialListItem, MaterialType, StockItem } from '@/types'
import { CoverValue } from '@/pages/products/components/StockBits'
import { daysUntil, expiryText, expiryTone } from '@/pages/products/components/stock-helpers'
import { MaterialFormDialog } from './components/MaterialFormDialog'

const STOCK_SCAN_LIMIT = 200

/** Hammaddeler (/materials/raw) ve Ambalajlar (/materials/packaging) listesi. */
export default function MaterialsPage({ kind }: { kind: MaterialKind }) {
  const isRaw = kind === 'Raw'
  const title = isRaw ? 'Hammaddeler' : 'Ambalajlar'
  usePageTitle(title)
  const navigate = useNavigate()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const canManage = can(P.MaterialsManage)
  const [createOpen, setCreateOpen] = useState(false)

  const list = useListParams({ sortBy: 'name' })
  const critical = list.get('critical') === 'true'
  const active = list.get('active')
  const types = isRaw ? rawMaterialTypes : packagingMaterialTypes
  const rawType = list.get('type') as MaterialType | undefined
  const type = rawType && types.includes(rawType) ? rawType : undefined

  const query = {
    ...list.query,
    kind,
    type,
    criticalOnly: critical || undefined,
    isActive: active === undefined ? undefined : active === 'true',
  }
  const materials = useQuery({
    queryKey: [keys.materials, query],
    queryFn: () => materialsApi.list(query),
    placeholderData: keepPreviousData,
  })

  // Tahmini yeterlilik (günlük tüketime göre) malzeme listesinde yok; stok özetinden aynı aramayla eşlenir.
  const stockQuery = { kind: 'material' as const, search: list.search || undefined, page: 1, pageSize: STOCK_SCAN_LIMIT }
  const stock = useQuery({
    queryKey: [keys.stock, 'list', stockQuery],
    queryFn: () => stockApi.list(stockQuery),
    enabled: can(P.StockView),
    staleTime: 60_000,
  })
  const stockById = useMemo(() => new Map<number, StockItem>((stock.data?.items ?? []).map((s) => [s.itemId, s])), [stock.data])

  const filtered = !!(list.search || type || critical || active !== undefined)

  const columns: DataColumn<MaterialListItem>[] = [
    {
      key: 'name',
      header: 'Malzeme',
      sortKey: 'name',
      cell: (m) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{m.name}</span>
            {!m.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
          </div>
          <div className="font-mono text-xs text-muted-foreground">{m.code}</div>
        </div>
      ),
    },
    { key: 'type', header: 'Tür', sortKey: 'type', hideBelow: 'md', cell: (m) => materialTypeLabels[m.type] },
    {
      key: 'stock',
      header: 'Stok',
      align: 'right',
      cell: (m) => (
        <span className={cn('font-medium tabular whitespace-nowrap', m.stockStatus === 'out' && 'text-danger', m.stockStatus === 'low' && 'text-warning')}>
          {formatQuantity(m.stock, unitLabels[m.unit])}
        </span>
      ),
    },
    {
      key: 'min',
      header: 'Kritik seviye',
      sortKey: 'minStock',
      align: 'right',
      hideBelow: 'lg',
      cell: (m) => <span className="text-muted-foreground tabular whitespace-nowrap">{formatQuantity(m.minStock, unitLabels[m.unit])}</span>,
    },
    { key: 'status', header: 'Durum', cell: (m) => <LabelBadge value={m.stockStatus} map={stockStatusLabels} /> },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Birim maliyet',
          sortKey: 'unitCost',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          cell: (m: MaterialListItem) => (
            <span className="tabular whitespace-nowrap">
              {formatMoney(m.unitCost)}
              {m.unitCost !== null && <span className="text-xs text-muted-foreground"> / {unitLabels[m.unit]}</span>}
            </span>
          ),
        }]
      : []),
    ...(can(P.StockView)
      ? [{
          key: 'cover',
          header: 'Yeterlilik',
          hideBelow: 'lg' as const,
          cell: (m: MaterialListItem) => {
            if (stock.isLoading) return <span className="text-muted-foreground">…</span>
            const days = stockById.get(m.id)?.daysOfCover
            return days === null || days === undefined ? <span className="text-xs text-muted-foreground">Tüketim yok</span> : <CoverValue days={days} />
          },
        }]
      : []),
    ...(isRaw
      ? [{
          key: 'expiry',
          header: 'En yakın SKT',
          hideBelow: 'xl' as const,
          cell: (m: MaterialListItem) => {
            if (!m.nearestExpiry) return <span className="text-muted-foreground">—</span>
            const days = daysUntil(m.nearestExpiry)
            const tone = expiryTone(days)
            return (
              <span className={cn('tabular whitespace-nowrap', tone === 'danger' && 'text-danger', tone === 'warning' && 'text-warning')} title={expiryText(days)}>
                {formatDate(m.nearestExpiry)}
              </span>
            )
          },
        }]
      : []),
    {
      key: 'supplier',
      header: 'Tedarikçi',
      hideBelow: 'xl',
      cell: (m) => <span className="line-clamp-1 max-w-48 text-muted-foreground">{m.defaultSupplierName ?? '—'}</span>,
    },
  ]

  return (
    <div>
      <PageHeader
        title={title}
        description={
          isRaw
            ? 'Esans, alkol, sabitleyici ve çözücüler. Stoklar lot ve son kullanma tarihiyle izlenir; üretimde FEFO ile tüketilir.'
            : 'Şişe, kapak, pompa, kutu ve etiketler. Stoklar satın alma ile girer, üretimde reçeteye göre düşer.'
        }
        actions={
          <>
            {can(P.PurchasingView) && (
              <Button variant="outline" asChild>
                <Link to="/purchasing?tab=suggestions">
                  <Lightbulb /> Satın alma önerileri
                </Link>
              </Button>
            )}
            {canManage && (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus /> {isRaw ? 'Yeni hammadde' : 'Yeni ambalaj'}
              </Button>
            )}
          </>
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Malzeme adı veya kodu…" />
        <SelectField
          className="sm:w-44"
          value={type ?? null}
          onChange={(v) => list.setFilter('type', v)}
          emptyLabel="Tüm türler"
          options={types.map((t) => ({ value: t, label: materialTypeLabels[t] }))}
        />
        <SelectField
          className="sm:w-52"
          value={critical ? 'true' : null}
          onChange={(v) => list.setFilter('critical', v)}
          emptyLabel="Tüm stok durumları"
          options={[{ value: 'true', label: 'Kritik seviyenin altında' }]}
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
        data={materials.data?.items}
        getRowId={(m) => m.id}
        loading={materials.isLoading || materials.isFetching}
        error={materials.error}
        onRetry={() => void materials.refetch()}
        onRowClick={(m) => navigate(`/materials/${m.id}`)}
        rowClassName={(m) => (!m.isActive ? 'opacity-70' : undefined)}
        sort={{ sortBy: list.sortBy, desc: list.desc, onSortChange: list.setSort }}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: materials.data?.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        mobileCard={(m) => {
          const days = stockById.get(m.id)?.daysOfCover
          return (
            <div className="px-4 py-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate font-medium">{m.name}</div>
                  <div className="mt-0.5 text-xs text-muted-foreground">
                    <span className="font-mono">{m.code}</span> · {materialTypeLabels[m.type]}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className={cn('font-medium tabular', m.stockStatus === 'out' && 'text-danger', m.stockStatus === 'low' && 'text-warning')}>
                    {formatQuantity(m.stock, unitLabels[m.unit])}
                  </div>
                  <div className="text-[11px] text-muted-foreground tabular">kritik {formatQuantity(m.minStock, unitLabels[m.unit])}</div>
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                <LabelBadge value={m.stockStatus} map={stockStatusLabels} />
                {!m.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
                {days !== null && days !== undefined && <CoverValue days={days} />}
                {showCost && m.unitCost !== null && (
                  <span className="ml-auto text-muted-foreground tabular">
                    {formatMoney(m.unitCost)} / {unitLabels[m.unit]}
                  </span>
                )}
              </div>
            </div>
          )
        }}
        empty={{
          icon: isRaw ? Droplets : PackageOpen,
          title: filtered ? 'Filtreye uyan malzeme bulunamadı.' : isRaw ? 'Henüz hammadde yok.' : 'Henüz ambalaj malzemesi yok.',
          description: filtered
            ? undefined
            : isRaw
              ? 'Esans, alkol ve sabitleyicileri ekleyin; reçeteler ve satın alma bu kayıtları kullanır.'
              : 'Şişe, kapak, pompa, kutu ve etiketleri ekleyin; reçeteler ve satın alma bu kayıtları kullanır.',
          action:
            canManage && !filtered ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus /> {isRaw ? 'Yeni hammadde' : 'Yeni ambalaj'}
              </Button>
            ) : undefined,
        }}
      />

      {canManage && (
        <MaterialFormDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          kind={kind}
          onSaved={(m) => navigate(`/materials/${m.id}`)}
        />
      )}
    </div>
  )
}
