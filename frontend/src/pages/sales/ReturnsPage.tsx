import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronRight, Loader2, Plus, RotateCcw, Search } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { DetailList, FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState } from '@/components/data/states'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useDebounce, usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { channelLabels, saleStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, returnsApi, salesApi } from '@/services'
import type { ReturnDetail, ReturnListItem, ReturnQuery, SaleChannel, SaleListItem } from '@/types'
import { PeriodFilter } from './components/ListFilters'
import { ReturnDialog } from './components/ReturnDialog'
import { periodLabel, refundMethodLabel, usePeriodParam } from './components/list-params'

const channelOptions = (['Retail', 'Wholesale'] as SaleChannel[]).map((c) => ({ value: c, label: channelLabels[c] }))

export default function ReturnsPage() {
  usePageTitle('İadeler')
  const { can } = useAuth()
  const list = useListParams()
  const period = usePeriodParam('All')
  const [params, setParams] = useSearchParams()
  const channel = list.get('channel') as SaleChannel | undefined
  const openId = Number(params.get('returnId')) || null
  const canManage = can(P.ReturnsManage)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [returnSaleId, setReturnSaleId] = useState<number | null>(null)

  const query: ReturnQuery = { ...list.query, channel, from: period.range.from, to: period.range.to }
  const returns = useQuery({ queryKey: [keys.returns, 'list', query], queryFn: () => returnsApi.list(query), placeholderData: keepPreviousData })
  const hasFilters = !!(list.search || channel)

  const setOpenId = (id: number | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (id) next.set('returnId', String(id))
        else next.delete('returnId')
        return next
      },
      { replace: true },
    )

  const columns: DataColumn<ReturnListItem>[] = [
    {
      key: 'returnNo',
      header: 'İade no',
      mobile: 'title',
      cell: (r) => <span className="font-medium tabular">{r.returnNo}</span>,
    },
    {
      key: 'date',
      header: 'Tarih',
      cell: (r) => <span className="whitespace-nowrap tabular">{formatDateTime(r.returnDate)}</span>,
    },
    {
      key: 'sale',
      header: 'Satış',
      cell: (r) => (
        <span className="whitespace-nowrap">
          <Link
            to={`/sales/${r.saleId}`}
            onClick={(e) => e.stopPropagation()}
            className="tabular underline-offset-4 hover:underline"
          >
            {r.saleNo}
          </Link>
          <span className="ml-1.5 text-xs text-muted-foreground">{channelLabels[r.channel]}</span>
        </span>
      ),
    },
    {
      key: 'customer',
      header: 'Müşteri',
      mobile: 'subtitle',
      cell: (r) => <span className="block max-w-52 truncate">{r.customerName}</span>,
    },
    {
      key: 'reason',
      header: 'Neden',
      hideBelow: 'lg',
      mobile: 'hidden',
      cell: (r) => <span className="block max-w-60 truncate text-muted-foreground" title={r.reason}>{r.reason}</span>,
    },
    {
      key: 'qty',
      header: 'Adet',
      align: 'right',
      hideBelow: 'md',
      mobile: 'hidden',
      cell: (r) => <span className="tabular">{formatNumber(r.quantity)}</span>,
    },
    {
      key: 'refund',
      header: 'İade şekli',
      cell: (r) => <span className="whitespace-nowrap">{refundMethodLabel(r.refundMethod)}</span>,
    },
    {
      key: 'user',
      header: 'Kullanıcı',
      hideBelow: 'xl',
      mobile: 'hidden',
      cell: (r) => <span className="text-muted-foreground">{r.createdBy ?? '—'}</span>,
    },
    {
      key: 'total',
      header: 'Tutar',
      align: 'right',
      mobile: 'value',
      cell: (r) => <span className="font-medium whitespace-nowrap tabular">{formatMoney(r.grandTotal)}</span>,
    },
  ]

  const newAction = canManage && (
    <Button onClick={() => setPickerOpen(true)}>
      <Plus /> Yeni iade
    </Button>
  )

  return (
    <div>
      <PageHeader
        title="İadeler"
        description="Satış iadeleri. Sağlam ürün satıldığı lota geri döner; hasarlı ürün stoğa girmez. Para iadesi kasadan ya da cariye alacak olarak yapılır."
        actions={newAction}
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <PeriodFilter value={period.value} onChange={period.set} />
        <span className="text-xs text-muted-foreground tabular">{periodLabel(period.range)}</span>
      </div>

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="İade no, satış no, neden veya müşteri…" />
        <SelectField
          className="sm:w-40"
          value={channel ?? null}
          onChange={(v) => list.setFilter('channel', v)}
          emptyLabel="Tüm kanallar"
          options={channelOptions}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={returns.data?.items}
        getRowId={(r) => r.id}
        loading={returns.isLoading || returns.isFetching}
        error={returns.error}
        onRetry={() => void returns.refetch()}
        onRowClick={(r) => setOpenId(r.id)}
        rowClassName={(r) => (r.id === openId ? 'bg-muted/60' : undefined)}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: returns.data?.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: RotateCcw,
          title: hasFilters ? 'Filtreye uyan iade bulunamadı.' : 'Bu dönemde iade yok.',
          description: hasFilters ? 'Arama ya da filtreleri değiştirip tekrar deneyin.' : 'İade, satış belgesinden ya da "Yeni iade" ile satış numarası aranarak alınır.',
          action: !hasFilters && newAction ? newAction : undefined,
        }}
      />

      <ReturnSheet returnId={openId} onClose={() => setOpenId(null)} />

      {canManage && (
        <>
          <SalePickerDialog
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            onPick={(sale) => {
              setPickerOpen(false)
              setReturnSaleId(sale.id)
            }}
          />
          <ReturnDialog
            open={returnSaleId !== null}
            onOpenChange={(o) => !o && setReturnSaleId(null)}
            saleId={returnSaleId}
          />
        </>
      )}
    </div>
  )
}

