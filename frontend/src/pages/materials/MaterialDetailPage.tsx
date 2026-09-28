import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, Boxes, CalendarClock, FlaskConical, Gauge, Layers, Loader2, Pencil, ShoppingCart, Trash2, Truck, Wallet,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { DetailList, KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatQuantity, formatSignedPercent } from '@/lib/format'
import { costReasonLabels, materialKindLabels, materialTypeLabels, purchaseStatusLabels, stockStatusLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, materialsApi, stockApi } from '@/services'
import type { CostHistoryEntry, MaterialDetail, MaterialLot, MaterialUsage } from '@/types'
import { CoverValue, ForecastTag, MovementsTable, WarehouseDistribution } from '@/pages/products/components/StockBits'
import { coverDate, expiryText, expiryTone } from '@/pages/products/components/stock-helpers'
import { MaterialFormDialog } from './components/MaterialFormDialog'
import { useOpenPurchaseOrders, type OpenOrderLine } from './components/useOpenPurchaseOrders'

export default function MaterialDetailPage() {
  const { id } = useParams()
  const materialId = Number(id)
  const valid = Number.isInteger(materialId) && materialId > 0
  const material = useQuery({ queryKey: [keys.materials, materialId], queryFn: () => materialsApi.get(materialId), enabled: valid })
  usePageTitle(material.data?.name ?? 'Malzeme')

  if (!valid || material.isError) {
    const notFound = !valid || (material.error instanceof ApiError && material.error.status === 404)
    return (
      <div>
        <PageHeader title="Malzeme" back={{ to: '/materials/raw', label: 'Hammaddeler' }} />
        <ErrorState
          message={notFound ? 'Malzeme bulunamadı. Silinmiş olabilir.' : errorMessage(material.error)}
          onRetry={notFound ? undefined : () => void material.refetch()}
        />
      </div>
    )
  }
  if (!material.data) return <PageSkeleton />
  return <MaterialView m={material.data} />
}

type TabKey = 'movements' | 'usage' | 'suppliers' | 'costs' | 'orders'

