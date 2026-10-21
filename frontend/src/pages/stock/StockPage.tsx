import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, Boxes, CalendarClock, CheckCircle2, ClipboardList, Factory, FlaskConical, History, PackagePlus, PackageX, ShoppingCart,
} from 'lucide-react'
import type { MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { LabelBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, KpiCard, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { ErrorState } from '@/components/data/states'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber } from '@/lib/format'
import { stockStatusLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, stockApi } from '@/services'
import type { StockItem, StockQuery } from '@/types'
import { ExpiryCell, HintIcon, KindTag, WarehouseSelect } from './components/StockBits'
import { qty, useWarehouses } from './stock-utils'

type Mode = 'all' | 'critical'
type KindFilter = NonNullable<StockQuery['kind']>
type StatusFilter = NonNullable<StockQuery['status']>

const kindOptions: { value: KindFilter; label: string }[] = [
  { value: 'product', label: 'Mamul (parfüm)' },
  { value: 'material', label: 'Malzeme (tümü)' },
  { value: 'raw', label: 'Hammadde' },
  { value: 'packaging', label: 'Ambalaj' },
]

const EXPIRY_WINDOW = 30
const FORECAST_NOTE = 'Geçmiş tüketime (satış ve üretim) göre hesaplanan bir TAHMİNDİR; tüketim hızı değişirse süre de değişir.'

/** /stock (Stok durumu) ve /stock/critical (Kritik stok). */
export default function StockPage({ mode }: { mode: Mode }) {
  const critical = mode === 'critical'
  usePageTitle(critical ? 'Kritik stok' : 'Stok durumu')
  const navigate = useNavigate()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const list = useListParams({})

  const kind = list.get('kind') as KindFilter | undefined
  const warehouseId = list.getNumber('warehouseId')
  const status = (list.get('status') ?? (critical ? 'critical' : undefined)) as StatusFilter | undefined
  const query: StockQuery = { ...list.query, kind, warehouseId, status }

  const stock = useQuery({ queryKey: [keys.stock, 'list', query], queryFn: () => stockApi.list(query), placeholderData: keepPreviousData })
  const warehouses = useWarehouses()
  const warehouseName = warehouseId ? warehouses.data?.find((w) => w.id === warehouseId)?.name : undefined

  const openItem = (item: StockItem) => {
    if (item.kind === 'material') navigate(`/materials/${item.itemId}`)
    else if (item.productId) navigate(`/products/${item.productId}`)
  }

  const columns: DataColumn<StockItem>[] = [
    {
      key: 'item',
      header: 'Kalem',
      cell: (i) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{i.name}</span>
            <KindTag kind={i.kind} />
          </div>
          <div className="truncate text-xs text-muted-foreground">{[i.code, i.group].filter(Boolean).join(' · ')}</div>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Miktar',
      sortKey: 'quantity',
      align: 'right',
      cell: (i) => (
        <span className={cn('font-medium whitespace-nowrap tabular', i.status === 'out' && 'text-danger', i.status === 'low' && 'text-warning')}>
          {qty(i.quantity, i.unit)}
        </span>
      ),
    },
    {
      key: 'min',
      header: 'Kritik seviye',
      align: 'right',
      hideBelow: 'lg',
      cell: (i) => <span className="whitespace-nowrap text-muted-foreground tabular">{i.minStock > 0 ? qty(i.minStock, i.unit) : '—'}</span>,
    },
    { key: 'status', header: 'Durum', cell: (i) => <LabelBadge value={i.status} map={stockStatusLabels} /> },
    { key: 'warehouses', header: 'Depolar', hideBelow: 'xl', cell: (i) => <WarehouseSpread item={i} /> },
    {
      key: 'cover',
      header: (
        <span className="inline-flex items-center gap-1">
          Tahmini yeterlilik <HintIcon>{FORECAST_NOTE}</HintIcon>
        </span>
      ),
      sortKey: 'daysOfCover',
      align: 'right',
      hideBelow: 'md',
      cell: (i) => <DaysOfCover item={i} />,
    },
    {
      key: 'open',
      header: 'Açık sipariş',
      align: 'right',
      hideBelow: 'xl',
      cell: (i) =>
        i.openOrderQuantity > 0 ? (
          <span className="whitespace-nowrap tabular" title="Onaylanmış, henüz sevk edilmemiş toptan sipariş miktarı">
            {qty(i.openOrderQuantity, i.unit)}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { key: 'expiry', header: 'En yakın SKT', hideBelow: 'lg', cell: (i) => <ExpiryCell date={i.nearestExpiry} /> },
    ...(showCost
      ? [{
          key: 'value',
          header: 'Stok değeri',
          sortKey: 'value',
          align: 'right' as const,
          hideBelow: 'lg' as const,
          cell: (i: StockItem) => <span className="whitespace-nowrap tabular">{formatMoney(i.stockValue)}</span>,
        }]
      : []),
    ...(critical
      ? [{ key: 'action', header: '', align: 'right' as const, cell: (i: StockItem) => <ReplenishAction item={i} /> }]
      : []),
  ]

  const filtered = !!(list.search || kind || warehouseId || (status && !(critical && status === 'critical')))

  return (
    <div className="space-y-4">
      <PageHeader
        title={critical ? 'Kritik stok' : 'Stok durumu'}
        description={
          critical
            ? 'Minimum seviyenin altına düşen ya da tükenen kalemler. Mamulü üretime, malzemeyi satın almaya buradan gönderin.'
            : 'Mamul ve malzeme stoklarının depo bazında güncel durumu, tahmini yeterlilik süresi ve en yakın son kullanma tarihi.'
        }
        actions={
          <>
            {!critical && can(P.StockManage) && (
              <Button onClick={() => navigate('/stock/documents?new=Opening')}>
                <PackagePlus /> Stok girişi
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to="/stock/movements"><History /> Hareket defteri</Link>
            </Button>
            {critical ? (
              can(P.PurchasingView) && (
                <Button asChild>
                  <Link to="/purchasing?tab=suggestions"><ShoppingCart /> Satın alma önerileri</Link>
                </Button>
              )
            ) : (
              <Button asChild>
                <Link to="/stock/critical"><AlertTriangle /> Kritik stok</Link>
              </Button>
            )}
          </>
        }
      />

      <OverviewCards showCost={showCost} />

      <div>
        <FilterBar>
          <SearchInput value={list.search} onChange={list.setSearch} placeholder="Ad, SKU veya malzeme kodu…" />
          <SelectField className="sm:w-44" value={kind ?? null} onChange={(v) => list.setFilter('kind', v)} emptyLabel="Tüm kalemler" options={kindOptions} />
          <WarehouseSelect className="sm:w-48" value={warehouseId} onChange={(v) => list.setFilter('warehouseId', v)} />
          {critical ? (
            <SelectField
              className="sm:w-48"
              value={status ?? 'critical'}
              onChange={(v) => list.setFilter('status', v === 'critical' ? null : v)}
              options={[
                { value: 'critical', label: 'Kritik + tükenen' },
                { value: 'low', label: 'Yalnız kritik' },
                { value: 'out', label: 'Yalnız tükenen' },
              ]}
            />
          ) : (
            <SelectField
              className="sm:w-44"
              value={status ?? null}
              onChange={(v) => list.setFilter('status', v)}
              emptyLabel="Tüm durumlar"
              options={[
                { value: 'ok', label: 'Yeterli' },
                { value: 'low', label: 'Kritik' },
                { value: 'out', label: 'Tükendi' },
                { value: 'critical', label: 'Kritik + tükenen' },
              ]}
            />
          )}
        </FilterBar>
        {warehouseId && (
          <p className="-mt-2 mb-3 text-xs text-muted-foreground">
            Miktar, durum ve tahmini yeterlilik yalnızca <span className="font-medium text-foreground">{warehouseName ?? 'seçili depo'}</span> için
            hesaplanıyor.
          </p>
        )}

        <DataTable
          columns={columns}
          data={stock.data?.items}
          getRowId={(i) => `${i.kind}-${i.itemId}`}
          loading={stock.isLoading || stock.isFetching}
          error={stock.error}
          onRetry={() => void stock.refetch()}
          onRowClick={openItem}
          rowClassName={(i) => (i.status === 'out' ? 'bg-danger-soft/25' : undefined)}
          mobileCard={(i) => <StockMobileCard item={i} showCost={showCost} critical={critical} />}
          sort={{ sortBy: list.sortBy, desc: list.desc, onSortChange: list.setSort }}
          pagination={{
            page: list.page,
            pageSize: list.pageSize,
            total: stock.data?.totalCount ?? 0,
            onPageChange: list.setPage,
            onPageSizeChange: list.setPageSize,
          }}
          empty={
            critical && !filtered
              ? {
                  icon: CheckCircle2,
                  title: 'Kritik seviyede kalem yok.',
                  description: 'Tüm mamul ve malzemeler minimum stok seviyesinin üzerinde.',
                }
              : {
                  icon: Boxes,
                  title: filtered ? 'Filtreye uyan kalem bulunamadı.' : 'Henüz stok kaydı yok.',
                  description: filtered
                    ? 'Arama ya da filtreleri değiştirip tekrar deneyin.'
                    : 'Ürün ve malzeme tanımlandıkça stok durumları burada listelenir.',
                }
          }
        />
      </div>
    </div>
  )
}

// ---------------- Özet kartları ----------------

function OverviewCards({ showCost }: { showCost: boolean }) {
  const navigate = useNavigate()
  const overview = useQuery({ queryKey: [keys.stock, 'overview'], queryFn: stockApi.overview })
  // Kart, tıklanınca açılan lot listesiyle birebir aynı sayıyı göstersin diye o listenin toplamı kullanılır
  // (overview.expiringLotCount sistem ayarındaki uyarı eşiğine göre sayar; varsayılanı 60 gündür).
  const expiring = useQuery({
    queryKey: [keys.stock, 'lots', { expiringWithinDays: EXPIRY_WINDOW, pageSize: 1 }],
    queryFn: () => stockApi.lots({ expiringWithinDays: EXPIRY_WINDOW, pageSize: 1 }),
  })
  const o = overview.data
  const loading = overview.isLoading

  if (overview.isError) {
    return (
      <div className="rounded-xl border bg-card shadow-soft">
        <ErrorState className="py-6" message={errorMessage(overview.error)} onRetry={() => void overview.refetch()} />
      </div>
    )
  }

  const expiringCount = expiring.data?.totalCount ?? 0
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      {showCost ? (
        <>
          <KpiCard
            label="Mamul stok değeri"
            icon={FlaskConical}
            accent
            loading={loading}
            value={formatMoney(o?.productStockValue, { whole: true })}
            hint={o ? `${formatNumber(o.productSkuCount)} SKU · maliyet üzerinden` : undefined}
          />
          <KpiCard
            label="Malzeme stok değeri"
            icon={Boxes}
            loading={loading}
            value={formatMoney(o?.materialStockValue, { whole: true })}
            hint={o ? `${formatNumber(o.materialCount)} malzeme` : undefined}
          />
        </>
      ) : (
        <>
          <KpiCard label="Mamul (SKU)" icon={FlaskConical} accent loading={loading} value={formatNumber(o?.productSkuCount)} hint="Tanımlı ürün varyantı" />
          <KpiCard label="Malzeme" icon={Boxes} loading={loading} value={formatNumber(o?.materialCount)} hint="Hammadde ve ambalaj" />
        </>
      )}
      <KpiCard
        label="Kritik seviyede"
        icon={AlertTriangle}
        loading={loading}
        value={formatNumber(o?.lowCount)}
        hint="Minimumun altında"
        className={cn(!!o?.lowCount && 'border-warning/40')}
        onClick={() => navigate('/stock/critical?status=low')}
      />
      <KpiCard
        label="Tükenen"
        icon={PackageX}
        loading={loading}
        value={formatNumber(o?.outCount)}
        hint="Stok sıfır"
        className={cn(!!o?.outCount && 'border-danger/40')}
        onClick={() => navigate('/stock/critical?status=out')}
      />
      <KpiCard
        label="SKT'si yaklaşan lot"
        icon={CalendarClock}
        loading={expiring.isLoading}
        value={expiring.isError ? '—' : formatNumber(expiringCount)}
        hint={`${EXPIRY_WINDOW} gün içinde · süresi dolanlar dahil`}
        className={cn('col-span-2 sm:col-span-1', expiringCount > 0 && 'border-warning/40')}
        onClick={() => navigate(`/stock/lots?expiringWithinDays=${EXPIRY_WINDOW}`)}
      />
    </div>
  )
}

// ---------------- Hücreler ----------------

function DaysOfCover({ item }: { item: StockItem }) {
  if (item.quantity <= 0) return <span className="text-danger">Tükendi</span>
  if (item.daysOfCover === null || item.averageDailyUsage === null) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="cursor-help text-muted-foreground">—</span>
        </TooltipTrigger>
        <TooltipContent>Son dönemde tüketim olmadığı için tahmin yapılamıyor.</TooltipContent>
      </Tooltip>
    )
  }
  const days = item.daysOfCover
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className={cn(
            'cursor-help whitespace-nowrap tabular underline decoration-muted-foreground/50 decoration-dotted underline-offset-4',
            days <= 7 ? 'font-medium text-danger' : days <= 14 ? 'font-medium text-warning' : '',
          )}
        >
          ≈ {formatNumber(days, days < 10 ? 1 : 0)} gün
        </span>
      </TooltipTrigger>
      <TooltipContent className="max-w-72 text-left leading-relaxed">
        Günlük ortalama tüketim ≈ {formatNumber(item.averageDailyUsage, 2)} {unitLabels[item.unit]}. Bu hızla mevcut stok yaklaşık{' '}
        {formatNumber(days, 1)} gün yeter. {FORECAST_NOTE}
      </TooltipContent>
    </Tooltip>
  )
}

function WarehouseSpread({ item, inline }: { item: StockItem; inline?: boolean }) {
  const rows = item.byWarehouse.filter((w) => w.quantity !== 0)
  if (rows.length === 0) return <span className="text-muted-foreground">—</span>
  if (inline) {
    return (
      <span className="text-muted-foreground">
        {rows.map((w, idx) => (
          <span key={w.warehouseId}>
            {idx > 0 && ' · '}
            {w.warehouseName} <span className="text-foreground tabular">{formatNumber(w.quantity, 3)}</span>
          </span>
        ))}
      </span>
    )
  }
  return (
    <ul className="min-w-36 space-y-0.5 text-xs">
      {rows.slice(0, 3).map((w) => (
        <li key={w.warehouseId} className="flex justify-between gap-3">
          <span className="max-w-36 truncate text-muted-foreground">{w.warehouseName}</span>
          <span className="tabular">{formatNumber(w.quantity, 3)}</span>
        </li>
      ))}
      {rows.length > 3 && <li className="text-muted-foreground">+{rows.length - 3} depo</li>}
    </ul>
  )
}

/** Kritik stokta ikmal eylemi: mamul → üretim emri, malzeme → satın alma siparişi. */
function ReplenishAction({ item, block }: { item: StockItem; block?: boolean }) {
  const { can } = useAuth()
  const stop = (e: MouseEvent) => e.stopPropagation()
  if (item.kind === 'product') {
    if (!can(P.ProductionManage)) return null
    return (
      <Button asChild size="sm" variant="outline" className={cn(block && 'w-full')}>
        <Link to={`/production/orders?new=1&variantId=${item.itemId}`} onClick={stop}>
          <Factory /> Üret
        </Link>
      </Button>
    )
  }
  if (!can(P.PurchasingManage)) return null
  return (
    <Button asChild size="sm" variant="outline" className={cn(block && 'w-full')}>
      <Link to={`/purchasing?new=1&materialId=${item.itemId}`} onClick={stop}>
        <ClipboardList /> Sipariş ver
      </Link>
    </Button>
  )
}

function StockMobileCard({ item, showCost, critical }: { item: StockItem; showCost: boolean; critical: boolean }) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{item.name}</span>
            <KindTag kind={item.kind} />
          </div>
          <div className="truncate text-xs text-muted-foreground">{[item.code, item.group].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={cn('font-medium tabular', item.status === 'out' && 'text-danger', item.status === 'low' && 'text-warning')}>
            {qty(item.quantity, item.unit)}
          </span>
          <LabelBadge value={item.status} map={stockStatusLabels} />
        </div>
      </div>
      <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div className="min-w-0">
          <dt className="text-muted-foreground">Kritik seviye</dt>
          <dd className="tabular">{item.minStock > 0 ? qty(item.minStock, item.unit) : '—'}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Tahmini yeterlilik</dt>
          <dd>
            <DaysOfCover item={item} />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">En yakın SKT</dt>
          <dd>
            <ExpiryCell date={item.nearestExpiry} compact />
          </dd>
        </div>
        {showCost ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Stok değeri</dt>
            <dd className="tabular">{formatMoney(item.stockValue)}</dd>
          </div>
        ) : item.openOrderQuantity > 0 ? (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Açık sipariş</dt>
            <dd className="tabular">{qty(item.openOrderQuantity, item.unit)}</dd>
          </div>
        ) : null}
        <div className="col-span-2 min-w-0">
          <dt className="text-muted-foreground">Depolar</dt>
          <dd className="truncate">
            <WarehouseSpread item={item} inline />
          </dd>
        </div>
      </dl>
      {critical && (
        <div className="mt-3">
          <ReplenishAction item={item} block />
        </div>
      )}
    </div>
  )
}
