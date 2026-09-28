import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowRight, FilterX, History, Lock } from 'lucide-react'
import type { MouseEvent } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { MaterialPicker, VariantPicker } from '@/components/forms/EntityPicker'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { movementTypeLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, materialsApi, stockApi, variantsApi } from '@/services'
import type { MovementQuery, StockKind, StockMovement, StockMovementType } from '@/types'
import { FilterChip, KindTag, PeriodFilter, WarehouseSelect } from './components/StockBits'
import {
  movementSourceLink, movementTypeTones, periodParams, qty, readPeriod, resolvePeriod, sourceTypeLabels, useParamUpdater, useWarehouses,
} from './stock-utils'

const movementTypes = Object.keys(movementTypeLabels) as StockMovementType[]
const stop = (e: MouseEvent) => e.stopPropagation()

/**
 * Stok hareket defteri: her stok değişikliği önceki/sonraki miktarıyla değiştirilemez bir satır olarak yazılır.
 * URL: ?productVariantId=<id> / ?materialId=<id> (kalem geçmişi), warehouseId, type, kind, period/from/to, search.
 */
export default function MovementsPage() {
  usePageTitle('Stok hareketleri')
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const list = useListParams({})
  const setParams = useParamUpdater()

  const variantId = list.getNumber('productVariantId')
  const materialId = list.getNumber('materialId')
  const kindParam = list.get('kind') as StockKind | undefined
  const kind: StockKind | undefined = variantId ? 'product' : materialId ? 'material' : kindParam
  const warehouseId = list.getNumber('warehouseId')
  const type = list.get('type') as StockMovementType | undefined
  const period = readPeriod(list.get)
  const range = resolvePeriod(period)

  const query: MovementQuery = {
    ...list.query,
    productVariantId: variantId,
    materialId: variantId ? undefined : materialId,
    kind,
    warehouseId,
    type,
    from: range.from,
    to: range.to,
  }
  const movements = useQuery({
    queryKey: [keys.stock, 'movements', query],
    queryFn: () => stockApi.movements(query),
    placeholderData: keepPreviousData,
  })

  // Seçili kalemin adı (URL'den gelindiğinde seçicide ve filtre etiketinde göstermek için).
  const variant = useQuery({
    queryKey: [keys.variants, 'lookup', variantId],
    queryFn: () => variantsApi.get(variantId!),
    enabled: !!variantId,
    staleTime: 5 * 60_000,
  })
  const material = useQuery({
    queryKey: [keys.materials, materialId],
    queryFn: () => materialsApi.get(materialId!),
    enabled: !variantId && !!materialId,
    staleTime: 5 * 60_000,
  })
  const firstRowName = movements.data?.items[0]?.itemName
  const itemLabel = variantId ? variant.data?.displayName ?? firstRowName ?? null : materialId ? material.data?.name ?? firstRowName ?? null : null
  const itemCardLink = variantId
    ? variant.data?.productId ? `/products/${variant.data.productId}` : null
    : materialId ? `/materials/${materialId}` : null

  const warehouses = useWarehouses()
  const filtered = !!(list.search || variantId || materialId || kindParam || warehouseId || type || period)

  const filterByItem = (m: StockMovement) =>
    setParams(m.kind === 'product'
      ? { productVariantId: m.itemId, materialId: null, kind: null }
      : { materialId: m.itemId, productVariantId: null, kind: null })

  const columns: DataColumn<StockMovement>[] = [
    {
      key: 'date',
      header: 'Tarih',
      cell: (m) => <span className="whitespace-nowrap tabular">{formatDateTime(m.createdAt)}</span>,
    },
    {
      key: 'item',
      header: 'Ürün / malzeme',
      cell: (m) => (
        <div className="min-w-0 max-w-72">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="truncate text-left font-medium hover:underline"
              title="Bu kalemin tüm hareketlerini göster"
              onClick={(e) => {
                e.stopPropagation()
                filterByItem(m)
              }}
            >
              {m.itemName}
            </button>
            <KindTag kind={m.kind} />
          </div>
          {m.itemCode && <div className="truncate text-xs text-muted-foreground">{m.itemCode}</div>}
        </div>
      ),
    },
    { key: 'warehouse', header: 'Depo', hideBelow: 'lg', cell: (m) => <span className="whitespace-nowrap">{m.warehouseName}</span> },
    {
      key: 'type',
      header: 'Hareket',
      cell: (m) => <StatusBadge tone={movementTypeTones[m.type]}>{movementTypeLabels[m.type]}</StatusBadge>,
    },
    { key: 'quantity', header: 'Miktar', align: 'right', cell: (m) => <SignedQuantity m={m} /> },
    {
      key: 'balance',
      header: 'Önceki → sonraki',
      align: 'right',
      hideBelow: 'md',
      cell: (m) => <BeforeAfter m={m} />,
    },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Maliyet',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          cell: (m: StockMovement) => (
            <div className="whitespace-nowrap tabular">
              <div>{formatMoney(m.totalCost)}</div>
              {m.unitCost !== null && <div className="text-xs text-muted-foreground">{formatMoney(m.unitCost)} / birim</div>}
            </div>
          ),
        }]
      : []),
    {
      key: 'lot',
      header: 'Lot',
      hideBelow: 'xl',
      cell: (m) => <span className="text-xs whitespace-nowrap tabular">{m.lotNo ?? '—'}</span>,
    },
    { key: 'doc', header: 'Belge', hideBelow: 'md', cell: (m) => <SourceLink m={m} /> },
    { key: 'user', header: 'Kullanıcı', hideBelow: 'xl', cell: (m) => <span className="text-sm whitespace-nowrap">{m.createdBy ?? '—'}</span> },
    {
      key: 'note',
      header: 'Not',
      hideBelow: 'xl',
      cell: (m) =>
        m.note ? (
          <span className="block max-w-48 truncate text-sm text-muted-foreground" title={m.note}>
            {m.note}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stok hareketleri"
        badge={
          <StatusBadge tone="muted" dot={false}>
            <Lock className="size-3" /> Değiştirilemez kayıt
          </StatusBadge>
        }
        description="Her giriş ve çıkış, önceki ve sonraki miktarıyla birlikte buraya yazılır; kayıtlar düzenlenemez veya silinemez. Hatalı bir hareket, sayım düzeltme belgesiyle dengelenir."
      />

      <div>
        <FilterBar>
          <SearchInput value={list.search} onChange={list.setSearch} placeholder="Ürün, malzeme, belge veya lot no…" />
          <SelectField
            className="sm:w-40"
            value={kind ?? null}
            onChange={(v) => setParams({ kind: v, productVariantId: null, materialId: null })}
            emptyLabel="Mamul + malzeme"
            options={[
              { value: 'product', label: 'Mamul' },
              { value: 'material', label: 'Malzeme' },
            ]}
          />
          {kind === 'product' && (
            <VariantPicker
              className="sm:w-64"
              value={variantId ?? null}
              selectedLabel={itemLabel}
              placeholder="Belirli bir ürün…"
              onChange={(v) => setParams({ productVariantId: v?.id ?? null, materialId: null, kind: null })}
            />
          )}
          {kind === 'material' && (
            <MaterialPicker
              className="sm:w-64"
              value={materialId ?? null}
              selectedLabel={itemLabel}
              placeholder="Belirli bir malzeme…"
              onChange={(m) => setParams({ materialId: m?.id ?? null, productVariantId: null, kind: null })}
            />
          )}
          <SelectField
            className="sm:w-44"
            value={type ?? null}
            onChange={(v) => list.setFilter('type', v)}
            emptyLabel="Tüm hareket tipleri"
            options={movementTypes.map((t) => ({ value: t, label: movementTypeLabels[t] }))}
          />
          <WarehouseSelect className="sm:w-44" value={warehouseId} onChange={(v) => list.setFilter('warehouseId', v)} />
        </FilterBar>

        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <PeriodFilter value={period} onChange={(v) => setParams(periodParams(v))} />
          {(variantId || materialId) && (
            <FilterChip
              label={variantId ? 'Ürün' : 'Malzeme'}
              value={itemLabel ?? 'Yükleniyor…'}
              onClear={() => setParams({ productVariantId: null, materialId: null, kind })}
            >
              {itemCardLink && (
                <Link to={itemCardLink} className="shrink-0 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                  Kartı aç
                </Link>
              )}
            </FilterChip>
          )}
          {warehouseId && (
            <FilterChip
              label="Depo"
              value={warehouses.data?.find((w) => w.id === warehouseId)?.name ?? `#${warehouseId}`}
              onClear={() => list.setFilter('warehouseId', null)}
            />
          )}
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start sm:ml-auto"
              onClick={() =>
                setParams({ search: null, productVariantId: null, materialId: null, kind: null, warehouseId: null, type: null, ...periodParams(null) })
              }
            >
              <FilterX /> Filtreleri temizle
            </Button>
          )}
        </div>

        <DataTable
          columns={columns}
          data={movements.data?.items}
          getRowId={(m) => m.id}
          loading={movements.isLoading || movements.isFetching}
          error={movements.error}
          onRetry={() => void movements.refetch()}
          mobileCard={(m) => <MovementMobileCard m={m} showCost={showCost} onItem={() => filterByItem(m)} />}
          pagination={{
            page: list.page,
            pageSize: list.pageSize,
            total: movements.data?.totalCount ?? 0,
            onPageChange: list.setPage,
            onPageSizeChange: list.setPageSize,
          }}
          empty={{
            icon: History,
            title: filtered ? 'Filtreye uyan hareket bulunamadı.' : 'Henüz stok hareketi yok.',
            description: filtered
              ? 'Tarih aralığını genişletmeyi ya da filtreleri kaldırmayı deneyin.'
              : 'Satış, üretim, satın alma ve stok belgeleri stoğu değiştirdikçe hareketler burada listelenir.',
          }}
        />
      </div>
    </div>
  )
}

