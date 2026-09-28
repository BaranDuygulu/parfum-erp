import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowRightLeft, Info, X } from 'lucide-react'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { CustomerPicker, SupplierPicker } from '@/components/forms/EntityPicker'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import { accountTransactionTypeLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { accountsApi, customersApi, keys, suppliersApi } from '@/services'
import type { AccountTransactionRow, AccountTransactionType, AccountType } from '@/types'
import { partyLink, partyTypeLabels } from './components/balance'
import { BalanceAmount } from './components/BalanceAmount'
import { usePeriodParams } from './components/period'
import { PeriodFilter } from './components/PeriodFilter'
import { useSetParams } from './components/url'

const typeOptions = Object.entries(accountTransactionTypeLabels).map(([value, label]) => ({ value: value as AccountTransactionType, label }))

/**
 * /finance/transactions — tüm cari hareketler (müşteri + tedarikçi).
 * URL: ?customerId= / ?supplierId= (taraf), accountType, type (hareket türü), period/from/to, search.
 */
export default function AccountTransactionsPage() {
  usePageTitle('Cari hareketler')
  const list = useListParams()
  const setParams = useSetParams()
  const customerId = list.getNumber('customerId')
  const supplierId = list.getNumber('supplierId')
  const rawAccountType = list.get('accountType') as AccountType | undefined
  const accountType: AccountType | undefined = customerId ? 'Customer' : supplierId ? 'Supplier' : rawAccountType
  const type = list.get('type') as AccountTransactionType | undefined
  const period = usePeriodParams(customerId || supplierId ? 'all' : 'ThisMonth')

  const query = {
    page: list.page,
    pageSize: list.pageSize,
    search: list.search || undefined,
    accountType,
    customerId,
    supplierId,
    type,
    from: period.from,
    to: period.to,
  }
  const rows = useQuery({ queryKey: [keys.accounts, 'transactions', query], queryFn: () => accountsApi.transactions(query), placeholderData: keepPreviousData })

  const customerName = useQuery({
    queryKey: [keys.customers, customerId],
    queryFn: () => customersApi.get(customerId!),
    enabled: !!customerId,
    staleTime: 60_000,
    select: (c) => c.displayName,
  }).data
  const supplierName = useQuery({
    queryKey: [keys.suppliers, supplierId],
    queryFn: () => suppliersApi.get(supplierId!),
    enabled: !!supplierId,
    staleTime: 60_000,
    select: (s) => s.companyName,
  }).data
  const partyName = customerId ? customerName : supplierId ? supplierName : undefined

  const columns: DataColumn<AccountTransactionRow>[] = [
    { key: 'date', header: 'Tarih', cell: (r) => <span className="text-sm whitespace-nowrap tabular">{formatDateTime(r.date)}</span> },
    {
      key: 'party',
      header: 'Taraf',
      cell: (r) => (
        <div className="min-w-0">
          <Link to={partyLink(r.accountType, r.partyId)} className="block max-w-56 truncate font-medium hover:underline">
            {r.partyName}
          </Link>
          <span className="text-xs text-muted-foreground">{partyTypeLabels[r.accountType]}</span>
        </div>
      ),
    },
    { key: 'type', header: 'Tür', cell: (r) => <MovementBadge type={r.type} /> },
    {
      key: 'description',
      header: 'Açıklama',
      hideBelow: 'lg',
      cell: (r) => <span className="block max-w-72 truncate text-sm text-muted-foreground" title={r.description}>{r.description}</span>,
    },
    { key: 'doc', header: 'Belge no', hideBelow: 'md', cell: (r) => <span className="text-sm whitespace-nowrap">{r.documentNo ?? '—'}</span> },
    {
      key: 'due',
      header: 'Vade',
      hideBelow: 'xl',
      cell: (r) => <span className="text-sm whitespace-nowrap text-muted-foreground tabular">{r.dueDate ? formatDate(r.dueDate) : '—'}</span>,
    },
    { key: 'debit', header: 'Borç', align: 'right', cell: (r) => <Amount value={r.debit} /> },
    { key: 'credit', header: 'Alacak', align: 'right', cell: (r) => <Amount value={r.credit} /> },
    { key: 'balance', header: 'Bakiye', align: 'right', cell: (r) => <BalanceAmount type={r.accountType} balance={r.balanceAfter} /> },
  ]

  const filtered = !!(list.search || accountType || type || customerId || supplierId)

  return (
    <div>
      <PageHeader
        title="Cari hareketler"
        description="Müşteri ve tedarikçi carilerine işlenen tüm kayıtlar: satış, tahsilat, iade, alış, ödeme ve düzeltmeler."
        actions={
          customerId ? (
            <Button variant="outline" asChild><Link to={`/customers/${customerId}`}>Müşteri kartı</Link></Button>
          ) : supplierId ? (
            <Button variant="outline" asChild><Link to={`/suppliers/${supplierId}`}>Tedarikçi kartı</Link></Button>
          ) : undefined
        }
      />

      <div className="mb-4 flex gap-2.5 rounded-xl border bg-surface/60 px-4 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        <p>
          Borç / alacak sütunları carinin kendi hesabına göredir. <span className="text-foreground">Müşteride</span> satış borç, tahsilat ve
          iade alacak yazılır; bakiye müşterinin bize borcudur (alacağımız). <span className="text-foreground">Tedarikçide</span> alış alacak,
          ödeme borç yazılır; bakiye tedarikçiye borcumuzdur. Bakiye sütunu işlem sonrası bakiyeyi gösterir.
        </p>
      </div>

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Belge no, açıklama, firma…" />
        <PeriodFilter period={period.period} customFrom={period.customFrom} customTo={period.customTo} onChange={period.setPeriod} />
        <SelectField
          className="sm:w-36"
          value={accountType ?? null}
          onChange={(v) => setParams({ accountType: v, customerId: null, supplierId: null })}
          emptyLabel="Tüm taraflar"
          options={[
            { value: 'Customer', label: 'Müşteriler' },
            { value: 'Supplier', label: 'Tedarikçiler' },
          ]}
        />
        {accountType && (
          <div className="flex items-center gap-1 sm:w-64">
            {accountType === 'Customer' ? (
              <CustomerPicker
                value={customerId ?? null}
                selectedLabel={customerName ?? null}
                placeholder="Tüm müşteriler"
                onChange={(c) => setParams({ customerId: c?.id ?? null, supplierId: null, accountType: 'Customer' })}
              />
            ) : (
              <SupplierPicker
                value={supplierId ?? null}
                selectedLabel={supplierName ?? null}
                placeholder="Tüm tedarikçiler"
                onChange={(s) => setParams({ supplierId: s?.id ?? null, customerId: null, accountType: 'Supplier' })}
              />
            )}
            {(customerId || supplierId) && (
              <Button variant="ghost" size="icon-sm" onClick={() => setParams({ customerId: null, supplierId: null })} aria-label="Taraf filtresini kaldır">
                <X />
              </Button>
            )}
          </div>
        )}
        <SelectField
          className="sm:w-40"
          value={type ?? null}
          onChange={(v) => list.setFilter('type', v)}
          emptyLabel="Tüm hareketler"
          options={typeOptions}
        />
      </FilterBar>

      {partyName && (
        <p className="-mt-1 mb-3 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{partyName}</span> carisinin hareketleri · {period.label}
        </p>
      )}

      <DataTable
        columns={columns}
        data={rows.data?.items}
        getRowId={(r) => r.id}
        loading={rows.isLoading || rows.isFetching}
        error={rows.error}
        onRetry={() => void rows.refetch()}
        mobileCard={(r) => <TransactionCard row={r} />}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: rows.data?.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: ArrowRightLeft,
          title: filtered || period.period !== 'all' ? 'Bu filtreye uyan cari hareket bulunamadı.' : 'Henüz cari hareket yok.',
          description: period.period !== 'all' ? `Dönem: ${period.label}. Farklı bir dönem seçmeyi deneyin.` : undefined,
        }}
      />
    </div>
  )
}