/** İade detayı (yan panel): satırlar, tutarlar, iade şekli ve orijinal satışa bağlantı. */
function ReturnSheet({ returnId, onClose }: { returnId: number | null; onClose: () => void }) {
  const { can } = useAuth()
  const detail = useQuery({
    queryKey: [keys.returns, 'detail', returnId],
    queryFn: () => returnsApi.get(returnId!),
    enabled: !!returnId,
  })
  const r = detail.data

  return (
    <Sheet open={!!returnId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b px-5 py-4 pr-12">
          <SheetTitle className="tabular">{r?.returnNo ?? 'İade'}</SheetTitle>
          <SheetDescription>{r ? `${formatDateTime(r.returnDate)} · ${channelLabels[r.channel]} satış iadesi` : 'Yükleniyor…'}</SheetDescription>
        </SheetHeader>
        {detail.isError ? (
          <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
        ) : !r ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <ReturnSheetBody r={r} showCost={can(P.CostsView)} onNavigate={onClose} />
        )}
      </SheetContent>
    </Sheet>
  )
}

function ReturnSheetBody({ r, showCost, onNavigate }: { r: ReturnDetail; showCost: boolean; onNavigate: () => void }) {
  return (
    <div className="space-y-5 p-5">
      <Link
        to={`/sales/${r.saleId}`}
        onClick={onNavigate}
        className="flex items-center gap-3 rounded-lg border bg-surface/60 px-3 py-2.5 hover:bg-muted/60"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-muted-foreground">Orijinal satış</span>
          <span className="block font-medium tabular">{r.saleNo}</span>
        </span>
        <ChevronRight className="size-4 text-muted-foreground" />
      </Link>

      <DetailList
        items={[
          {
            label: 'Müşteri',
            value: r.customerId ? (
              <Link to={`/customers/${r.customerId}`} onClick={onNavigate} className="underline-offset-4 hover:underline">
                {r.customerName}
              </Link>
            ) : (
              r.customerName
            ),
          },
          { label: 'Depo', value: r.warehouseName },
          { label: 'İade şekli', value: `${refundMethodLabel(r.refundMethod)}${r.cashAccountName ? ` · ${r.cashAccountName}` : ''}` },
          { label: 'Kullanıcı', value: r.createdBy ?? '—' },
          { label: 'Neden', value: <span className="font-normal">{r.reason}</span> },
          { label: 'Not', hidden: !r.notes, value: <span className="font-normal whitespace-pre-line">{r.notes}</span> },
        ]}
      />

      <div>
        <div className="mb-2 text-sm font-medium">Satırlar</div>
        <ul className="divide-y rounded-lg border">
          {r.items.map((i) => (
            <li key={i.id} className="px-3 py-2.5">
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{i.productName}</span>
                  <span className="text-xs text-muted-foreground tabular">
                    {formatNumber(i.quantity)} adet · KDV {formatMoney(i.vatAmount)}
                    {showCost && i.unitCost !== null && ` · birim maliyet ${formatMoney(i.unitCost)}`}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-sm font-medium tabular">{formatMoney(i.lineTotal)}</span>
                  <StatusBadge tone={i.condition === 'Resellable' ? 'success' : 'danger'} className="mt-1">
                    {i.condition === 'Resellable' ? 'Sağlam · stoğa alındı' : 'Hasarlı · stoğa girmedi'}
                  </StatusBadge>
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <dl className="space-y-1.5 rounded-lg bg-surface/70 p-3 text-sm">
        <div className="flex justify-between"><dt className="text-muted-foreground">KDV hariç</dt><dd className="tabular">{formatMoney(r.netTotal)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">KDV</dt><dd className="tabular">{formatMoney(r.vatTotal)}</dd></div>
        <div className="flex justify-between border-t pt-1.5 text-base font-semibold"><dt>İade tutarı</dt><dd className="tabular">{formatMoney(r.grandTotal)}</dd></div>
        {showCost && r.restockedCost !== null && r.restockedCost > 0 && (
          <div className="flex justify-between text-xs"><dt className="text-muted-foreground">Stoğa dönen maliyet</dt><dd className="tabular">{formatMoney(r.restockedCost)}</dd></div>
        )}
        {showCost && r.damagedCost !== null && r.damagedCost > 0 && (
          <div className="flex justify-between text-xs"><dt className="text-muted-foreground">Hasar (zarar) maliyeti</dt><dd className="text-danger tabular">{formatMoney(r.damagedCost)}</dd></div>
        )}
      </dl>
    </div>
  )
}

/** "Yeni iade": satış belge numarası / müşteri ile satış arar, seçilen satış için iade diyaloğunu açar. */
function SalePickerDialog({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (open: boolean) => void; onPick: (sale: SaleListItem) => void }) {
  const [text, setText] = useState('')
  const search = useDebounce(text.trim(), 300)
  const results = useQuery({
    queryKey: [keys.sales, 'return-picker', search],
    queryFn: () => salesApi.list({ search, pageSize: 8 }),
    enabled: open && search.length >= 2,
    placeholderData: keepPreviousData,
  })
  const items = search.length >= 2 ? results.data?.page.items : undefined

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setText('')
        onOpenChange(o)
      }}
    >
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="pr-8">
          <DialogTitle>Yeni iade</DialogTitle>
          <DialogDescription>İade alınacak satışı belge numarası, fatura numarası ya da müşteri adıyla bulun.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => {
          e.preventDefault()
          const first = items?.find((s) => s.status !== 'Cancelled' && s.status !== 'Returned')
          if (first) onPick(first)
        }}
        >
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Örn. PS-2026-00557"
              aria-label="Satış ara"
              className="h-10 bg-card pr-9 pl-9"
            />
            {results.isFetching && <Loader2 className="absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
          </div>
        </form>
        <div className="min-h-40">
          {search.length < 2 ? (
            <EmptyState compact icon={Search} title="En az 2 karakter yazın." description="Enter ile listedeki ilk uygun satış seçilir." />
          ) : results.isError ? (
            <ErrorState message={errorMessage(results.error)} onRetry={() => void results.refetch()} />
          ) : !items ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : items.length === 0 ? (
            <EmptyState compact title="Satış bulunamadı." />
          ) : (
            <ul className="divide-y rounded-lg border">
              {items.map((s) => {
                const disabled = s.status === 'Cancelled' || s.status === 'Returned'
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onPick(s)}
                      className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/60', disabled && 'cursor-not-allowed opacity-55 hover:bg-transparent')}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-medium tabular">{s.saleNo}</span>
                          <span className="text-xs text-muted-foreground">{channelLabels[s.channel]}</span>
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">{s.customerName} · {formatDateTime(s.saleDate)}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-sm font-medium tabular">{formatMoney(s.grandTotal)}</span>
                        {s.status !== 'Completed' && <LabelBadge value={s.status} map={saleStatusLabels} />}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