function SignedQuantity({ m }: { m: StockMovement }) {
  const positive = m.quantity > 0
  return (
    <span className={cn('font-medium whitespace-nowrap tabular', positive ? 'text-success' : m.quantity < 0 ? 'text-danger' : '')}>
      {positive ? '+' : m.quantity < 0 ? '−' : ''}
      {qty(Math.abs(m.quantity), m.unit)}
    </span>
  )
}

function BeforeAfter({ m }: { m: StockMovement }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground tabular">
      {formatNumber(m.quantityBefore, 3)}
      <ArrowRight className="size-3" />
      <span className="text-foreground">{formatNumber(m.quantityAfter, 3)}</span>
    </span>
  )
}

function SourceLink({ m }: { m: StockMovement }) {
  const to = movementSourceLink(m)
  const label = sourceTypeLabels[m.sourceType]
  if (!m.documentNo) return <span className="text-muted-foreground">{label ?? '—'}</span>
  return (
    <div className="min-w-0">
      {to ? (
        <Link to={to} onClick={stop} className="font-medium whitespace-nowrap underline-offset-4 hover:underline">
          {m.documentNo}
        </Link>
      ) : (
        <span className="whitespace-nowrap">{m.documentNo}</span>
      )}
      {label && <div className="text-xs text-muted-foreground">{label}</div>}
    </div>
  )
}

