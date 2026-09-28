import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, Ban, Banknote, HandCoins, Hash, Plus, Wallet, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { SERIES } from '@/components/charts/chart-kit'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, KpiCard, PageHeader, SearchInput, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState } from '@/components/data/states'
import { CollectionDialog, SupplierPaymentDialog } from '@/components/finance/PaymentDialogs'
import { CustomerPicker, SupplierPicker } from '@/components/forms/EntityPicker'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { paymentMethodLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { customersApi, keys, paymentsApi, suppliersApi } from '@/services'
import type { PaymentDirection, PaymentListItem, PaymentMethod } from '@/types'
import { paymentSummary, type PaymentSummary } from '../extra-api'
import { partyLink } from './balance'
import { PaymentDetailSheet } from './PaymentDetailSheet'
import { usePeriodParams } from './period'
import { PeriodFilter } from './PeriodFilter'
import { useKpiMoney } from './kpi'

const filterMethods: PaymentMethod[] = ['BankTransfer', 'Cash', 'Card', 'Check', 'Other']

/**
 * Tahsilat (gelen) ve tedarikçi ödemesi (giden) listeleri aynı yapıdadır: dönem özeti + yöntem dağılımı + filtreli liste
 * + detay paneli. URL: ?customerId= / ?supplierId=, method, period/from/to, cancelled, creditNotes.
 */
export function PaymentsListView({ direction }: { direction: PaymentDirection }) {
  const incoming = direction === 'Incoming'
  const { can } = useAuth()
  const list = useListParams()
  const partyKey = incoming ? 'customerId' : 'supplierId'
  const partyId = list.getNumber(partyKey)
  const method = list.get('method') as PaymentMethod | undefined
  const showCancelled = list.get('cancelled') === 'true'
  const showCreditNotes = incoming && list.get('creditNotes') === 'true'
  const period = usePeriodParams(partyId ? 'all' : 'ThisMonth')

  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  const baseFilter = {
    direction,
    customerId: incoming ? partyId : undefined,
    supplierId: incoming ? undefined : partyId,
    method,
    from: period.from,
    to: period.to,
    search: list.search || undefined,
  }
  const query = { ...baseFilter, includeCreditNotes: showCreditNotes, includeCancelled: showCancelled, page: list.page, pageSize: list.pageSize }
  const payments = useQuery({ queryKey: [keys.payments, query], queryFn: () => paymentsApi.list(query), placeholderData: keepPreviousData })
  const summary = useQuery({
    queryKey: [keys.payments, 'summary', baseFilter],
    queryFn: () => paymentSummary({ ...baseFilter, includeCreditNotes: false }),
    placeholderData: keepPreviousData,
  })

  // Filtredeki taraf adının gösterimi (bağlantıyla ?customerId= / ?supplierId= gelindiğinde).
  const customer = useQuery({
    queryKey: [keys.customers, partyId],
    queryFn: () => customersApi.get(partyId!),
    enabled: incoming && !!partyId,
    staleTime: 60_000,
    select: (c) => c.displayName,
  })
  const supplier = useQuery({
    queryKey: [keys.suppliers, partyId],
    queryFn: () => suppliersApi.get(partyId!),
    enabled: !incoming && !!partyId,
    staleTime: 60_000,
    select: (s) => s.companyName,
  })
  const partyName = (incoming ? customer.data : supplier.data) ?? null

  const noun = incoming ? 'Tahsilat' : 'Ödeme'
  const partyNoun = incoming ? 'Müşteri' : 'Tedarikçi'
  const canManage = can(P.PaymentsManage)
  const filtered = !!(list.search || partyId || method)

  const columns: DataColumn<PaymentListItem>[] = [
    {
      key: 'no',
      header: `${noun} no`,
      cell: (p) => (
        <div className="flex items-center gap-2">
          <span className={cn('font-medium', p.isCancelled && 'text-muted-foreground line-through')}>{p.paymentNo}</span>
          {p.isCreditNote && <StatusBadge tone="info" dot={false}>İade</StatusBadge>}
        </div>
      ),
    },
    { key: 'date', header: 'Tarih', cell: (p) => <span className="text-sm whitespace-nowrap tabular">{formatDateTime(p.paymentDate)}</span> },
    {
      key: 'party',
      header: partyNoun,
      cell: (p) =>
        p.partyId ? (
          <Link
            to={partyLink(incoming ? 'Customer' : 'Supplier', p.partyId)}
            className="block max-w-56 truncate hover:underline"
            onClick={(e) => e.stopPropagation()}
          >
            {p.partyName}
          </Link>
        ) : (
          <span className="text-muted-foreground">{p.partyName || '—'}</span>
        ),
    },
    { key: 'method', header: 'Yöntem', cell: (p) => paymentMethodLabels[p.method] },
    { key: 'account', header: 'Hesap', hideBelow: 'lg', cell: (p) => <span className="text-sm text-muted-foreground">{p.cashAccountName ?? '—'}</span> },
    {
      key: 'amount',
      header: 'Tutar',
      align: 'right',
      cell: (p) => <span className={cn('font-medium tabular', p.isCancelled && 'text-muted-foreground line-through')}>{formatMoney(p.amount)}</span>,
    },
    ...(incoming
      ? [
          {
            key: 'allocated',
            header: 'Dağıtılan',
            align: 'right' as const,
            hideBelow: 'xl' as const,
            cell: (p: PaymentListItem) => <span className="text-sm tabular">{p.isCancelled ? '—' : formatMoney(p.allocated)}</span>,
          },
          {
            key: 'unallocated',
            header: 'Avans',
            align: 'right' as const,
            hideBelow: 'lg' as const,
            cell: (p: PaymentListItem) =>
              p.unallocated > 0 && !p.isCancelled ? (
                <span className="text-sm text-info tabular" title="Henüz bir belgeye dağıtılmamış tutar">{formatMoney(p.unallocated)}</span>
              ) : (
                <span className="text-sm text-muted-foreground">—</span>
              ),
          },
        ]
      : []),
    {
      key: 'status',
      header: 'Durum',
      cell: (p) => (p.isCancelled ? <StatusBadge tone="danger">İptal</StatusBadge> : <StatusBadge tone="success">Geçerli</StatusBadge>),
    },
    {
      key: 'description',
      header: 'Açıklama',
      hideBelow: 'xl',
      cell: (p) => <span className="block max-w-64 truncate text-sm text-muted-foreground" title={p.description ?? undefined}>{p.description || '—'}</span>,
    },
  ]

  const newButton = canManage && (
    <Button onClick={() => setDialogOpen(true)}>
      <Plus /> {incoming ? 'Tahsilat al' : 'Ödeme yap'}
    </Button>
  )

  return (
    <div className="space-y-5">
      <PageHeader
        title={incoming ? 'Tahsilatlar' : 'Tedarikçi ödemeleri'}
        description={
          incoming
            ? 'Müşterilerden alınan ödemeler. Tahsilat kasaya/bankaya girer, müşterinin borcundan düşülür ve açık faturalara dağıtılır. Tüm kayıtlar sistem içi muhasebe kaydıdır.'
            : 'Tedarikçilere yapılan ödemeler. Ödeme seçilen kasa/banka hesabından çıkar ve tedarikçiye olan borcumuzdan düşülür. Tüm kayıtlar sistem içi muhasebe kaydıdır.'
        }
        actions={newButton}
      />

      <SummaryBlock summary={summary.data} loading={summary.isLoading} error={summary.error} onRetry={() => void summary.refetch()} incoming={incoming} periodLabel={period.label} />

      <div>
        <FilterBar>
          <SearchInput value={list.search} onChange={list.setSearch} placeholder={incoming ? 'Tahsilat no, müşteri, açıklama…' : 'Ödeme no, tedarikçi, açıklama…'} />
          <PeriodFilter period={period.period} customFrom={period.customFrom} customTo={period.customTo} onChange={period.setPeriod} />
          <div className="flex items-center gap-1 sm:w-64">
            {incoming ? (
              <CustomerPicker
                value={partyId ?? null}
                selectedLabel={partyName}
                placeholder="Tüm müşteriler"
                onChange={(c) => list.setFilter('customerId', c?.id ?? null)}
              />
            ) : (
              <SupplierPicker
                value={partyId ?? null}
                selectedLabel={partyName}
                placeholder="Tüm tedarikçiler"
                onChange={(s) => list.setFilter('supplierId', s?.id ?? null)}
              />
            )}
            {partyId && (
              <Button variant="ghost" size="icon-sm" onClick={() => list.setFilter(partyKey, null)} aria-label={`${partyNoun} filtresini kaldır`}>
                <X />
              </Button>
            )}
          </div>
          <SelectField
            className="sm:w-40"
            value={method ?? null}
            onChange={(v) => list.setFilter('method', v)}
            emptyLabel="Tüm yöntemler"
            options={filterMethods.map((m) => ({ value: m, label: paymentMethodLabels[m] }))}
          />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:ml-1">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={showCancelled} onCheckedChange={(v) => list.setFilter('cancelled', v === true ? 'true' : null)} />
              İptal edilenleri göster
            </label>
            {incoming && (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={showCreditNotes} onCheckedChange={(v) => list.setFilter('creditNotes', v === true ? 'true' : null)} />
                İade dekontlarını göster
              </label>
            )}
          </div>
        </FilterBar>

        <DataTable
          columns={columns}
          data={payments.data?.items}
          getRowId={(p) => p.id}
          loading={payments.isLoading || payments.isFetching}
          error={payments.error}
          onRetry={() => void payments.refetch()}
          onRowClick={(p) => setSelectedId(p.id)}
          rowClassName={(p) => (p.isCancelled ? 'opacity-70' : undefined)}
          mobileCard={(p) => <PaymentMobileCard payment={p} incoming={incoming} />}
          pagination={{
            page: list.page,
            pageSize: list.pageSize,
            total: payments.data?.totalCount ?? 0,
            onPageChange: list.setPage,
            onPageSizeChange: list.setPageSize,
          }}
          empty={{
            icon: incoming ? HandCoins : Wallet,
            title: filtered || period.period !== 'all' ? `Bu filtreye uyan ${noun.toLocaleLowerCase('tr-TR')} bulunamadı.` : `Henüz ${noun.toLocaleLowerCase('tr-TR')} kaydı yok.`,
            description: period.period !== 'all' ? `Dönem: ${period.label}. Farklı bir dönem seçmeyi deneyin.` : undefined,
            action: newButton ? (
              <Button size="sm" onClick={() => setDialogOpen(true)}>
                <Plus /> {incoming ? 'Tahsilat al' : 'Ödeme yap'}
              </Button>
            ) : undefined,
          }}
        />
      </div>

      <PaymentDetailSheet paymentId={selectedId} onOpenChange={(open) => !open && setSelectedId(null)} />

      {incoming ? (
        <CollectionDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          customerId={partyId}
          customerName={partyName ?? undefined}
          onDone={(res) => setSelectedId(res.payment.id)}
        />
      ) : (
        <SupplierPaymentDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          supplierId={partyId}
          supplierName={partyName ?? undefined}
          onDone={(res) => setSelectedId(res.payment.id)}
        />
      )}
    </div>
  )
}

function PaymentMobileCard({ payment: p, incoming }: { payment: PaymentListItem; incoming: boolean }) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-medium">{p.partyName || '—'}</div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {p.paymentNo} · {formatDateTime(p.paymentDate)}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className={cn('font-medium tabular', p.isCancelled && 'text-muted-foreground line-through')}>{formatMoney(p.amount)}</div>
          <div className="text-xs text-muted-foreground">{paymentMethodLabels[p.method]}</div>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {p.isCancelled ? <StatusBadge tone="danger">İptal</StatusBadge> : <StatusBadge tone="success">Geçerli</StatusBadge>}
        {p.isCreditNote && <StatusBadge tone="info" dot={false}>İade dekontu</StatusBadge>}
        {incoming && p.unallocated > 0 && !p.isCancelled && <StatusBadge tone="info" dot={false}>Avans {formatMoney(p.unallocated)}</StatusBadge>}
        {p.cashAccountName && <span className="truncate text-muted-foreground">{p.cashAccountName}</span>}
      </div>
    </div>
  )
}

