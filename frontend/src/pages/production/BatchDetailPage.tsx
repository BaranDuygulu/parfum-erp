import { useQuery } from '@tanstack/react-query'
import { ArrowDownToLine, ArrowUpFromLine, Factory, Layers, Printer, ShieldAlert, Store, Building2, Warehouse } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { DetailList, KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatQuantity } from '@/lib/format'
import { channelLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, productionApi, settingsApi } from '@/services'
import type { BatchConsumption, BatchDetail, BatchDistribution } from '@/types'
import { ExpiryBadge, ExpiryText, PrintArea, SummaryRow } from './components/shared'
import { printArea, useProductionSettings, useVariant } from './lib'

/** Backend "bu partiden satışlar" listesini en yeni 200 satışla sınırlar. */
const DISTRIBUTION_LIMIT = 200

export default function BatchDetailPage() {
  const { id } = useParams()
  const batchId = Number(id)
  const valid = Number.isInteger(batchId) && batchId > 0
  const query = useQuery({ queryKey: [keys.production, 'batch', batchId], queryFn: () => productionApi.batch(batchId), enabled: valid })
  usePageTitle(query.data ? `Parti ${query.data.batch.batchNo}` : 'Parti')

  if (!valid || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <div>
        <PageHeader title="Parti" back={{ to: '/production/batches', label: 'Partiler' }} />
        <EmptyState icon={Layers} title="Parti bulunamadı." description="Parti numarasını kontrol edin ya da parti listesinden arayın." />
      </div>
    )
  }
  if (query.isError && !query.data) {
    return (
      <div>
        <PageHeader title="Parti" back={{ to: '/production/batches', label: 'Partiler' }} />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  if (!query.data) return <PageSkeleton />
  return <BatchView detail={query.data} />
}

function BatchView({ detail }: { detail: BatchDetail }) {
  const b = detail.batch
  const navigate = useNavigate()
  const { can } = useAuth()
  const { expiryWarningDays } = useProductionSettings()
  const variant = useVariant(b.productVariantId)
  const showCost = can(P.CostsView)
  const canSeeSales = can(P.SalesView, P.PosUse)
  const canSeeMaterials = can(P.MaterialsView, P.StockView)

  const sold = detail.distribution.reduce((s, d) => s + d.quantity, 0)
  const customers = new Set(detail.distribution.filter((d) => d.quantity > 0).map((d) => d.customerName)).size
  const capped = detail.distribution.length >= DISTRIBUTION_LIMIT
  const materialCount = new Set(detail.consumptions.map((c) => c.materialId)).size
  const suppliers = new Set(detail.consumptions.map((c) => c.supplierName).filter(Boolean)).size
  const consumptionTotal = detail.consumptions.reduce((s, c) => s + (c.totalCost ?? 0), 0)
  const remainingTotal = detail.stockByWarehouse.reduce((s, w) => s + w.quantity, 0)

  const consumptionColumns: DataColumn<BatchConsumption>[] = [
    {
      key: 'material',
      header: 'Malzeme',
      mobile: 'title',
      cell: (c) => (
        <div className="min-w-0">
          {canSeeMaterials ? (
            <Link to={`/materials/${c.materialId}`} className="font-medium hover:underline">{c.materialName}</Link>
          ) : (
            <span className="font-medium">{c.materialName}</span>
          )}
          <div className="text-xs text-muted-foreground">{c.materialCode}</div>
        </div>
      ),
    },
    {
      key: 'lot',
      header: 'Lot no',
      mobile: 'subtitle',
      cell: (c) =>
        c.lotNo ? (
          <Link to={`/stock/lots?search=${encodeURIComponent(c.lotNo)}`} className="font-mono text-sm whitespace-nowrap underline-offset-4 hover:underline">
            {c.lotNo}
          </Link>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { key: 'supplier', header: 'Tedarikçi', hideBelow: 'lg', cell: (c) => <span className="text-sm">{c.supplierName ?? '—'}</span> },
    { key: 'lotExpiry', header: 'Lot SKT', hideBelow: 'md', label: 'Lot SKT', cell: (c) => <span className="whitespace-nowrap tabular">{formatDate(c.lotExpiry)}</span> },
    {
      key: 'quantity',
      header: 'Miktar',
      align: 'right',
      mobile: 'value',
      cell: (c) => <span className="font-medium whitespace-nowrap tabular">{formatQuantity(c.quantity, unitLabels[c.unit])}</span>,
    },
    ...(showCost
      ? [
          {
            key: 'unitCost',
            header: 'Birim maliyet',
            align: 'right' as const,
            hideBelow: 'xl' as const,
            mobile: 'hidden' as const,
            cell: (c: BatchConsumption) => (
              <span className="whitespace-nowrap text-muted-foreground tabular">
                {formatMoney(c.unitCost)}
                {c.unitCost !== null && <span className="text-xs"> / {unitLabels[c.unit]}</span>}
              </span>
            ),
          },
          {
            key: 'totalCost',
            header: 'Maliyet',
            align: 'right' as const,
            hideBelow: 'md' as const,
            cell: (c: BatchConsumption) => <span className="whitespace-nowrap tabular">{formatMoney(c.totalCost)}</span>,
          },
        ]
      : []),
  ]

  const distributionColumns: DataColumn<BatchDistribution>[] = [
    {
      key: 'sale',
      header: 'Satış no',
      mobile: 'subtitle',
      cell: (d) => <span className="font-medium whitespace-nowrap tabular">{d.saleNo}</span>,
    },
    { key: 'customer', header: 'Müşteri', mobile: 'title', cell: (d) => <span className="font-medium">{d.customerName}</span> },
    {
      key: 'channel',
      header: 'Kanal',
      hideBelow: 'md',
      cell: (d) => (
        <span className="inline-flex items-center gap-1.5 text-sm">
          {d.channel === 'Retail' ? <Store className="size-3.5 text-muted-foreground" /> : <Building2 className="size-3.5 text-muted-foreground" />}
          {channelLabels[d.channel]}
        </span>
      ),
    },
    { key: 'date', header: 'Tarih', label: 'Tarih', cell: (d) => <span className="whitespace-nowrap tabular">{formatDateTime(d.saleDate)}</span> },
    {
      key: 'quantity',
      header: 'Adet',
      align: 'right',
      mobile: 'value',
      cell: (d) =>
        d.quantity > 0 ? (
          <span className="font-medium whitespace-nowrap tabular">{formatNumber(d.quantity)} adet</span>
        ) : (
          <StatusBadge tone="muted">İade edildi</StatusBadge>
        ),
    },
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title={<span className="font-mono tracking-tight">{b.batchNo}</span>}
        back={{ to: '/production/batches', label: 'Partiler' }}
        badge={
          <>
            <ExpiryBadge date={b.expiryDate} warningDays={expiryWarningDays} />
            {b.remainingInStock <= 0 && <StatusBadge tone="muted">Stokta kalmadı</StatusBadge>}
          </>
        }
        description={
          <>
            {variant.data ? (
              <Link to={`/products/${variant.data.productId}`} className="font-medium text-foreground hover:underline">{b.productName}</Link>
            ) : (
              <span className="font-medium text-foreground">{b.productName}</span>
            )}
            {' · '}
            {b.sku}
            <span className="mt-1 flex items-start gap-1.5">
              <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                İzlenebilirlik: bu partide kullanılan malzeme lotları (geriye) ve partiden satılan ürünlerin müşterileri (ileriye). Geri çağırma
                gerekirse kime ne gittiği bu ekrandadır.
              </span>
            </span>
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={printArea}>
              <Printer /> Etiket yazdır
            </Button>
            <Button variant="outline" asChild>
              <Link to={`/production/orders/${b.productionOrderId}`}>
                <Factory /> {b.orderNo}
              </Link>
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard
          label="Üretilen"
          value={`${formatNumber(b.quantity)} adet`}
          hint={b.wasteQuantity > 0 ? `fire ${formatNumber(b.wasteQuantity)} adet` : formatDate(b.productionDate)}
          icon={Factory}
        />
        <KpiCard
          label="Stokta kalan"
          value={`${formatNumber(b.remainingInStock)} adet`}
          hint={detail.stockByWarehouse.length > 0 ? `${detail.stockByWarehouse.length} depoda` : 'tükendi'}
          icon={Warehouse}
        />
        <KpiCard
          label="Satılan (net)"
          value={`${capped ? '≥ ' : ''}${formatNumber(sold)} adet`}
          hint={`${customers} müşteri · iadeler düşülmüş`}
          icon={ArrowUpFromLine}
          accent
        />
        {showCost ? (
          <KpiCard label="Birim maliyet" value={formatMoney(b.unitCost)} hint={`toplam ${formatMoney(b.totalCost)}`} icon={Layers} />
        ) : (
          <KpiCard label="Son kullanma" value={formatDate(b.expiryDate)} icon={Layers} />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <SectionCard
            title={
              <span className="flex items-center gap-2">
                <ArrowDownToLine className="size-4 text-muted-foreground" /> Kullanılan malzemeler
              </span>
            }
            description={
              detail.consumptions.length > 0
                ? `Geriye izleme: ${materialCount} malzeme, ${suppliers} tedarikçi. Lot bazında tüketim (son kullanma tarihi en yakın lottan).`
                : 'Geriye izleme: malzeme lotları'
            }
            actions={showCost && consumptionTotal > 0 ? <span className="text-sm font-medium tabular">{formatMoney(consumptionTotal)}</span> : undefined}
            flush
          >
            <DataTable
              className="rounded-none border-0 shadow-none"
              columns={consumptionColumns}
              data={detail.consumptions}
              getRowId={(c) => `${c.materialId}-${c.lotNo ?? 'x'}`}
              empty={{ title: 'Bu parti için lot tüketim kaydı yok.' }}
            />
          </SectionCard>

          <SectionCard
            title={
              <span className="flex items-center gap-2">
                <ArrowUpFromLine className="size-4 text-muted-foreground" /> Bu partiden satışlar
              </span>
            }
            description={
              detail.distribution.length > 0
                ? `İleriye izleme: ${formatNumber(detail.distribution.length)} satış, ${customers} müşteri${capped ? ` (en yeni ${DISTRIBUTION_LIMIT} satış gösteriliyor)` : ''}. Adetler iadeler düşülmüş nettir.`
                : 'İleriye izleme: partiden yapılan satışlar'
            }
            flush
          >
            <DataTable
              className="rounded-none border-0 shadow-none"
              columns={distributionColumns}
              data={detail.distribution}
              getRowId={(d) => d.saleId}
              onRowClick={canSeeSales ? (d) => navigate(`/sales/${d.saleId}`) : undefined}
              empty={{
                icon: ArrowUpFromLine,
                title: 'Bu partiden henüz satış yapılmadı.',
                description: 'Partiden satılan her ürün, müşteri ve satış numarasıyla burada listelenir.',
              }}
            />
          </SectionCard>
        </div>

        <div className="min-w-0 space-y-4">
          <SectionCard title="Parti bilgileri">
            <DetailList
              columns={1}
              items={[
                { label: 'Ürün', value: `${b.productName} · ${b.sku}` },
                {
                  label: 'Üretim emri',
                  value: <Link to={`/production/orders/${b.productionOrderId}`} className="hover:underline">{b.orderNo}</Link>,
                },
                {
                  label: 'Reçete',
                  value: can(P.RecipesView, P.ProductionView) ? (
                    <Link to={`/production/recipes/${detail.recipeId}?v=${b.recipeVersionNo}`} className="hover:underline">Versiyon {b.recipeVersionNo}</Link>
                  ) : (
                    `Versiyon ${b.recipeVersionNo}`
                  ),
                },
                { label: 'Üretim tarihi', value: formatDateTime(b.productionDate) },
                { label: 'Son kullanma tarihi', value: <ExpiryText date={b.expiryDate} warningDays={expiryWarningDays} /> },
                { label: 'Üreten', value: b.producedBy ?? '—' },
                { label: 'Fire', value: `${formatNumber(b.wasteQuantity)} adet`, hidden: b.wasteQuantity <= 0 },
                { label: 'Notlar', value: <span className="font-normal whitespace-pre-line">{detail.notes}</span>, hidden: !detail.notes },
              ]}
            />
          </SectionCard>

          <SectionCard title="Depo dağılımı" description="Bu partiden depolarda kalan ürün">
            {detail.stockByWarehouse.length === 0 ? (
              <EmptyState compact icon={Warehouse} title="Bu partiden stokta ürün kalmadı." />
            ) : (
              <ul className="space-y-3">
                {detail.stockByWarehouse.map((w) => (
                  <li key={w.warehouseId}>
                    <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                      <span className="truncate">{w.warehouseName}</span>
                      <span className="font-medium tabular">{formatNumber(w.quantity)} adet</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-foreground/70" style={{ width: `${Math.max(3, (w.quantity / Math.max(1, remainingTotal)) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {b.quantity > 0 && (
              <div className="mt-4 space-y-1.5 border-t pt-3">
                <SummaryRow label="Üretilen" value={`${formatNumber(b.quantity)} adet`} />
                <SummaryRow label="Satılan (net)" value={`${capped ? '≥ ' : ''}${formatNumber(sold)} adet`} />
                <SummaryRow label="Stokta" value={`${formatNumber(b.remainingInStock)} adet`} />
                {b.quantity - sold - b.remainingInStock > 0 && !capped && (
                  <SummaryRow
                    label="Diğer çıkışlar"
                    value={<span className={cn('text-muted-foreground')}>{formatNumber(b.quantity - sold - b.remainingInStock)} adet</span>}
                  />
                )}
                {b.quantity - sold - b.remainingInStock > 0 && !capped && (
                  <p className="text-[11px] text-muted-foreground">Fire, numune, hediye ya da hasarlı iade gibi satış dışı hareketler.</p>
                )}
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      <PrintArea>
        <BatchLabel detail={detail} />
      </PrintArea>
    </div>
  )
}

/** Parti etiketi: büyük, okunur metin (barkod yok). Kesim için kesikli çerçeve. */
function BatchLabel({ detail }: { detail: BatchDetail }) {
  const b = detail.batch
  const { data: company } = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  return (
    <div className="w-[100mm] border border-dashed border-black p-[5mm] font-sans leading-tight">
      <div className="text-[8pt] tracking-widest uppercase">{company?.companyName ?? 'Altaylı Parfüme'}</div>
      <div className="mt-1 text-[15pt] font-bold">{b.productName}</div>
      <div className="text-[9pt]">SKU {b.sku}</div>
      <div className="mt-3 text-[8pt] tracking-widest uppercase">Parti no</div>
      <div className="font-mono text-[22pt] font-bold tracking-wide">{b.batchNo}</div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-[10pt]">
        <div>
          <div className="text-[7pt] tracking-wider uppercase">Üretim tarihi</div>
          <div className="font-semibold">{formatDate(b.productionDate)}</div>
        </div>
        <div>
          <div className="text-[7pt] tracking-wider uppercase">Son kullanma</div>
          <div className="font-semibold">{formatDate(b.expiryDate)}</div>
        </div>
      </div>
    </div>
  )
}
