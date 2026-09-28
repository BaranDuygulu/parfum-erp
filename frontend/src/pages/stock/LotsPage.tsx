import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Flame, Info, Layers } from 'lucide-react'
import { useState, type MouseEvent } from 'react'
import { Link } from 'react-router'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, stockApi } from '@/services'
import type { Lot, LotQuery, StockKind } from '@/types'
import { ExpiryCell, FilterChip, KindTag, WarehouseSelect } from './components/StockBits'
import { StockDocumentDialog, type StockDocumentDraft } from './components/StockDocumentDialog'
import { qty, useParamUpdater } from './stock-utils'

const stop = (e: MouseEvent) => e.stopPropagation()
const isExpired = (l: Lot) => l.daysToExpiry !== null && l.daysToExpiry < 0

const expiryLabel = (days: number) =>
  days < 0 ? 'Süresi dolmuş olanlar' : days === 0 ? 'SKT’si bugün ya da geçmiş' : `SKT’si ${days} gün içinde (geçmişler dahil)`

/**
 * Lot / SKT takibi. URL: ?expiringWithinDays=30 (N gün içinde dolan ya da dolmuş), kind, warehouseId, includeEmpty,
 * productVariantId / materialId (tek kalemin lotları).
 */
export default function LotsPage() {
  usePageTitle('Lot ve SKT takibi')
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const canManage = can(P.StockManage)
  const list = useListParams({})
  const setParams = useParamUpdater()
  const [draft, setDraft] = useState<StockDocumentDraft | null>(null)

  const kind = list.get('kind') as StockKind | undefined
  const warehouseId = list.getNumber('warehouseId')
  const expiringWithinDays = list.getNumber('expiringWithinDays')
  const includeEmpty = list.get('includeEmpty') === 'true'
  const variantId = list.getNumber('productVariantId')
  const materialId = list.getNumber('materialId')

  const query: LotQuery = {
    ...list.query,
    kind,
    warehouseId,
    expiringWithinDays: Number.isFinite(expiringWithinDays) ? expiringWithinDays : undefined,
    includeEmpty: includeEmpty || undefined,
    productVariantId: variantId,
    materialId: variantId ? undefined : materialId,
  }
  const lots = useQuery({ queryKey: [keys.stock, 'lots', query], queryFn: () => stockApi.lots(query), placeholderData: keepPreviousData })

  const expiryOptions = [-1, 30, 60, 90]
  if (expiringWithinDays !== undefined && Number.isFinite(expiringWithinDays) && !expiryOptions.includes(expiringWithinDays)) {
    expiryOptions.push(expiringWithinDays)
  }
  const filtered = !!(list.search || kind || warehouseId || expiringWithinDays !== undefined || variantId || materialId)

  const writeOff = (l: Lot) =>
    setDraft({
      type: 'Waste',
      warehouseId: l.warehouseId,
      reason: 'SKT geçti',
      lines: [{ kind: l.kind, itemId: l.itemId, label: l.itemName, unit: l.unit, quantity: l.remainingQuantity, lotId: l.id }],
    })

  const columns: DataColumn<Lot>[] = [
    {
      key: 'lot',
      header: 'Lot',
      cell: (l) => (
        <div className="flex items-center gap-2">
          <span className="font-medium whitespace-nowrap tabular">{l.lotNo}</span>
          <KindTag kind={l.kind} />
        </div>
      ),
    },
    { key: 'item', header: 'Ürün / malzeme', cell: (l) => <ItemName lot={l} /> },
    { key: 'warehouse', header: 'Depo', hideBelow: 'lg', cell: (l) => <span className="whitespace-nowrap">{l.warehouseName}</span> },
    { key: 'remaining', header: 'Kalan / başlangıç', align: 'right', cell: (l) => <Remaining lot={l} /> },
    { key: 'expiry', header: 'SKT', cell: (l) => <ExpiryCell date={l.expiryDate} days={l.daysToExpiry} /> },
    { key: 'source', header: 'Kaynak', hideBelow: 'md', cell: (l) => <Source lot={l} /> },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Birim maliyet',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          cell: (l: Lot) => <span className="whitespace-nowrap tabular">{formatMoney(l.unitCost)}</span>,
        }]
      : []),
    { key: 'received', header: 'Giriş', hideBelow: 'xl', cell: (l) => <span className="whitespace-nowrap tabular">{formatDate(l.receivedAt)}</span> },
    ...(canManage
      ? [{
          key: 'action',
          header: '',
          align: 'right' as const,
          hideBelow: 'md' as const,
          cell: (l: Lot) =>
            isExpired(l) && l.remainingQuantity > 0 ? (
              <Button
                size="sm"
                variant="outline"
                onClick={(e) => {
                  stop(e)
                  writeOff(l)
                }}
              >
                <Flame /> Fire olarak düş
              </Button>
            ) : null,
        }]
      : []),
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title="Lot ve SKT takibi"
        description="Her stok girişi bir lot olarak izlenir: kalan miktar, son kullanma tarihi ve kaynağı (tedarikçi ya da üretim partisi)."
      />

      <Alert className="border-info/25 bg-info-soft/50">
        <Info className="text-info" />
        <AlertDescription className="text-foreground/80">
          Satış ve üretimde stok, SKT’si en yakın lottan başlanarak düşülür (FEFO). SKT’si geçmiş lotlar satışta, üretimde, numune ve hediye
          çıkışında <span className="font-medium text-foreground">kullanılmaz</span>; yalnızca fire, sayım düzeltmesi ya da transferle hareket
          ettirilebilir.{canManage && ' Süresi dolan lotları satırdaki “Fire olarak düş” ile stoktan çıkarabilirsiniz.'}
        </AlertDescription>
      </Alert>

      <div>
        <FilterBar>
          <SearchInput value={list.search} onChange={list.setSearch} placeholder="Lot no, ürün veya malzeme…" />
          <SelectField
            className="sm:w-40"
            value={kind ?? null}
            onChange={(v) => list.setFilter('kind', v)}
            emptyLabel="Mamul + malzeme"
            options={[
              { value: 'product', label: 'Mamul' },
              { value: 'material', label: 'Malzeme' },
            ]}
          />
          <WarehouseSelect className="sm:w-44" value={warehouseId} onChange={(v) => list.setFilter('warehouseId', v)} />
          <SelectField
            className="sm:w-64"
            value={expiringWithinDays !== undefined ? String(expiringWithinDays) : null}
            onChange={(v) => list.setFilter('expiringWithinDays', v)}
            emptyLabel="Tüm SKT’ler"
            options={expiryOptions.map((d) => ({ value: String(d), label: expiryLabel(d) }))}
          />
          <div className="flex h-9 items-center gap-2 px-1">
            <Switch id="lots-include-empty" checked={includeEmpty} onCheckedChange={(v) => list.setFilter('includeEmpty', v ? 'true' : null)} />
            <Label htmlFor="lots-include-empty" className="text-sm font-normal whitespace-nowrap">
              Boşalmış lotları da göster
            </Label>
          </div>
        </FilterBar>

        {(variantId || materialId) && (
          <div className="mb-4">
            <FilterChip
              label={variantId ? 'Ürün' : 'Malzeme'}
              value={lots.data?.items[0]?.itemName ?? 'Seçili kalem'}
              onClear={() => setParams({ productVariantId: null, materialId: null })}
            />
          </div>
        )}

        <DataTable
          columns={columns}
          data={lots.data?.items}
          getRowId={(l) => l.id}
          loading={lots.isLoading || lots.isFetching}
          error={lots.error}
          onRetry={() => void lots.refetch()}
          rowClassName={(l) => cn(isExpired(l) && l.remainingQuantity > 0 && 'bg-danger-soft/30', l.remainingQuantity <= 0 && 'opacity-60')}
          mobileCard={(l) => <LotMobileCard lot={l} showCost={showCost} onWriteOff={canManage ? () => writeOff(l) : undefined} />}
          pagination={{
            page: list.page,
            pageSize: list.pageSize,
            total: lots.data?.totalCount ?? 0,
            onPageChange: list.setPage,
            onPageSizeChange: list.setPageSize,
          }}
          empty={{
            icon: Layers,
            title:
              expiringWithinDays !== undefined && !list.search
                ? expiringWithinDays < 0
                  ? 'Süresi dolmuş lot yok.'
                  : `Önümüzdeki ${expiringWithinDays} günde SKT’si dolan lot yok.`
                : filtered
                  ? 'Filtreye uyan lot bulunamadı.'
                  : 'Henüz lot kaydı yok.',
            description: filtered
              ? 'Filtreleri değiştirerek diğer lotlara bakabilirsiniz.'
              : 'Satın alma, üretim ve açılış girişleri lot olarak burada listelenir.',
          }}
        />
      </div>

      {canManage && (
        <StockDocumentDialog open={!!draft} initial={draft ?? undefined} onOpenChange={(open) => !open && setDraft(null)} />
      )}
    </div>
  )
}

