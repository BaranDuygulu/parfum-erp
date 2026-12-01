import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowRight, ClipboardCheck, FileStack, Plus } from 'lucide-react'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { stockDocumentTypeLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, stockApi } from '@/services'
import type { StockDocument, StockDocumentQuery, StockDocumentType } from '@/types'
import { PeriodFilter } from './components/StockBits'
import { StockDocumentDialog, type StockDocumentDraft } from './components/StockDocumentDialog'
import { StockDocumentSheet } from './components/StockDocumentSheet'
import { documentTypeOrder, documentTypeTones, isDocumentType, periodParams, readPeriod, resolvePeriod, useParamUpdater } from './stock-utils'

/**
 * Stok belgeleri: açılış, transfer, sayım/düzeltme, fire, numune, hediye.
 * URL: ?doc=<id> detay panelini açar; ?new=1 | ?new=<Tür> | ?new=count yeni belge penceresini açar.
 */
export default function StockDocumentsPage() {
  usePageTitle('Stok belgeleri')
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const canManage = can(P.StockManage)
  const list = useListParams({})
  const setParams = useParamUpdater()

  const type = list.get('type') as StockDocumentType | undefined
  const period = readPeriod(list.get)
  const range = resolvePeriod(period)
  const query: StockDocumentQuery = { ...list.query, type, from: range.from, to: range.to }
  const docs = useQuery({ queryKey: [keys.stock, 'documents', query], queryFn: () => stockApi.documents(query), placeholderData: keepPreviousData })

  const docId = list.getNumber('doc')
  const newParam = list.get('new')
  const draft: StockDocumentDraft | undefined =
    newParam === 'count' ? { type: 'Adjustment', countMode: true } : isDocumentType(newParam) ? { type: newParam } : undefined
  const filtered = !!(list.search || type || period)

  const columns: DataColumn<StockDocument>[] = [
    { key: 'no', header: 'Belge no', cell: (d) => <span className="font-medium whitespace-nowrap tabular">{d.documentNo}</span> },
    {
      key: 'type',
      header: 'Tür',
      cell: (d) => <StatusBadge tone={documentTypeTones[d.type]}>{stockDocumentTypeLabels[d.type]}</StatusBadge>,
    },
    { key: 'date', header: 'Tarih', hideBelow: 'md', cell: (d) => <span className="whitespace-nowrap tabular">{formatDateTime(d.documentDate)}</span> },
    {
      key: 'warehouse',
      // Tek depo: yalnız 2.0 öncesi depolar arası transfer belgelerinde kaynak → hedef gösterilir (geçmiş kayıt).
      header: 'Eski transfer',
      hideBelow: 'lg',
      cell: (d) =>
        d.type === 'Transfer' ? (
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            {d.warehouseName} <ArrowRight className="size-3 text-muted-foreground" /> {d.targetWarehouseName ?? '—'}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { key: 'customer', header: 'Müşteri', hideBelow: 'xl', cell: (d) => d.customerName ?? <span className="text-muted-foreground">—</span> },
    {
      key: 'reason',
      header: 'Neden',
      hideBelow: 'lg',
      cell: (d) =>
        d.reason ? (
          <span className="block max-w-56 truncate" title={d.reason}>
            {d.reason}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { key: 'lines', header: 'Kalem', align: 'right', cell: (d) => <span className="tabular">{formatNumber(d.lineCount)}</span> },
    ...(showCost
      ? [{
          key: 'cost',
          header: 'Toplam maliyet',
          align: 'right' as const,
          cell: (d: StockDocument) => (
            <span className={cn('whitespace-nowrap tabular', d.totalCost !== null && d.totalCost < 0 && 'text-danger')}>{formatMoney(d.totalCost)}</span>
          ),
        }]
      : []),
    { key: 'user', header: 'Oluşturan', hideBelow: 'xl', cell: (d) => <span className="whitespace-nowrap">{d.createdBy ?? '—'}</span> },
  ]

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stok belgeleri"
        description="Satış, üretim ve satın alma dışındaki tüm stok değişiklikleri: açılış stoğu, depolar arası transfer, sayım düzeltmesi, fire, numune ve hediye."
        actions={
          canManage && (
            <>
              <Button variant="outline" onClick={() => setParams({ new: 'count' }, { resetPage: false })}>
                <ClipboardCheck /> Sayım yap
              </Button>
              <Button onClick={() => setParams({ new: '1' }, { resetPage: false })}>
                <Plus /> Yeni belge
              </Button>
            </>
          )
        }
      />

      <div>
        <FilterBar>
          <SearchInput value={list.search} onChange={list.setSearch} placeholder="Belge no veya neden…" />
          <SelectField
            className="sm:w-52"
            value={type ?? null}
            onChange={(v) => list.setFilter('type', v)}
            emptyLabel="Tüm belge türleri"
            options={documentTypeOrder.map((t) => ({ value: t, label: stockDocumentTypeLabels[t] }))}
          />
          <PeriodFilter value={period} onChange={(v) => setParams(periodParams(v))} />
        </FilterBar>

        <DataTable
          columns={columns}
          data={docs.data?.items}
          getRowId={(d) => d.id}
          loading={docs.isLoading || docs.isFetching}
          error={docs.error}
          onRetry={() => void docs.refetch()}
          onRowClick={(d) => setParams({ doc: d.id }, { resetPage: false })}
          mobileCard={(d) => <DocumentMobileCard doc={d} showCost={showCost} />}
          pagination={{
            page: list.page,
            pageSize: list.pageSize,
            total: docs.data?.totalCount ?? 0,
            onPageChange: list.setPage,
            onPageSizeChange: list.setPageSize,
          }}
          empty={{
            icon: FileStack,
            title: filtered ? 'Filtreye uyan belge bulunamadı.' : 'Henüz stok belgesi yok.',
            description: filtered
              ? 'Arama, tür ya da tarih filtresini değiştirip tekrar deneyin.'
              : 'Fire, numune, hediye, sayım düzeltmesi, transfer ve açılış stoğu buradan kaydedilir.',
            action:
              canManage && !filtered ? (
                <Button size="sm" onClick={() => setParams({ new: '1' }, { resetPage: false })}>
                  <Plus /> Yeni belge
                </Button>
              ) : undefined,
          }}
        />
      </div>

      <StockDocumentSheet
        id={docId}
        fallback={docs.data?.items.find((d) => d.id === docId)}
        onOpenChange={(open) => !open && setParams({ doc: null }, { resetPage: false })}
      />

      {canManage && (
        <StockDocumentDialog
          open={!!newParam}
          initial={draft}
          onOpenChange={(open) => !open && setParams({ new: null }, { resetPage: false })}
          onCreated={(doc) => setParams({ new: null, doc: doc.id })}
        />
      )}
    </div>
  )
}

function DocumentMobileCard({ doc, showCost }: { doc: StockDocument; showCost: boolean }) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium tabular">{doc.documentNo}</div>
          <div className="mt-1">
            <StatusBadge tone={documentTypeTones[doc.type]}>{stockDocumentTypeLabels[doc.type]}</StatusBadge>
          </div>
        </div>
        <div className="shrink-0 text-right text-sm">
          {showCost && <div className="font-medium tabular">{formatMoney(doc.totalCost)}</div>}
          <div className="text-xs text-muted-foreground tabular">{formatNumber(doc.lineCount)} kalem</div>
        </div>
      </div>
      <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
        <div className="min-w-0">
          <dt className="text-muted-foreground">Tarih</dt>
          <dd className="tabular">{formatDateTime(doc.documentDate)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-muted-foreground">Depo</dt>
          <dd className="truncate">{doc.type === 'Transfer' ? `${doc.warehouseName} → ${doc.targetWarehouseName ?? '—'}` : doc.warehouseName}</dd>
        </div>
        {doc.reason && (
          <div className="col-span-2 min-w-0">
            <dt className="text-muted-foreground">Neden</dt>
            <dd className="truncate">{doc.reason}</dd>
          </div>
        )}
        {doc.customerName && (
          <div className="min-w-0">
            <dt className="text-muted-foreground">Müşteri</dt>
            <dd className="truncate">{doc.customerName}</dd>
          </div>
        )}
        <div className="min-w-0">
          <dt className="text-muted-foreground">Oluşturan</dt>
          <dd className="truncate">{doc.createdBy ?? '—'}</dd>
        </div>
      </dl>
    </div>
  )
}
