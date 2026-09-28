import { useQuery } from '@tanstack/react-query'
import { Factory, LineChart, Receipt } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { SelectField } from '@/components/forms/fields'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber, formatSignedPercent } from '@/lib/format'
import { costReasonLabels, priceListTypeLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, productionApi } from '@/services'
import type { BatchListItem, CostHistoryEntry, PriceHistoryEntry, ProductDetail } from '@/types'
import { MovementsTable } from './StockBits'
import { daysUntil, expiryText, expiryTone } from './stock-helpers'

type TabKey = 'movements' | 'batches' | 'prices' | 'costs'

/** Ürün geçmişi sekmeleri: stok hareketleri ve üretim partileri (varyant bazında), fiyat ve maliyet geçmişi. */
export function ProductHistoryTabs({ product }: { product: ProductDetail }) {
  const { can } = useAuth()
  const showMovements = can(P.StockView)
  const showBatches = can(P.ProductionView)
  const showCosts = can(P.CostsView)

  const tabs: { key: TabKey; label: string }[] = [
    ...(showMovements ? [{ key: 'movements' as const, label: 'Stok hareketleri' }] : []),
    ...(showBatches ? [{ key: 'batches' as const, label: 'Üretim partileri' }] : []),
    { key: 'prices', label: 'Fiyat geçmişi' },
    ...(showCosts ? [{ key: 'costs' as const, label: 'Maliyet geçmişi' }] : []),
  ]
  const [tab, setTab] = useState<TabKey>(tabs[0].key)
  const [variantId, setVariantId] = useState<number | null>(product.variants[0]?.id ?? null)
  const variantScoped = tab === 'movements' || tab === 'batches'

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)} className="gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="-mx-1 overflow-x-auto px-1 no-scrollbar">
          <TabsList>
            {tabs.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="px-3">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {variantScoped && product.variants.length > 1 && (
          <SelectField
            className="sm:w-56"
            size="sm"
            value={variantId ? String(variantId) : null}
            onChange={(v) => setVariantId(v ? Number(v) : null)}
            options={product.variants.map((v) => ({ value: String(v.id), label: `${v.name} · ${v.sku}` }))}
          />
        )}
      </div>

      {showMovements && (
        <TabsContent value="movements">
          {variantId ? (
            <MovementsTable
              key={variantId}
              query={{ productVariantId: variantId }}
              allLink={`/stock/movements?productVariantId=${variantId}`}
              showCost={showCosts}
            />
          ) : null}
        </TabsContent>
      )}
      {showBatches && <TabsContent value="batches">{variantId ? <BatchesTable key={variantId} variantId={variantId} /> : null}</TabsContent>}
      <TabsContent value="prices">
        <PriceHistoryTable rows={product.priceHistory} />
      </TabsContent>
      {showCosts && (
        <TabsContent value="costs">
          <CostHistoryTable rows={product.costHistory} />
        </TabsContent>
      )}
    </Tabs>
  )
}

function BatchesTable({ variantId }: { variantId: number }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const showCost = can(P.CostsView)
  // Sunucu partileri üretim tarihine göre yeniden eskiye döndürür.
  const query = { productVariantId: variantId, page: 1, pageSize: 20 }
  const batches = useQuery({ queryKey: [keys.batches, query], queryFn: () => productionApi.batches(query) })

  const columns: DataColumn<BatchListItem>[] = [
    {
      key: 'batch',
      header: 'Parti',
      mobile: 'title',
      cell: (b) => (
        <div>
          <Link to={`/production/batches/${b.id}`} className="font-mono font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
            {b.batchNo}
          </Link>
          <div className="text-xs text-muted-foreground">
            {b.orderNo} · reçete v{b.recipeVersionNo}
          </div>
        </div>
      ),
    },
    { key: 'date', header: 'Üretim', mobile: 'subtitle', cell: (b) => <span className="tabular">{formatDate(b.productionDate)}</span> },
    {
      key: 'quantity',
      header: 'Üretilen',
      align: 'right',
      mobile: 'value',
      cell: (b) => (
        <span className="tabular">
          {formatNumber(b.quantity)} adet
          {b.wasteQuantity > 0 && <span className="block text-xs text-warning">fire {formatNumber(b.wasteQuantity)}</span>}
        </span>
      ),
    },
    {
      key: 'remaining',
      header: 'Stokta kalan',
      align: 'right',
      cell: (b) => <span className={cn('tabular', b.remainingInStock <= 0 && 'text-muted-foreground')}>{formatNumber(b.remainingInStock)} adet</span>,
    },
    {
      key: 'expiry',
      header: 'SKT',
      hideBelow: 'lg',
      cell: (b) => {
        if (!b.expiryDate) return <span className="text-muted-foreground">—</span>
        const days = daysUntil(b.expiryDate)
        return (
          <div className="text-sm">
            <span className="tabular">{formatDate(b.expiryDate)}</span>
            {b.remainingInStock > 0 && days !== null && days <= 90 && (
              <StatusBadge tone={expiryTone(days)} className="ml-2">{expiryText(days)}</StatusBadge>
            )}
          </div>
        )
      },
    },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Birim maliyet',
          align: 'right' as const,
          hideBelow: 'xl' as const,
          cell: (b: BatchListItem) => <span className="text-muted-foreground tabular">{formatMoney(b.unitCost)}</span>,
        }]
      : []),
    { key: 'by', header: 'Üreten', hideBelow: 'xl', mobile: 'hidden', cell: (b) => <span className="text-muted-foreground">{b.producedBy ?? '—'}</span> },
  ]

  const total = batches.data?.totalCount ?? 0
  return (
    <div className="space-y-3">
      <DataTable
        columns={columns}
        data={batches.data?.items}
        getRowId={(b) => b.id}
        loading={batches.isLoading}
        error={batches.error}
        onRetry={() => void batches.refetch()}
        onRowClick={(b) => navigate(`/production/batches/${b.id}`)}
        empty={{ icon: Factory, title: 'Bu varyant için henüz üretim partisi yok.', description: 'Üretim emri tamamlandığında parti numarasıyla burada listelenir.' }}
      />
      {total > 20 && <p className="text-sm text-muted-foreground tabular">Son 20 parti gösteriliyor · toplam {formatNumber(total)}</p>}
    </div>
  )
}