function MovementMobileCard({ m, showCost, onItem }: { m: StockMovement; showCost: boolean; onItem: () => void }) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <button type="button" className="truncate text-left font-medium" onClick={onItem}>
              {m.itemName}
            </button>
            <KindTag kind={m.kind} />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <StatusBadge tone={movementTypeTones[m.type]}>{movementTypeLabels[m.type]}</StatusBadge>
            <span>{m.warehouseName}</span>
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 text-right">
          <SignedQuantity m={m} />
          <span className="text-xs">
            <BeforeAfter m={m} />
          </span>
        </div>
      </div>
      <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div className="min-w-0">
          <dt className="text-muted-foreground">Tarih</dt>
          <dd className="tabular">{formatDateTime(m.createdAt)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Belge</dt>
          <dd className="truncate">
            <SourceLink m={m} />
          </dd>
        </div>
        {m.lotNo && (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Lot</dt>
            <dd className="truncate tabular">{m.lotNo}</dd>
          </div>
        )}
        {showCost && (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Maliyet</dt>
            <dd className="tabular">{formatMoney(m.totalCost)}</dd>
          </div>
        )}
        <div className="min-w-0">
          <dt className="text-muted-foreground">Kullanıcı</dt>
          <dd className="truncate">{m.createdBy ?? '—'}</dd>
        </div>
        {m.note && (
          <div className="col-span-2 min-w-0">
            <dt className="text-muted-foreground">Not</dt>
            <dd className="truncate">{m.note}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}