function MaterialView({ m }: { m: MaterialDetail }) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const canStock = can(P.StockView)
  const canPurchasing = can(P.PurchasingView)
  const canManage = can(P.MaterialsManage)
  const unit = unitLabels[m.unit]
  const listPath = m.kind === 'Raw' ? '/materials/raw' : '/materials/packaging'
  const [editOpen, setEditOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Depo dağılımı malzeme detayında yok; stok özetinde koduyla aranır.
  const stockQuery = { kind: 'material' as const, search: m.code, page: 1, pageSize: 20 }
  const stock = useQuery({ queryKey: [keys.stock, 'list', stockQuery], queryFn: () => stockApi.list(stockQuery), enabled: canStock })
  const stockItem = stock.data?.items.find((s) => s.itemId === m.id) ?? null

  const open = useOpenPurchaseOrders(m.id, canPurchasing)

  const tabs: { key: TabKey; label: string }[] = [
    ...(canStock ? [{ key: 'movements' as const, label: 'Hareketler' }] : []),
    { key: 'usage', label: `Reçeteler (${m.usedIn.length})` },
    ...(canPurchasing ? [{ key: 'orders' as const, label: `Açık siparişler${open.lines.length ? ` (${open.lines.length})` : ''}` }] : []),
    ...(showCost ? [{ key: 'suppliers' as const, label: 'Tedarikçi fiyatları' }, { key: 'costs' as const, label: 'Maliyet geçmişi' }] : []),
  ]
  const [tab, setTab] = useState<TabKey>(tabs[0].key)
  const showTab = (key: TabKey) => {
    setTab(key)
    document.getElementById('material-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const remove = async () => {
    const blockers = [
      m.stock > 0 && `stokta ${formatQuantity(m.stock, unit)} var`,
      m.usedIn.length > 0 && `${m.usedIn.length} aktif reçetede kullanılıyor`,
    ].filter(Boolean)
    const ok = await confirm({
      title: `${m.name} silinsin mi?`,
      description:
        blockers.length > 0
          ? `Bu malzeme silinemez: ${blockers.join(', ')}. Kullanımdan kaldırmak için düzenleyip pasife alabilirsiniz.`
          : 'Malzeme listeden kaldırılır. Geçmiş hareket ve alış kayıtları korunur.',
      confirmText: 'Sil',
      destructive: true,
    })
    if (!ok) return
    setDeleting(true)
    try {
      await materialsApi.delete(m.id)
      toast.success(`${m.name} silindi.`)
      // Önce sayfadan çık: silinen kaydın sorgusu yeniden çekilip 404 göstermesin.
      navigate(listPath, { replace: true })
      void invalidateBusinessData()
    } catch (e) {
      toast.error(errorMessage(e))
    } finally {
      setDeleting(false)
    }
  }

  const purchaseLink = `/purchasing?new=1&materialId=${m.id}${m.defaultSupplierId ? `&supplierId=${m.defaultSupplierId}` : ''}`
  const expiredQty = Math.max(0, m.stock - m.usableStock)
  const stockValue = m.unitCost !== null ? m.stock * m.unitCost : null
  const finishDate = coverDate(m.daysOfCover)

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ to: listPath, label: m.kind === 'Raw' ? 'Hammaddeler' : 'Ambalajlar' }}
        title={m.name}
        badge={
          <>
            <LabelBadge value={m.stockStatus as 'ok' | 'low' | 'out'} map={stockStatusLabels} />
            {!m.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
          </>
        }
        description={
          <span>
            <span className="font-mono">{m.code}</span> · {materialKindLabels[m.kind]} · {materialTypeLabels[m.type]} · stok birimi {unit}
          </span>
        }
        actions={
          <>
            {can(P.PurchasingManage) && (
              <Button asChild>
                <Link to={purchaseLink}>
                  <ShoppingCart /> Satın alma siparişi
                </Link>
              </Button>
            )}
            {canManage && (
              <>
                <Button variant="outline" onClick={() => setEditOpen(true)}>
                  <Pencil /> Düzenle
                </Button>
                <Button variant="destructive" onClick={() => void remove()} disabled={deleting}>
                  {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />} Sil
                </Button>
              </>
            )}
          </>
        }
      />

      <div className={cn('grid grid-cols-2 gap-3', 'lg:grid-cols-3 xl:grid-cols-5')}>
        <KpiCard
          label="Mevcut stok"
          icon={Boxes}
          accent
          value={
            <span className={cn(m.stockStatus === 'out' && 'text-danger', m.stockStatus === 'low' && 'text-warning')}>
              {formatQuantity(m.stock, unit)}
            </span>
          }
          hint={
            expiredQty > 0
              ? `Kullanılabilir ${formatQuantity(m.usableStock, unit)} · SKT geçmiş ${formatQuantity(expiredQty, unit)}`
              : `Kritik seviye ${formatQuantity(m.minStock, unit)}`
          }
          className={cn(expiredQty > 0 && 'border-warning/40')}
        />
        {showCost && (
          <KpiCard
            label="Stok değeri"
            icon={Wallet}
            value={formatMoney(stockValue, { whole: (stockValue ?? 0) >= 10_000 })}
            hint={m.unitCost !== null ? `Birim maliyet ${formatMoney(m.unitCost)} / ${unit}` : 'Maliyet henüz oluşmadı'}
          />
        )}
        <KpiCard
          label="Günlük tüketim"
          icon={Gauge}
          value={m.averageDailyUsage !== null ? `≈ ${formatQuantity(m.averageDailyUsage, unit)}` : '—'}
          hint={
            <span className="inline-flex items-center gap-1.5">
              <ForecastTag /> Son 30 günde {formatQuantity(m.consumedLast30Days, unit)} tüketildi
            </span>
          }
        />
        <KpiCard
          label="Tahmini bitiş"
          icon={CalendarClock}
          value={m.daysOfCover !== null ? <CoverValue days={m.daysOfCover} showTag={false} /> : '—'}
          hint={
            m.daysOfCover !== null ? (
              <span className="inline-flex items-center gap-1.5">
                <ForecastTag /> {finishDate ? `≈ ${finishDate}` : 'Uzun süre yeterli'} · kullanılabilir stoğa göre
              </span>
            ) : (
              'Son 30 günde üretim tüketimi yok'
            )
          }
        />
        {canPurchasing && (
          <KpiCard
            label="Açık sipariş (yoldaki)"
            icon={Truck}
            loading={open.loading}
            value={open.error ? '—' : formatQuantity(open.onOrder, unit)}
            hint={
              open.error
                ? 'Siparişler yüklenemedi'
                : open.placedCount > 0 || open.draftCount > 0
                  ? [
                      open.placedCount > 0 && `${open.placedCount} sipariş`,
                      open.draftCount > 0 && `taslak ${formatQuantity(open.draftQuantity, unit)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Açık sipariş yok'
            }
            onClick={open.lines.length > 0 ? () => showTab('orders') : undefined}
          />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Malzeme bilgileri" className="lg:col-span-2">
          <DetailList
            items={[
              { label: 'Kod', value: <span className="font-mono">{m.code}</span> },
              { label: 'Tür', value: `${materialKindLabels[m.kind]} · ${materialTypeLabels[m.type]}` },
              { label: 'Stok birimi', value: unit },
              { label: 'Kritik stok seviyesi', value: formatQuantity(m.minStock, unit) },
              {
                label: 'Tercih edilen tedarikçi',
                value: m.defaultSupplierName ? (
                  m.defaultSupplierId && can(P.SuppliersView, P.PurchasingView) ? (
                    <Link to={`/suppliers/${m.defaultSupplierId}`} className="underline-offset-2 hover:underline">
                      {m.defaultSupplierName}
                    </Link>
                  ) : (
                    m.defaultSupplierName
                  )
                ) : (
                  <span className="text-muted-foreground">Seçilmedi</span>
                ),
              },
              { label: 'Birim maliyet (ağırlıklı ort.)', value: `${formatMoney(m.unitCost)} / ${unit}`, hidden: !showCost },
              { label: 'Son alış fiyatı', value: `${formatMoney(m.lastPurchasePrice)} / ${unit}`, hidden: !showCost },
              { label: 'Yoğunluk', value: m.density !== null ? `${formatNumber(m.density, 4)} g/ml` : '—' },
              { label: 'Raf ömrü', value: m.shelfLifeDays !== null ? `${formatNumber(m.shelfLifeDays)} gün` : '—' },
              { label: 'Durum', value: m.isActive ? 'Aktif' : 'Pasif' },
            ]}
          />
          {m.description && <p className="mt-4 rounded-lg bg-surface/60 px-3 py-2.5 text-sm text-pretty">{m.description}</p>}
        </SectionCard>

        {canStock && (
          <SectionCard title="Depo dağılımı" description={`Toplam ${formatQuantity(m.stock, unit)}`}>
            {stock.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : stock.isError ? (
              <ErrorState className="py-6" message={errorMessage(stock.error)} onRetry={() => void stock.refetch()} />
            ) : (
              <WarehouseDistribution rows={stockItem?.byWarehouse ?? []} unit={unit} />
            )}
          </SectionCard>
        )}
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Lotlar</h2>
          <p className="text-sm text-muted-foreground">
            Stokta kalan ve son 90 günde teslim alınan lotlar. Üretim, son kullanma tarihi en yakın lottan tüketir (FEFO).
          </p>
        </div>
        <LotsTable lots={m.lots} unit={unit} showCost={showCost} />
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">Geçmiş ve bağlantılar</h2>
        <Tabs id="material-tabs" value={tab} onValueChange={(v) => setTab(v as TabKey)} className="scroll-mt-20 gap-3">
          <div className="-mx-1 overflow-x-auto px-1 no-scrollbar">
            <TabsList>
              {tabs.map((t) => (
                <TabsTrigger key={t.key} value={t.key} className="px-3">
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {canStock && (
            <TabsContent value="movements">
              <MovementsTable query={{ materialId: m.id }} allLink={`/stock/movements?materialId=${m.id}`} unit={m.unit} showCost={showCost} />
            </TabsContent>
          )}
          <TabsContent value="usage">
            <UsageTable rows={m.usedIn} />
          </TabsContent>
          {canPurchasing && (
            <TabsContent value="orders">
              <OpenOrdersTable state={open} unit={unit} showCost={showCost} purchaseLink={can(P.PurchasingManage) ? purchaseLink : null} />
            </TabsContent>
          )}
          {showCost && (
            <>
              <TabsContent value="suppliers">
                <SupplierPrices m={m} unit={unit} />
              </TabsContent>
              <TabsContent value="costs">
                <CostHistoryTable rows={m.costHistory} unit={unit} />
              </TabsContent>
            </>
          )}
        </Tabs>
      </section>

      {canManage && <MaterialFormDialog open={editOpen} onOpenChange={setEditOpen} kind={m.kind} material={m} />}
    </div>
  )
}

function LotsTable({ lots, unit, showCost }: { lots: MaterialLot[]; unit: string; showCost: boolean }) {
  const columns: DataColumn<MaterialLot>[] = [
    {
      key: 'lot',
      header: 'Lot',
      mobile: 'title',
      cell: (l) => (
        <div>
          <div className="font-mono text-sm font-medium">{l.lotNo}</div>
          <div className="text-xs text-muted-foreground">{l.warehouseName}</div>
        </div>
      ),
    },
    {
      key: 'remaining',
      header: 'Kalan',
      align: 'right',
      mobile: 'value',
      cell: (l) => {
        const share = l.initialQuantity > 0 ? Math.min(1, Math.max(0, l.remainingQuantity / l.initialQuantity)) : 0
        return (
          <div className="ml-auto w-full max-w-40">
            <div className={cn('tabular whitespace-nowrap', l.remainingQuantity <= 0 && 'text-muted-foreground')}>
              {formatQuantity(l.remainingQuantity, unit)}
              <span className="text-xs text-muted-foreground"> / {formatNumber(l.initialQuantity, 3)}</span>
            </div>
            <div className="mt-1 hidden h-1 overflow-hidden rounded-full bg-muted md:block">
              <div className="h-full rounded-full bg-foreground/60" style={{ width: `${Math.round(share * 100)}%` }} />
            </div>
          </div>
        )
      },
    },
    {
      key: 'expiry',
      header: 'SKT',
      mobile: 'subtitle',
      cell: (l) =>
        l.expiryDate ? (
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="tabular">{formatDate(l.expiryDate)}</span>
            {l.remainingQuantity > 0 && <StatusBadge tone={expiryTone(l.daysToExpiry, l.isExpired)}>{expiryText(l.daysToExpiry, l.isExpired)}</StatusBadge>}
          </span>
        ) : (
          <span className="text-muted-foreground">SKT yok</span>
        ),
    },
    { key: 'supplier', header: 'Tedarikçi', hideBelow: 'lg', cell: (l) => <span className="text-muted-foreground">{l.supplierName ?? '—'}</span> },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Alış fiyatı',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          cell: (l: MaterialLot) => <span className="tabular whitespace-nowrap">{formatMoney(l.unitCost)}</span>,
        }]
      : []),
    { key: 'received', header: 'Giriş', hideBelow: 'md', cell: (l) => <span className="text-muted-foreground tabular">{formatDate(l.receivedAt)}</span> },
  ]
  return (
    <DataTable
      columns={columns}
      data={lots}
      getRowId={(l) => l.id}
      rowClassName={(l) => (l.remainingQuantity <= 0 ? 'opacity-60' : undefined)}
      empty={{ icon: Layers, title: 'Stokta lot yok.', description: 'Mal kabulde her teslimat lot numarası ve son kullanma tarihiyle stoğa girer.' }}
    />
  )
}

function UsageTable({ rows }: { rows: MaterialUsage[] }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const canOpen = can(P.RecipesView, P.ProductionView)
  const columns: DataColumn<MaterialUsage>[] = [
    {
      key: 'product',
      header: 'Ürün',
      mobile: 'title',
      cell: (r) => (
        <span className="font-medium">
          {r.productName} <span className="font-normal text-muted-foreground">{r.variantName}</span>
        </span>
      ),
    },
    {
      key: 'quantity',
      header: 'Birim başına miktar',
      align: 'right',
      mobile: 'value',
      cell: (r) => <span className="tabular">{formatQuantity(r.quantity, unitLabels[r.unit])}</span>,
    },
    {
      key: 'link',
      header: <span className="sr-only">Reçete</span>,
      align: 'right',
      mobile: 'hidden',
      cell: () => (canOpen ? <span className="text-xs text-muted-foreground">Reçeteyi aç →</span> : null),
    },
  ]
  return (
    <DataTable
      columns={columns}
      data={rows}
      getRowId={(r) => r.recipeId}
      onRowClick={canOpen ? (r) => navigate(`/production/recipes/${r.recipeId}`) : undefined}
      empty={{ icon: FlaskConical, title: 'Bu malzeme hiçbir aktif reçetede kullanılmıyor.', description: 'Reçetelerin yalnızca aktif sürümleri listelenir.' }}
    />
  )
}

function OpenOrdersTable({
  state, unit, showCost, purchaseLink,
}: { state: ReturnType<typeof useOpenPurchaseOrders>; unit: string; showCost: boolean; purchaseLink: string | null }) {
  const navigate = useNavigate()
  const today = new Date().toISOString().slice(0, 10)
  const columns: DataColumn<OpenOrderLine>[] = [
    {
      key: 'order',
      header: 'Sipariş',
      mobile: 'title',
      cell: (l) => (
        <div>
          <div className="font-mono font-medium">{l.order.orderNo}</div>
          <div className="text-xs text-muted-foreground">{l.order.supplierName}</div>
        </div>
      ),
    },
    { key: 'status', header: 'Durum', cell: (l) => <LabelBadge value={l.order.status} map={purchaseStatusLabels} /> },
    {
      key: 'expected',
      header: 'Beklenen teslim',
      mobile: 'subtitle',
      cell: (l) => {
        const late = !!l.order.expectedDate && l.order.expectedDate < today && l.order.status !== 'Draft'
        return l.order.expectedDate ? (
          <span className={cn('tabular', late && 'text-danger')}>
            {formatDate(l.order.expectedDate)}
            {late && ' · gecikti'}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )
      },
    },
    {
      key: 'qty',
      header: 'Kalan / sipariş',
      align: 'right',
      mobile: 'value',
      cell: (l) => (
        <span className="tabular whitespace-nowrap">
          {formatQuantity(l.item.remainingQuantity, unit)}
          <span className="text-xs text-muted-foreground"> / {formatNumber(l.item.quantity, 3)}</span>
        </span>
      ),
    },
    ...(showCost
      ? [{
          key: 'price',
          header: 'Birim fiyat',
          align: 'right' as const,
          hideBelow: 'lg' as const,
          cell: (l: OpenOrderLine) => <span className="tabular">{formatMoney(l.item.unitPrice)}</span>,
        }]
      : []),
  ]
  return (
    <div className="space-y-2">
      <DataTable
        columns={columns}
        data={state.loading ? undefined : state.lines}
        getRowId={(l) => `${l.order.id}-${l.item.id}`}
        loading={state.loading}
        error={state.error}
        onRetry={state.refetch}
        onRowClick={(l) => navigate(`/purchasing/orders/${l.order.id}`)}
        empty={{
          icon: ShoppingCart,
          title: 'Bu malzeme için açık satın alma siparişi yok.',
          action: purchaseLink ? (
            <Button size="sm" asChild>
              <Link to={purchaseLink}>
                <ShoppingCart /> Satın alma siparişi oluştur
              </Link>
            </Button>
          ) : undefined,
        }}
      />
      {state.truncated && (
        <p className="flex items-center gap-1.5 text-xs text-warning">
          <AlertTriangle className="size-3.5" /> Yalnızca en yeni 50 açık sipariş tarandı.
        </p>
      )}
    </div>
  )
}

interface SupplierPriceRow {
  supplierName: string
  lastPrice: number | null
  lastDate: string
  minPrice: number | null
  maxPrice: number | null
  lotCount: number
  totalQuantity: number
}

/** Tedarikçi bazında alış fiyatları — lotların alış fiyatından (stoktaki ve son 90 günde teslim alınan lotlar). */
function SupplierPrices({ m, unit }: { m: MaterialDetail; unit: string }) {
  const rows = useMemo<SupplierPriceRow[]>(() => {
    const groups = new Map<string, MaterialLot[]>()
    for (const lot of m.lots) {
      if (!lot.supplierName) continue
      groups.set(lot.supplierName, [...(groups.get(lot.supplierName) ?? []), lot])
    }
    return [...groups.entries()]
      .map(([supplierName, lots]) => {
        const sorted = [...lots].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
        const prices = lots.map((l) => l.unitCost).filter((p): p is number => p !== null)
        return {
          supplierName,
          lastPrice: sorted[0].unitCost,
          lastDate: sorted[0].receivedAt,
          minPrice: prices.length ? Math.min(...prices) : null,
          maxPrice: prices.length ? Math.max(...prices) : null,
          lotCount: lots.length,
          totalQuantity: lots.reduce((s, l) => s + l.initialQuantity, 0),
        }
      })
      .sort((a, b) => b.lastDate.localeCompare(a.lastDate))
  }, [m.lots])

  const columns: DataColumn<SupplierPriceRow>[] = [
    {
      key: 'supplier',
      header: 'Tedarikçi',
      mobile: 'title',
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-2 font-medium">
          {r.supplierName}
          {r.supplierName === m.defaultSupplierName && <StatusBadge tone="gold" dot={false}>Tercih edilen</StatusBadge>}
        </span>
      ),
    },
    {
      key: 'last',
      header: 'Son alış fiyatı',
      align: 'right',
      mobile: 'value',
      cell: (r) => (
        <span className="tabular whitespace-nowrap">
          {formatMoney(r.lastPrice)} <span className="text-xs text-muted-foreground">/ {unit}</span>
        </span>
      ),
    },
    { key: 'date', header: 'Son alış', mobile: 'subtitle', cell: (r) => <span className="tabular">{formatDate(r.lastDate)}</span> },
    {
      key: 'range',
      header: 'Fiyat aralığı',
      align: 'right',
      hideBelow: 'md',
      cell: (r) =>
        r.minPrice !== null && r.maxPrice !== null && r.minPrice !== r.maxPrice ? (
          <span className="text-muted-foreground tabular whitespace-nowrap">
            {formatMoney(r.minPrice)} – {formatMoney(r.maxPrice)}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'lots',
      header: 'Alınan',
      align: 'right',
      hideBelow: 'lg',
      cell: (r) => (
        <span className="text-muted-foreground tabular">
          {formatQuantity(r.totalQuantity, unit)} · {r.lotCount} lot
        </span>
      ),
    },
  ]

  return (
    <div className="space-y-2">
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(r) => r.supplierName}
        empty={{ icon: Truck, title: 'Tedarikçili lot kaydı yok.', description: 'Mal kabulle giren lotlar tedarikçi ve alış fiyatıyla burada özetlenir.' }}
      />
      <p className="text-xs text-muted-foreground">
        Stoktaki ve son 90 günde teslim alınan lotların alış fiyatlarından hesaplanır. Son alış fiyatı (tüm zamanlar): {formatMoney(m.lastPurchasePrice)} / {unit}.
      </p>
    </div>
  )
}

function CostHistoryTable({ rows, unit }: { rows: CostHistoryEntry[]; unit: string }) {
  const columns: DataColumn<CostHistoryEntry>[] = [
    { key: 'date', header: 'Tarih', mobile: 'subtitle', cell: (r) => <span className="whitespace-nowrap tabular">{formatDateTime(r.changedAt)}</span> },
    {
      key: 'cost',
      header: `Birim maliyet (${unit})`,
      align: 'right',
      mobile: 'value',
      cell: (r) => (
        <span className="whitespace-nowrap tabular">
          <span className="text-muted-foreground">{r.oldCost > 0 ? formatMoney(r.oldCost) : '—'}</span> → {formatMoney(r.newCost)}
        </span>
      ),
    },
    {
      key: 'change',
      header: 'Değişim',
      align: 'right',
      cell: (r) =>
        r.changePercent === null ? (
          <span className="text-muted-foreground">İlk kayıt</span>
        ) : (
          <span className={cn('font-medium tabular', r.changePercent > 0 ? 'text-danger' : r.changePercent < 0 ? 'text-success' : '')}>
            {formatSignedPercent(r.changePercent)}
          </span>
        ),
    },
    {
      key: 'reason',
      header: 'Neden',
      mobile: 'title',
      cell: (r) => (
        <span>
          {costReasonLabels[r.reason]}
          {r.documentNo && <span className="ml-1.5 font-mono text-xs text-muted-foreground">{r.documentNo}</span>}
        </span>
      ),
    },
  ]
  return rows.length === 0 ? (
    <div className="rounded-xl border bg-card shadow-soft">
      <EmptyState icon={Wallet} title="Maliyet değişikliği kaydı yok." description="Mal kabulde ağırlıklı ortalama maliyet değiştiğinde ya da elle güncellendiğinde burada listelenir." />
    </div>
  ) : (
    <div className="space-y-2">
      <DataTable columns={columns} data={rows} getRowId={(r) => `${r.changedAt}-${r.newCost}`} />
      {rows.length >= 20 && <p className="text-xs text-muted-foreground">Son 20 değişiklik gösteriliyor.</p>}
    </div>
  )
}