function ChangeCell({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">İlk kayıt</span>
  return <span className={cn('font-medium tabular', value > 0 ? 'text-danger' : value < 0 ? 'text-success' : '')}>{formatSignedPercent(value)}</span>
}

function PriceHistoryTable({ rows }: { rows: PriceHistoryEntry[] }) {
  const columns: DataColumn<PriceHistoryEntry>[] = [
    { key: 'date', header: 'Tarih', mobile: 'subtitle', cell: (r) => <span className="whitespace-nowrap tabular">{formatDateTime(r.changedAt)}</span> },
    {
      key: 'variant',
      header: 'Varyant',
      mobile: 'title',
      cell: (r) => (
        <span>
          {r.variantName} <span className="text-muted-foreground">· {priceListTypeLabels[r.priceType]}</span>
        </span>
      ),
    },
    {
      key: 'price',
      header: 'Fiyat',
      align: 'right',
      mobile: 'value',
      cell: (r) => (
        <span className="whitespace-nowrap tabular">
          <span className="text-muted-foreground line-through decoration-muted-foreground/50">{formatMoney(r.oldPrice)}</span> → {formatMoney(r.newPrice)}
        </span>
      ),
    },
    // Fiyat artışı müşteri açısından değil işletme açısından gösterilir: burada artış nötr tonda.
    {
      key: 'change',
      header: 'Değişim',
      align: 'right',
      cell: (r) => (r.changePercent === null ? <span className="text-muted-foreground">—</span> : <span className="font-medium tabular">{formatSignedPercent(r.changePercent)}</span>),
    },
    { key: 'by', header: 'Değiştiren', hideBelow: 'md', cell: (r) => <span className="text-muted-foreground">{r.changedBy ?? '—'}</span> },
  ]
  return (
    <div className="space-y-2">
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(r) => `${r.changedAt}-${r.variantName}-${r.priceType}`}
        empty={{ icon: Receipt, title: 'Fiyat değişikliği kaydı yok.', description: 'Ürün düzenlenirken perakende veya toptan fiyat değiştiğinde burada listelenir.' }}
      />
      {rows.length >= 30 && <p className="text-xs text-muted-foreground">Son 30 değişiklik gösteriliyor.</p>}
    </div>
  )
}

function CostHistoryTable({ rows }: { rows: CostHistoryEntry[] }) {
  const columns: DataColumn<CostHistoryEntry>[] = [
    { key: 'date', header: 'Tarih', mobile: 'subtitle', cell: (r) => <span className="whitespace-nowrap tabular">{formatDateTime(r.changedAt)}</span> },
    { key: 'item', header: 'Varyant', mobile: 'title', cell: (r) => r.itemName },
    {
      key: 'cost',
      header: 'Birim maliyet',
      align: 'right',
      mobile: 'value',
      cell: (r) => (
        <span className="whitespace-nowrap tabular">
          <span className="text-muted-foreground">{r.oldCost > 0 ? formatMoney(r.oldCost) : '—'}</span> → {formatMoney(r.newCost)}
        </span>
      ),
    },
    { key: 'change', header: 'Değişim', align: 'right', cell: (r) => <ChangeCell value={r.changePercent} /> },
    {
      key: 'reason',
      header: 'Neden',
      cell: (r) => (
        <span>
          {costReasonLabels[r.reason]}
          {r.documentNo && <span className="ml-1.5 font-mono text-xs text-muted-foreground">{r.documentNo}</span>}
        </span>
      ),
    },
  ]
  return (
    <div className="space-y-2">
      <DataTable
        columns={columns}
        data={rows}
        getRowId={(r) => `${r.changedAt}-${r.itemName}-${r.newCost}`}
        empty={{ icon: LineChart, title: 'Maliyet değişikliği kaydı yok.', description: 'Üretim tamamlandığında ya da maliyet elle değiştirildiğinde burada listelenir.' }}
      />
      {rows.length >= 30 && <p className="text-xs text-muted-foreground">Son 30 değişiklik gösteriliyor.</p>}
    </div>
  )
}