function ItemName({ lot }: { lot: Lot }) {
  if (lot.kind === 'material') {
    return (
      <Link to={`/materials/${lot.itemId}`} onClick={stop} className="font-medium underline-offset-4 hover:underline">
        {lot.itemName}
      </Link>
    )
  }
  return <span className="font-medium">{lot.itemName}</span>
}

function Remaining({ lot }: { lot: Lot }) {
  const percent = lot.initialQuantity > 0 ? Math.max(0, Math.min(100, (lot.remainingQuantity / lot.initialQuantity) * 100)) : 0
  return (
    <div className="ml-auto flex w-36 flex-col items-end gap-1.5">
      <span className="whitespace-nowrap tabular">
        <span className="font-medium">{qty(lot.remainingQuantity, lot.unit)}</span>
        <span className="text-muted-foreground"> / {formatNumber(lot.initialQuantity, 3)}</span>
      </span>
      <Progress
        value={percent}
        className={cn('h-1.5', isExpired(lot) ? '[&>div]:bg-danger' : percent <= 20 ? '[&>div]:bg-warning' : '[&>div]:bg-foreground/70')}
        aria-label={`Kalan %${Math.round(percent)}`}
      />
    </div>
  )
}

function Source({ lot }: { lot: Lot }) {
  if (lot.productionBatchId) {
    return (
      <Link
        to={`/production/batches/${lot.productionBatchId}`}
        onClick={stop}
        className="whitespace-nowrap text-sm font-medium underline-offset-4 hover:underline"
      >
        Üretim partisi
      </Link>
    )
  }
  if (lot.supplierName) {
    return (
      <span className="block max-w-52 truncate text-sm" title={lot.supplierName}>
        {lot.supplierName}
      </span>
    )
  }
  return <span className="text-muted-foreground">—</span>
}