function SummaryBlock({ summary, loading, error, onRetry, incoming, periodLabel }: {
  summary: PaymentSummary | undefined; loading: boolean; error: unknown; onRetry: () => void; incoming: boolean; periodLabel: string
}) {
  const money = useKpiMoney()
  if (error && !summary) {
    return (
      <SectionCard>
        <ErrorState message={errorMessage(error)} onRetry={onRetry} />
      </SectionCard>
    )
  }
  const s = summary
  const noun = incoming ? 'tahsilat' : 'ödeme'
  const average = s && s.count > 0 ? s.total / s.count : null
  return (
    <div className="grid gap-4 xl:grid-cols-5">
      <div className="grid grid-cols-2 gap-3 xl:col-span-3">
        <KpiCard
          label={`Toplam ${noun} · ${periodLabel.toLocaleLowerCase('tr-TR')}`}
          value={s ? money(s.total) : '—'}
          icon={incoming ? ArrowDownLeft : ArrowUpRight}
          accent
          loading={loading && !s}
          hint={incoming ? 'Kasaya/bankaya giren · iade dekontları hariç' : 'Kasadan/bankadan çıkan'}
        />
        <KpiCard
          label={`${incoming ? 'Tahsilat' : 'Ödeme'} sayısı`}
          value={s ? formatNumber(s.count) : '—'}
          icon={Hash}
          loading={loading && !s}
          hint={average !== null ? `Ortalama ${formatMoney(average, { whole: true })}` : undefined}
        />
        {incoming ? (
          <KpiCard
            label="Dağıtılmamış (avans)"
            value={s ? money(s.unallocated) : '—'}
            icon={Banknote}
            loading={loading && !s}
            hint="Açık faturaya bağlanmamış tahsilat"
          />
        ) : (
          <KpiCard
            label="En çok kullanılan yöntem"
            value={s?.byMethod[0] ? paymentMethodLabels[s.byMethod[0].method] : '—'}
            icon={Banknote}
            loading={loading && !s}
            hint={s?.byMethod[0] ? formatMoney(s.byMethod[0].amount, { whole: true }) : undefined}
          />
        )}
        <KpiCard
          label="İptal edilen"
          value={s ? formatNumber(s.cancelledCount) : '—'}
          icon={Ban}
          loading={loading && !s}
          hint={s && s.cancelledCount > 0 ? `${formatMoney(s.cancelledAmount, { whole: true })} · toplama dahil değil` : 'Toplama dahil edilmez'}
        />
      </div>
      <SectionCard
        title="Yönteme göre dağılım"
        description={`${periodLabel}${s?.truncated ? ' · ilk 5.000 kayıt' : ''}`}
        className="xl:col-span-2"
      >
        {loading && !s ? (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-full" />)}
          </div>
        ) : !s || s.byMethod.length === 0 ? (
          <EmptyState compact title={`Bu dönemde ${noun} yok.`} />
        ) : (
          <ul className="space-y-3">
            {s.byMethod.map((m) => {
              const share = s.total > 0 ? (m.amount / s.total) * 100 : 0
              return (
                <li key={m.method}>
                  <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{paymentMethodLabels[m.method]}</span>
                      <span className="text-xs text-muted-foreground">{m.count} kayıt</span>
                    </span>
                    <span className="shrink-0 text-right tabular">
                      <span className="font-medium">{formatMoney(m.amount, { whole: true })}</span>
                      <span className="ml-2 text-xs text-muted-foreground">{formatPercent(share, 0)}</span>
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(2, share)}%`, background: SERIES.blue }} />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </SectionCard>
    </div>
  )
}
