import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { PackagePlus, Truck, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { DateRangeFilter, type DateFilterValue } from '@/components/data/DateRangeFilter'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { MaterialPicker, SupplierPicker } from '@/components/forms/EntityPicker'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { keys, materialsApi, purchasingApi, suppliersApi } from '@/services'
import type { DatePreset, ReceiptListItem } from '@/types'
import { QuickPurchaseDialog } from './components/QuickPurchaseDialog'
import { ReceiptSheet } from './components/ReceiptSheet'
import { presetToRange } from './components/purchasing-utils'

const PRESETS: DatePreset[] = ['ThisWeek', 'ThisMonth', 'LastMonth', 'ThisYear']
/** "Tüm tarihler" seçiliyken DateRangeFilter'da hiçbir hazır dönem vurgulanmasın diye listede olmayan bir dönem verilir. */
const NO_PERIOD: DateFilterValue = { preset: 'Today' }

/** Mal kabul (alış) geçmişi: siparişli ve siparişsiz tüm alımlar. */
export default function ReceiptsPage() {
  usePageTitle('Alış geçmişi')
  const { can } = useAuth()
  const canManage = can(P.PurchasingManage)
  // Alış fiyatları satın alma belgesinin parçasıdır: satın alma yetkilisi görür (ürün maliyeti/kâr ayrı yetkidir).
  const showCost = can(P.CostsView, P.PurchasingView)
  const list = useListParams()
  const supplierId = list.getNumber('supplierId')
  const materialId = list.getNumber('materialId')
  const period = list.get('period') as DatePreset | undefined
  const periodValue: DateFilterValue | null = period ? { preset: period, from: list.get('from'), to: list.get('to') } : null
  const range = periodValue ? presetToRange(periodValue) : {}
  const [receiptId, setReceiptId] = useState<number | null>(null)
  const [quickOpen, setQuickOpen] = useState(false)

  const query = { ...list.query, supplierId, materialId, from: range.from, to: range.to }
  const receipts = useQuery({
    queryKey: [keys.purchasing, 'receipts', query],
    queryFn: () => purchasingApi.receipts(query),
    placeholderData: keepPreviousData,
  })
  const supplier = useQuery({ queryKey: [keys.suppliers, supplierId], queryFn: () => suppliersApi.get(supplierId!), enabled: !!supplierId, staleTime: 5 * 60_000 })
  const material = useQuery({ queryKey: [keys.materials, materialId], queryFn: () => materialsApi.get(materialId!), enabled: !!materialId, staleTime: 5 * 60_000 })
  const filtered = !!(list.search || supplierId || materialId || period)

  const setPeriod = (value: DateFilterValue | null) => {
    list.setFilter('period', value?.preset ?? null)
    list.setFilter('from', value?.preset === 'Custom' ? value.from : null)
    list.setFilter('to', value?.preset === 'Custom' ? value.to : null)
  }

  const columns: DataColumn<ReceiptListItem>[] = [
    { key: 'no', header: 'Kabul no', mobile: 'title', cell: (r) => <span className="font-medium tabular">{r.receiptNo}</span> },
    { key: 'date', header: 'Tarih', cell: (r) => <span className="tabular">{formatDate(r.receiptDate)}</span> },
    {
      key: 'supplier',
      header: 'Tedarikçi',
      mobile: 'subtitle',
      cell: (r) => <span className="block max-w-56 truncate">{r.supplierName}</span>,
    },
    {
      key: 'order',
      header: 'Sipariş no',
      hideBelow: 'lg',
      mobile: 'hidden',
      cell: (r) =>
        r.orderNo ? (
          <Link to={`/purchasing?search=${encodeURIComponent(r.orderNo)}`} className="tabular hover:underline" onClick={(e) => e.stopPropagation()}>
            {r.orderNo}
          </Link>
        ) : (
          <span className="text-muted-foreground">Siparişsiz</span>
        ),
    },
    { key: 'invoice', header: 'Fatura no', hideBelow: 'md', label: 'Fatura', cell: (r) => r.supplierInvoiceNo ?? <span className="text-muted-foreground">—</span> },
    {
      key: 'materials',
      header: 'Malzemeler',
      hideBelow: 'lg',
      cell: (r) => (
        <div className="max-w-72 min-w-0">
          <div className="truncate" title={r.materials}>{r.materials}</div>
          <div className="text-xs text-muted-foreground">{formatNumber(r.itemCount)} kalem</div>
        </div>
      ),
    },
    ...(showCost
      ? [{
          key: 'total',
          header: 'Tutar',
          align: 'right' as const,
          mobile: 'value' as const,
          cell: (r: ReceiptListItem) => <span className="font-medium tabular">{formatMoney(r.grandTotal)}</span>,
        }]
      : []),
    { key: 'due', header: 'Vade', hideBelow: 'md', cell: (r) => <span className="tabular">{formatDate(r.dueDate)}</span> },
  ]

  return (
    <div>
      <PageHeader
        title="Alış geçmişi"
        description="Tüm mal kabuller: siparişe bağlı teslimatlar ve siparişsiz hızlı alımlar. Satıra tıklayınca kalemler, lot ve son kullanma tarihleri görünür."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/purchasing"><Truck /> Siparişler</Link>
            </Button>
            {canManage && (
              <Button onClick={() => setQuickOpen(true)}>
                <PackagePlus /> Siparişsiz hızlı alım
              </Button>
            )}
          </>
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Kabul no, fatura, malzeme veya lot…" />
        <div className="flex min-w-0 items-center gap-1 sm:w-60">
          <SupplierPicker
            value={supplierId ?? null}
            selectedLabel={supplier.data?.companyName ?? receipts.data?.items.find((r) => r.supplierId === supplierId)?.supplierName ?? null}
            placeholder="Tüm tedarikçiler"
            onChange={(s) => list.setFilter('supplierId', s?.id ?? null)}
          />
          {supplierId && (
            <Button variant="ghost" size="icon" onClick={() => list.setFilter('supplierId', null)} aria-label="Tedarikçi filtresini kaldır"><X /></Button>
          )}
        </div>
        <div className="flex min-w-0 items-center gap-1 sm:w-60">
          <MaterialPicker
            value={materialId ?? null}
            selectedLabel={material.data?.name ?? null}
            placeholder="Tüm malzemeler"
            onChange={(m) => list.setFilter('materialId', m?.id ?? null)}
          />
          {materialId && (
            <Button variant="ghost" size="icon" onClick={() => list.setFilter('materialId', null)} aria-label="Malzeme filtresini kaldır"><X /></Button>
          )}
        </div>
      </FilterBar>
      <div className="-mt-2 mb-4 flex max-w-full items-center gap-2 overflow-x-auto no-scrollbar">
        <Button size="sm" variant={period ? 'outline' : 'default'} className="shrink-0" onClick={() => setPeriod(null)}>
          Tüm tarihler
        </Button>
        <DateRangeFilter value={periodValue ?? NO_PERIOD} onChange={setPeriod} presets={PRESETS} />
      </div>

      <DataTable
        columns={columns}
        data={receipts.data?.items}
        getRowId={(r) => r.id}
        loading={receipts.isLoading || receipts.isFetching}
        error={receipts.error}
        onRetry={() => void receipts.refetch()}
        onRowClick={(r) => setReceiptId(r.id)}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: receipts.data?.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: PackagePlus,
          title: filtered ? 'Filtreye uyan mal kabul bulunamadı.' : 'Henüz mal kabul yapılmadı.',
          description: filtered
            ? 'Tarih aralığını genişletmeyi ya da filtreleri kaldırmayı deneyin.'
            : 'Siparişe bağlı teslimatları sipariş detayından, faturayla gelen malzemeleri “Siparişsiz hızlı alım” ile kaydedin.',
          action: canManage && !filtered ? <Button size="sm" onClick={() => setQuickOpen(true)}><PackagePlus /> Siparişsiz hızlı alım</Button> : undefined,
        }}
      />

      <ReceiptSheet receiptId={receiptId} onOpenChange={(o) => !o && setReceiptId(null)} />
      {canManage && (
        <QuickPurchaseDialog
          open={quickOpen}
          onOpenChange={setQuickOpen}
          initialSupplierId={supplierId}
          initialSupplierName={supplier.data?.companyName}
          onDone={(r) => setReceiptId(r.id)}
        />
      )}
    </div>
  )
}