function LotMobileCard({ lot, showCost, onWriteOff }: { lot: Lot; showCost: boolean; onWriteOff?: () => void }) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate">
            <ItemName lot={lot} />
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="truncate tabular">{lot.lotNo}</span>
            <KindTag kind={lot.kind} />
          </div>
        </div>
        <div className="shrink-0">
          <Remaining lot={lot} />
        </div>
      </div>
      <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div className="col-span-2 min-w-0">
          <dt className="text-muted-foreground">SKT</dt>
          <dd>
            <ExpiryCell date={lot.expiryDate} days={lot.daysToExpiry} compact />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Depo</dt>
          <dd className="truncate">{lot.warehouseName}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Kaynak</dt>
          <dd className="truncate">
            <Source lot={lot} />
          </dd>
        </div>
        {showCost && (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Birim maliyet</dt>
            <dd className="tabular">{formatMoney(lot.unitCost)}</dd>
          </div>
        )}
        <div className="min-w-0">
          <dt className="text-muted-foreground">Giriş</dt>
          <dd className="tabular">{formatDate(lot.receivedAt)}</dd>
        </div>
      </dl>
      {onWriteOff && isExpired(lot) && lot.remainingQuantity > 0 && (
        <Button size="sm" variant="outline" className="mt-3 w-full" onClick={onWriteOff}>
          <Flame /> Fire olarak düş
        </Button>
      )}
    </div>
  )
}