function Amount({ value }: { value: number }) {
  return value > 0 ? <span className="tabular">{formatMoney(value)}</span> : <span className="text-muted-foreground">—</span>
}

const movementTone: Record<AccountTransactionType, 'neutral' | 'success' | 'info' | 'warning' | 'muted' | 'gold'> = {
  OpeningBalance: 'muted', Sale: 'neutral', Collection: 'success', SaleReturn: 'warning', Refund: 'warning', Purchase: 'neutral',
  SupplierPayment: 'info', Adjustment: 'gold',
}

function MovementBadge({ type }: { type: AccountTransactionType }) {
  return <StatusBadge tone={movementTone[type]} dot={false}>{accountTransactionTypeLabels[type]}</StatusBadge>
}

function TransactionCard({ row: r }: { row: AccountTransactionRow }) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Link to={partyLink(r.accountType, r.partyId)} className="block truncate font-medium hover:underline">{r.partyName}</Link>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {formatDateTime(r.date)}{r.documentNo && ` · ${r.documentNo}`}
          </div>
        </div>
        <MovementBadge type={r.type} />
      </div>
      <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">{r.description}</p>
      <dl className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
        <div>
          <dt className="text-muted-foreground">Borç</dt>
          <dd className={cn('tabular', r.debit === 0 && 'text-muted-foreground')}>{r.debit > 0 ? formatMoney(r.debit) : '—'}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Alacak</dt>
          <dd className={cn('tabular', r.credit === 0 && 'text-muted-foreground')}>{r.credit > 0 ? formatMoney(r.credit) : '—'}</dd>
        </div>
        <div className="text-right">
          <dt className="text-muted-foreground">Bakiye</dt>
          <dd><BalanceAmount type={r.accountType} balance={r.balanceAfter} /></dd>
        </div>
      </dl>
    </div>
  )
}
