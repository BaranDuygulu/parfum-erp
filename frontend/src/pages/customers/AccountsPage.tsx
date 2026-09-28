import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { AlertTriangle, ArrowDownLeft, ArrowRightLeft, ArrowUpRight, CalendarClock, HandCoins, MoreHorizontal, Scale, Wallet } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip, SERIES, axisProps, compactMoney, gridProps } from '@/components/charts/chart-kit'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, KpiCard, PageHeader, SearchInput, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState } from '@/components/data/states'
import { CollectionDialog, SupplierPaymentDialog } from '@/components/finance/PaymentDialogs'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber, formatPercent, formatRelative } from '@/lib/format'
import { customerTypeLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { accountsApi, keys } from '@/services'
import type { AccountSummary, AccountType, AgingBucket } from '@/types'
import { accountTotals, type AccountTotals } from '../finance/extra-api'
import { partyLink, partyTypeLabels, splitBalance } from '../finance/components/balance'
import { BalanceAmount } from '../finance/components/BalanceAmount'
import { useKpiMoney } from '../finance/components/kpi'

/** /accounts — cari hesaplar: alacak/borç özeti, vade yaşlandırma ve bakiye listesi. */
export default function AccountsPage() {
  usePageTitle('Cari hesaplar')
  const navigate = useNavigate()
  const { can } = useAuth()
  const list = useListParams()
  const type = list.get('type') as AccountType | undefined
  const balance = list.get('balance') // undefined = bakiyesi olanlar, 'all' = tümü
  const overdueOnly = list.get('overdue') === 'true'

  const [collect, setCollect] = useState<AccountSummary | null>(null)
  const [pay, setPay] = useState<AccountSummary | null>(null)

  const query = {
    page: list.page,
    pageSize: list.pageSize,
    search: list.search || undefined,
    type: overdueOnly ? ('Customer' as const) : type,
    nonZeroOnly: balance !== 'all',
    overdueOnly: overdueOnly || undefined,
  }
  const accounts = useQuery({ queryKey: [keys.accounts, 'list', query], queryFn: () => accountsApi.list(query), placeholderData: keepPreviousData })
  const aging = useQuery({ queryKey: [keys.accounts, 'aging'], queryFn: accountsApi.aging })
  const totals = useQuery({ queryKey: [keys.accounts, 'totals'], queryFn: accountTotals })

  const canPay = can(P.PaymentsManage)
  const overdueTotal = aging.data ? aging.data.slice(1).reduce((s, b) => s + b.amount, 0) : null
  const overdueCount = aging.data ? aging.data.slice(1).reduce((s, b) => s + b.count, 0) : 0

  const columns: DataColumn<AccountSummary>[] = [
    {
      key: 'party',
      header: 'Taraf',
      mobile: 'title',
      cell: (a) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{a.partyName}</div>
          <div className="text-xs text-muted-foreground">{a.partyCode}{a.phone && <span className="hidden lg:inline"> · {a.phone}</span>}</div>
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Tür',
      mobile: 'subtitle',
      cell: (a) => (
        <span className="text-sm">
          {partyTypeLabels[a.type]}
          {a.customerType && <span className="text-muted-foreground"> · {customerTypeLabels[a.customerType]}</span>}
        </span>
      ),
    },
    {
      key: 'receivable',
      header: 'Alacağımız',
      align: 'right',
      hideBelow: 'lg',
      cell: (a) => {
        const v = splitBalance(a.type, a.balance).receivable
        return v > 0 ? <span className="tabular">{formatMoney(v)}</span> : <span className="text-muted-foreground">—</span>
      },
    },
    {
      key: 'payable',
      header: 'Borcumuz',
      align: 'right',
      hideBelow: 'lg',
      cell: (a) => {
        const v = splitBalance(a.type, a.balance).payable
        return v > 0 ? <span className="tabular">{formatMoney(v)}</span> : <span className="text-muted-foreground">—</span>
      },
    },
    {
      key: 'balance',
      header: 'Bakiye',
      align: 'right',
      mobile: 'value',
      cell: (a) => <BalanceAmount type={a.type} balance={a.balance} overdue={a.overdueAmount} />,
    },
    {
      key: 'overdue',
      header: 'Vadesi geçen',
      align: 'right',
      label: 'Vadesi geçen',
      cell: (a) =>
        a.type === 'Supplier' ? (
          <span className="text-muted-foreground">—</span>
        ) : a.overdueAmount > 0 ? (
          <div className="flex flex-col items-end leading-tight">
            <span className="font-medium text-danger tabular">{formatMoney(a.overdueAmount)}</span>
            {a.oldestDueDate && <span className="text-[11px] text-muted-foreground">en eski vade {formatDate(a.oldestDueDate)}</span>}
          </div>
        ) : a.dueSoonAmount > 0 ? (
          <div className="flex flex-col items-end leading-tight">
            <span className="text-muted-foreground">—</span>
            <span className="text-[11px] text-warning tabular">{formatMoney(a.dueSoonAmount, { whole: true })} yaklaşıyor</span>
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'last',
      header: 'Son hareket',
      hideBelow: 'md',
      label: 'Son hareket',
      cell: (a) =>
        a.lastTransactionAt ? (
          <span className="text-sm whitespace-nowrap text-muted-foreground" title={formatDate(a.lastTransactionAt)}>{formatRelative(a.lastTransactionAt)}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      mobile: 'hidden',
      className: 'w-12',
      cell: (a) => (
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`${a.partyName} için işlemler`}><MoreHorizontal /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {canPay && a.type === 'Customer' && (
                <DropdownMenuItem onSelect={() => setCollect(a)}><HandCoins /> Tahsilat al</DropdownMenuItem>
              )}
              {canPay && a.type === 'Supplier' && (
                <DropdownMenuItem onSelect={() => setPay(a)}><Wallet /> Ödeme yap</DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() => navigate(`/finance/transactions?${a.type === 'Customer' ? 'customerId' : 'supplierId'}=${a.partyId}`)}
              >
                <ArrowRightLeft /> Hareketler
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ]

  const filtered = !!(list.search || type || overdueOnly)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cari hesaplar"
        description="Müşterilerden alacaklarımız ve tedarikçilere borçlarımız. Müşteri bakiyesi müşterinin bize borcudur; tedarikçi bakiyesi bizim tedarikçiye borcumuzdur."
      />

      <TotalsRow totals={totals} overdueTotal={overdueTotal} overdueCount={overdueCount} agingLoading={aging.isLoading} />

      <AgingCard aging={aging.data} loading={aging.isLoading} error={aging.error} onRetry={() => void aging.refetch()} />

      <section>
        <FilterBar>
          <SearchInput value={list.search} onChange={list.setSearch} placeholder="Firma, ad veya kod…" />
          <SelectField
            className="sm:w-40"
            value={overdueOnly ? 'Customer' : type ?? null}
            onChange={(v) => list.setFilter('type', v)}
            emptyLabel="Müşteri + tedarikçi"
            disabled={overdueOnly}
            options={[
              { value: 'Customer', label: 'Müşteriler' },
              { value: 'Supplier', label: 'Tedarikçiler' },
            ]}
          />
          <SelectField
            className="sm:w-44"
            value={balance === 'all' ? 'all' : 'nonzero'}
            onChange={(v) => list.setFilter('balance', v === 'all' ? 'all' : null)}
            options={[
              { value: 'nonzero', label: 'Bakiyesi olanlar' },
              { value: 'all', label: 'Tüm hesaplar' },
            ]}
          />
          <SelectField
            className="sm:w-44"
            value={overdueOnly ? 'true' : null}
            onChange={(v) => list.setFilter('overdue', v)}
            emptyLabel="Tüm vadeler"
            options={[{ value: 'true', label: 'Vadesi geçmiş' }]}
          />
        </FilterBar>
        <DataTable
          columns={columns}
          data={accounts.data?.items}
          getRowId={(a) => a.accountId}
          loading={accounts.isLoading || accounts.isFetching}
          error={accounts.error}
          onRetry={() => void accounts.refetch()}
          onRowClick={(a) => navigate(partyLink(a.type, a.partyId))}
          pagination={{
            page: list.page,
            pageSize: list.pageSize,
            total: accounts.data?.totalCount ?? 0,
            onPageChange: list.setPage,
            onPageSizeChange: list.setPageSize,
          }}
          empty={{
            icon: Scale,
            title: overdueOnly ? 'Vadesi geçmiş alacak yok.' : filtered ? 'Filtreye uyan cari hesap bulunamadı.' : 'Bakiyesi olan cari hesap yok.',
            description: balance !== 'all' ? 'Bakiyesi sıfır olan hesapları görmek için “Tüm hesaplar” seçin.' : undefined,
          }}
        />
        <p className="mt-2 text-xs text-muted-foreground">Liste bakiye büyüklüğüne göre sıralıdır.</p>
      </section>

      <CollectionDialog open={!!collect} onOpenChange={(open) => !open && setCollect(null)} customerId={collect?.partyId} customerName={collect?.partyName} />
      <SupplierPaymentDialog open={!!pay} onOpenChange={(open) => !open && setPay(null)} supplierId={pay?.partyId} supplierName={pay?.partyName} />
    </div>
  )
}

function TotalsRow({ totals, overdueTotal, overdueCount, agingLoading }: {
  totals: UseQueryResult<AccountTotals>; overdueTotal: number | null; overdueCount: number; agingLoading: boolean
}) {
  const t = totals.data
  const money = useKpiMoney()
  if (totals.isError && !t) {
    return (
      <SectionCard>
        <ErrorState message={errorMessage(totals.error)} onRetry={() => void totals.refetch()} />
      </SectionCard>
    )
  }
  const net = t ? t.customerReceivable + t.supplierAdvance - t.supplierPayable - t.customerAdvance : null
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <KpiCard
        label="Toplam alacak (müşterilerden)"
        value={t ? money(t.customerReceivable) : '—'}
        icon={ArrowDownLeft}
        accent
        loading={totals.isLoading}
        hint={t ? `${formatNumber(t.customerCount)} müşteri${t.customerAdvance > 0 ? ` · avans ${formatMoney(t.customerAdvance, { whole: true })}` : ''}` : undefined}
      />
      <KpiCard
        label="Toplam borç (tedarikçilere)"
        value={t ? money(t.supplierPayable) : '—'}
        icon={ArrowUpRight}
        loading={totals.isLoading}
        hint={t ? `${formatNumber(t.supplierCount)} tedarikçi${t.supplierAdvance > 0 ? ` · verilen avans ${formatMoney(t.supplierAdvance, { whole: true })}` : ''}` : undefined}
      />
      <KpiCard
        label="Vadesi geçmiş alacak"
        value={overdueTotal !== null ? <span className={cn(overdueTotal > 0 && 'text-danger')}>{money(overdueTotal)}</span> : '—'}
        icon={AlertTriangle}
        loading={agingLoading}
        hint={overdueTotal !== null ? (overdueCount > 0 ? `${formatNumber(overdueCount)} açık belge` : 'Geciken alacak yok') : undefined}
        className={cn(overdueTotal !== null && overdueTotal > 0 && 'border-danger/30')}
      />
      <KpiCard
        label="Net cari pozisyon"
        value={net !== null ? money(Math.abs(net)) : '—'}
        icon={Scale}
        loading={totals.isLoading}
        hint={
          net === null
            ? undefined
            : `${net >= 0 ? 'Alacağımız fazla' : 'Borcumuz fazla'}${t!.dueSoon > 0 ? ` · ${formatMoney(t!.dueSoon, { whole: true })} vadesi yaklaşıyor` : ''}${t!.truncated ? ' · ilk 5.000 hesap' : ''}`
        }
      />
    </div>
  )
}

function AgingCard({ aging, loading, error, onRetry }: { aging: AgingBucket[] | undefined; loading: boolean; error: unknown; onRetry: () => void }) {
  const total = aging?.reduce((s, b) => s + b.amount, 0) ?? 0
  return (
    <SectionCard
      title="Alacak yaşlandırma"
      description={aging ? `Müşterilerin açık satış belgeleri, vadesine göre · toplam ${formatMoney(total, { whole: true })}` : 'Müşterilerin açık satış belgeleri, vadesine göre'}
      actions={<CalendarClock className="size-4 text-muted-foreground" />}
    >
      {error && !aging ? (
        <ErrorState message={errorMessage(error)} onRetry={onRetry} />
      ) : loading || !aging ? (
        <div className="grid gap-4 lg:grid-cols-5">
          <Skeleton className="h-52 lg:col-span-3" />
          <Skeleton className="h-52 lg:col-span-2" />
        </div>
      ) : total === 0 ? (
        <EmptyState compact title="Açık alacak yok." description="Tüm müşteri satış belgeleri ödenmiş." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-5">
          <div className="h-56 lg:col-span-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={aging} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid {...gridProps} horizontal={false} vertical />
                <XAxis type="number" {...axisProps} tickFormatter={compactMoney} />
                <YAxis type="category" dataKey="label" {...axisProps} width={104} />
                <Tooltip
                  cursor={{ fill: 'var(--muted)', opacity: 0.5 }}
                  content={
                    <ChartTooltip
                      footer={(payload) => {
                        const row = payload[0]?.payload as AgingBucket | undefined
                        return row ? <span className="text-muted-foreground">{formatNumber(row.count)} belge</span> : null
                      }}
                    />
                  }
                />
                <Bar dataKey="amount" name="Açık tutar" fill={SERIES.gold} radius={[0, 4, 4, 0]} maxBarSize={26}>
                  {aging.map((b, i) => <Cell key={b.label} fill={SERIES.gold} fillOpacity={i === 0 ? 0.45 : 0.6 + i * 0.1} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <ul className="divide-y rounded-lg border lg:col-span-2">
            {aging.map((b, i) => (
              <li key={b.label} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <span className="flex items-center gap-2">
                  <span className="size-2.5 rounded-sm" style={{ background: SERIES.gold, opacity: i === 0 ? 0.45 : 0.6 + i * 0.1 }} />
                  <span>{b.label}</span>
                  {i > 0 && b.amount > 0 && <StatusBadge tone="danger" dot={false} className="h-5 px-1.5 text-[10px]">gecikmiş</StatusBadge>}
                </span>
                <span className="text-right tabular">
                  <span className={cn('font-medium', i > 0 && b.amount > 0 && 'text-danger')}>{formatMoney(b.amount, { whole: true })}</span>
                  <span className="ml-2 text-xs text-muted-foreground">{formatNumber(b.count)} belge · {formatPercent(total > 0 ? (b.amount / total) * 100 : 0, 0)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </SectionCard>
  )
}
