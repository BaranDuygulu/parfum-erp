import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import {
  ArrowLeftRight, Banknote, Building2, CreditCard, Info, Landmark, Loader2, Pencil, Plus, ReceiptText, Undo2, Wallet,
} from 'lucide-react'
import { useState, type ComponentType, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { toast } from 'sonner'
import { ChartLegend, ChartTooltip, SERIES, axisProps, compactMoney, formatChartDate, gridProps } from '@/components/charts/chart-kit'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput, SectionCard } from '@/components/data/layout-blocks'
import { CardsSkeleton, EmptyState, ErrorState } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip as UiTooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatRelative } from '@/lib/format'
import { cashAccountTypeLabels, cashCategoryLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { cashApi, keys } from '@/services'
import type { CashAccount, CashAccountType, CashOverview, CashTransaction, CashTransactionCategory } from '@/types'
import { maskIban } from './components/balance'
import { CashAccountDialog, CashEntryDialog, CashTransferDialog } from './components/CashDialogs'
import { PaymentDetailSheet } from './components/PaymentDetailSheet'
import { usePeriodParams } from './components/period'
import { PeriodFilter } from './components/PeriodFilter'

const accountIcons: Record<CashAccountType, ComponentType<{ className?: string }>> = { Cash: Banknote, Bank: Landmark, PosTerminal: CreditCard }
const categoryOptions = (Object.keys(cashCategoryLabels) as CashTransactionCategory[]).map((c) => ({ value: c, label: cashCategoryLabels[c] }))

/** /finance/cash — kasa, banka ve POS hesapları; hareketler, gelir/gider fişi, virman, ters kayıt. */
export default function CashPage() {
  usePageTitle('Kasa & banka')
  const { can } = useAuth()
  const confirm = useConfirm()
  const list = useListParams()
  const accountId = list.getNumber('cashAccountId')
  const category = list.get('category') as CashTransactionCategory | undefined
  const period = usePeriodParams('ThisMonth')

  const [entryOpen, setEntryOpen] = useState(false)
  const [transferOpen, setTransferOpen] = useState(false)
  const [accountDialog, setAccountDialog] = useState<{ open: boolean; account: CashAccount | null }>({ open: false, account: null })
  const [paymentId, setPaymentId] = useState<number | null>(null)

  const overview = useQuery({ queryKey: [keys.cash, 'overview'], queryFn: cashApi.overview })
  const query = { page: list.page, pageSize: list.pageSize, search: list.search || undefined, cashAccountId: accountId, category, from: period.from, to: period.to }
  const transactions = useQuery({ queryKey: [keys.cash, 'transactions', query], queryFn: () => cashApi.transactions(query), placeholderData: keepPreviousData })

  const reverse = useMutation({
    mutationFn: (id: number) => cashApi.reverse(id),
    onSuccess: async (tx) => {
      toast.success('Fiş ters kayıtla geri alındı.', { description: `${tx.cashAccountName} güncel bakiye: ${formatMoney(tx.balanceAfter)}` })
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const canManage = can(P.CashManage)
  const canSeePayments = can(P.AccountsView, P.PaymentsManage)
  const canSeeSales = can(P.SalesView, P.PosUse)
  const accounts = overview.data?.accounts ?? []

  const askReverse = async (t: CashTransaction) => {
    const ok = await confirm({
      title: `${t.documentNo ?? 'Fiş'} geri alınsın mı?`,
      description: `${formatMoney(Math.abs(t.amount))} tutarındaki ${t.amount < 0 ? 'gider' : 'gelir'} fişi için ${t.cashAccountName} hesabına ters kayıt atılır. Orijinal kayıt silinmez; iki kayıt birlikte görünür.`,
      confirmText: 'Ters kaydet',
      destructive: true,
    })
    if (ok) reverse.mutate(t.id)
  }

  const columns: DataColumn<CashTransaction>[] = [
    { key: 'date', header: 'Tarih', cell: (t) => <span className="text-sm whitespace-nowrap tabular">{formatDateTime(t.date)}</span> },
    { key: 'account', header: 'Hesap', hideBelow: 'lg', cell: (t) => <span className="text-sm">{t.cashAccountName}</span> },
    {
      key: 'category',
      header: 'Kategori',
      cell: (t) => (
        <div className="leading-tight">
          <div className="text-sm">{cashCategoryLabels[t.category]}</div>
          {t.expenseCategory && <div className="text-xs text-muted-foreground">{t.expenseCategory}</div>}
        </div>
      ),
    },
    {
      key: 'description',
      header: 'Açıklama',
      hideBelow: 'md',
      cell: (t) => <span className="block max-w-72 truncate text-sm text-muted-foreground" title={t.description}>{t.description}</span>,
    },
    { key: 'doc', header: 'Belge no', hideBelow: 'xl', cell: (t) => <DocumentRef t={t} canSeeSales={canSeeSales} canSeePayments={canSeePayments} onPayment={setPaymentId} /> },
    { key: 'in', header: 'Giriş (+)', align: 'right', cell: (t) => (t.amount > 0 ? <span className="text-success tabular">+{formatMoney(t.amount)}</span> : <span className="text-muted-foreground">—</span>) },
    { key: 'out', header: 'Çıkış (−)', align: 'right', cell: (t) => (t.amount < 0 ? <span className="tabular">−{formatMoney(-t.amount)}</span> : <span className="text-muted-foreground">—</span>) },
    {
      key: 'balance',
      header: 'Hesap bakiyesi',
      align: 'right',
      hideBelow: 'md',
      cell: (t) => <span className={cn('font-medium tabular', t.balanceAfter < 0 && 'text-danger')}>{formatMoney(t.balanceAfter)}</span>,
    },
    ...(canManage
      ? [{
          key: 'actions',
          header: '',
          align: 'right' as const,
          cell: (t: CashTransaction) =>
            t.canReverse ? (
              <UiTooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="Ters kaydet" disabled={reverse.isPending} onClick={() => void askReverse(t)}>
                    {reverse.isPending && reverse.variables === t.id ? <Loader2 className="animate-spin" /> : <Undo2 />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Ters kaydet (geri al)</TooltipContent>
              </UiTooltip>
            ) : null,
        }]
      : []),
  ]

  return (
    <div className="space-y-6">
      <PageHeader
        title="Kasa & banka"
        description="Nakit kasa, banka ve POS hesaplarının bakiyeleri ve hareketleri. Tüm kayıtlar sistem içi muhasebe kaydıdır; gerçek bir banka işlemi yapılmaz."
        actions={
          canManage && (
            <>
              <Button variant="outline" onClick={() => setAccountDialog({ open: true, account: null })}>
                <Plus /> Hesap ekle
              </Button>
              <Button variant="outline" onClick={() => setTransferOpen(true)} disabled={accounts.filter((a) => a.isActive).length < 2}>
                <ArrowLeftRight /> Virman
              </Button>
              <Button onClick={() => setEntryOpen(true)} disabled={accounts.length === 0}>
                <ReceiptText /> Gelir / gider kaydı
              </Button>
            </>
          )
        }
      />

      {overview.isError && !overview.data ? (
        <SectionCard>
          <ErrorState message={errorMessage(overview.error)} onRetry={() => void overview.refetch()} />
        </SectionCard>
      ) : !overview.data ? (
        <>
          <CardsSkeleton count={4} />
          <Skeleton className="h-72 rounded-xl" />
        </>
      ) : (
        <>
          <AccountCards
            overview={overview.data}
            selectedId={accountId}
            onSelect={(id) => list.setFilter('cashAccountId', id === accountId ? null : id)}
            onEdit={canManage ? (a) => setAccountDialog({ open: true, account: a }) : undefined}
            onCreate={canManage ? () => setAccountDialog({ open: true, account: null }) : undefined}
          />
          <div className="grid gap-5 xl:grid-cols-3">
            <FlowChart overview={overview.data} className="xl:col-span-2" />
            <ExpensesCard overview={overview.data} />
          </div>
        </>
      )}

      <section>
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-semibold">Hareketler</h2>
            <p className="text-xs text-muted-foreground">
              {accountId ? `${accounts.find((a) => a.id === accountId)?.name ?? 'Seçili hesap'} · ` : ''}{period.label}
            </p>
          </div>
        </div>
        <div className="mb-4 flex gap-2.5 rounded-xl border bg-surface/60 px-4 py-3 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          <p>
            Kasa hareketleri kalıcıdır, silinmez. Elle girilen gelir/gider fişleri <span className="text-foreground">ters kayıtla</span> geri
            alınır; satış, tahsilat ve ödeme kaynaklı hareketler kendi belgelerinden (örn. tahsilat iptali) düzeltilir.
          </p>
        </div>
        <FilterBar>
          <SearchInput value={list.search} onChange={list.setSearch} placeholder="Açıklama veya belge no…" />
          <PeriodFilter period={period.period} customFrom={period.customFrom} customTo={period.customTo} onChange={period.setPeriod} />
          <SelectField
            className="sm:w-48"
            value={accountId ? String(accountId) : null}
            onChange={(v) => list.setFilter('cashAccountId', v)}
            emptyLabel="Tüm hesaplar"
            options={accounts.map((a) => ({ value: String(a.id), label: a.name }))}
          />
          <SelectField
            className="sm:w-44"
            value={category ?? null}
            onChange={(v) => list.setFilter('category', v)}
            emptyLabel="Tüm kategoriler"
            options={categoryOptions}
          />
        </FilterBar>
        <DataTable
          columns={columns}
          data={transactions.data?.items}
          getRowId={(t) => t.id}
          loading={transactions.isLoading || transactions.isFetching}
          error={transactions.error}
          onRetry={() => void transactions.refetch()}
          mobileCard={(t) => (
            <CashTransactionCard
              t={t}
              canReverse={canManage && t.canReverse}
              reversing={reverse.isPending && reverse.variables === t.id}
              onReverse={() => void askReverse(t)}
              doc={<DocumentRef t={t} canSeeSales={canSeeSales} canSeePayments={canSeePayments} onPayment={setPaymentId} />}
            />
          )}
          pagination={{
            page: list.page,
            pageSize: list.pageSize,
            total: transactions.data?.totalCount ?? 0,
            onPageChange: list.setPage,
            onPageSizeChange: list.setPageSize,
          }}
          empty={{
            icon: Wallet,
            title: list.search || accountId || category || period.period !== 'all' ? 'Bu filtreye uyan hareket bulunamadı.' : 'Henüz kasa hareketi yok.',
            description: period.period !== 'all' ? `Dönem: ${period.label}. Farklı bir dönem seçmeyi deneyin.` : undefined,
          }}
        />
      </section>

      <CashEntryDialog
        open={entryOpen}
        onOpenChange={setEntryOpen}
        accounts={accounts}
        expenseCategories={overview.data?.expenseCategories ?? []}
        defaultAccountId={accountId}
      />
      <CashTransferDialog open={transferOpen} onOpenChange={setTransferOpen} accounts={accounts} />
      <CashAccountDialog open={accountDialog.open} account={accountDialog.account} onOpenChange={(open) => setAccountDialog((s) => ({ ...s, open }))} />
      <PaymentDetailSheet paymentId={paymentId} onOpenChange={(open) => !open && setPaymentId(null)} />
    </div>
  )
}

function DocumentRef({ t, canSeeSales, canSeePayments, onPayment }: {
  t: CashTransaction; canSeeSales: boolean; canSeePayments: boolean; onPayment: (id: number) => void
}) {
  if (!t.documentNo) return <span className="text-muted-foreground">—</span>
  if (t.sourceType === 'Sale' && t.sourceId && canSeeSales) {
    return <Link to={`/sales/${t.sourceId}`} className="text-sm whitespace-nowrap hover:underline">{t.documentNo}</Link>
  }
  if (t.sourceType === 'Payment' && t.sourceId && canSeePayments) {
    return (
      <button type="button" className="text-sm whitespace-nowrap hover:underline" onClick={() => onPayment(t.sourceId!)}>
        {t.documentNo}
      </button>
    )
  }
  return <span className="text-sm whitespace-nowrap">{t.documentNo}</span>
}

function CashTransactionCard({ t, canReverse, reversing, onReverse, doc }: {
  t: CashTransaction; canReverse: boolean; reversing: boolean; onReverse: () => void; doc: ReactNode
}) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-medium">{cashCategoryLabels[t.category]}{t.expenseCategory && ` · ${t.expenseCategory}`}</div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">{t.cashAccountName} · {formatDateTime(t.date)}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={cn('font-medium tabular', t.amount > 0 && 'text-success')}>
            {t.amount > 0 ? '+' : '−'}{formatMoney(Math.abs(t.amount))}
          </div>
          <div className={cn('text-xs tabular text-muted-foreground', t.balanceAfter < 0 && 'text-danger')}>bakiye {formatMoney(t.balanceAfter)}</div>
        </div>
      </div>
      <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground">{t.description}</p>
      <div className="mt-2 flex items-center justify-between gap-3 text-xs">
        {doc}
        {canReverse && (
          <Button variant="outline" size="xs" disabled={reversing} onClick={onReverse}>
            {reversing ? <Loader2 className="animate-spin" /> : <Undo2 />} Ters kaydet
          </Button>
        )}
      </div>
    </div>
  )
}

function AccountCards({ overview, selectedId, onSelect, onEdit, onCreate }: {
  overview: CashOverview; selectedId?: number; onSelect: (id: number) => void; onEdit?: (a: CashAccount) => void; onCreate?: () => void
}) {
  if (overview.accounts.length === 0) {
    return (
      <SectionCard>
        <EmptyState
          icon={Building2}
          title="Henüz kasa veya banka hesabı yok."
          description="Tahsilat, ödeme ve POS satışlarının işlenebilmesi için en az bir hesap ekleyin."
          action={onCreate ? <Button size="sm" onClick={onCreate}><Plus /> Hesap ekle</Button> : undefined}
        />
      </SectionCard>
    )
  }
  const activeIn = overview.accounts.filter((a) => a.isActive).reduce((s, a) => s + a.todayIn, 0)
  const activeOut = overview.accounts.filter((a) => a.isActive).reduce((s, a) => s + a.todayOut, 0)
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div className="relative rounded-xl border bg-card p-4 shadow-soft before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:rounded-full before:bg-gold">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.8rem] font-medium text-muted-foreground">Toplam bakiye</span>
          <span className="flex size-7 items-center justify-center rounded-lg bg-surface text-muted-foreground"><Wallet className="size-3.5" /></span>
        </div>
        <div className={cn('mt-1.5 text-[1.45rem] leading-tight font-semibold tracking-tight tabular', overview.totalBalance < 0 && 'text-danger')}>
          {formatMoney(overview.totalBalance)}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          <span>Aktif hesaplar</span>
          <span className="tabular">Bugün <span className="text-success">+{formatMoney(activeIn, { whole: true })}</span> / −{formatMoney(activeOut, { whole: true })}</span>
        </div>
      </div>
      {overview.accounts.map((a) => {
        const Icon = accountIcons[a.type]
        const selected = a.id === selectedId
        return (
          <div
            key={a.id}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            onClick={() => onSelect(a.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onSelect(a.id)
              }
            }}
            className={cn(
              'group relative cursor-pointer rounded-xl border bg-card p-4 shadow-soft transition-shadow outline-none hover:shadow-lift focus-visible:ring-3 focus-visible:ring-ring/50',
              selected && 'border-foreground/40 ring-1 ring-foreground/15',
              !a.isActive && 'opacity-70',
            )}
            title="Hareketleri bu hesaba göre süz"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{a.name}</div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  {cashAccountTypeLabels[a.type]}
                  {!a.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {onEdit && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className="opacity-60 group-hover:opacity-100"
                    aria-label={`${a.name} hesabını düzenle`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onEdit(a)
                    }}
                  >
                    <Pencil />
                  </Button>
                )}
                <span className="flex size-7 items-center justify-center rounded-lg bg-surface text-muted-foreground"><Icon className="size-3.5" /></span>
              </div>
            </div>
            <div className={cn('mt-2 text-xl font-semibold tabular', a.balance < 0 && 'text-danger')}>{formatMoney(a.balance)}</div>
            {a.iban && <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">{maskIban(a.iban)}</div>}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="tabular">
                Bugün <span className={cn(a.todayIn > 0 && 'text-success')}>+{formatMoney(a.todayIn, { whole: true })}</span> / −{formatMoney(a.todayOut, { whole: true })}
              </span>
              <span title={a.lastTransactionAt ? formatDateTime(a.lastTransactionAt) : undefined}>
                {a.lastTransactionAt ? `Son hareket ${formatRelative(a.lastTransactionAt)}` : 'Hareket yok'}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function FlowChart({ overview, className }: { overview: CashOverview; className?: string }) {
  const totalIn = overview.last14Days.reduce((s, d) => s + d.in, 0)
  const totalOut = overview.last14Days.reduce((s, d) => s + d.out, 0)
  return (
    <SectionCard title="Son 14 gün giriş / çıkış" description="Tüm hesaplar · virmanlar hariç" className={className}>
      <ChartLegend
        className="mb-3"
        items={[
          { label: 'Giriş', color: SERIES.aqua, value: formatMoney(totalIn, { whole: true }) },
          { label: 'Çıkış', color: SERIES.gold, value: formatMoney(totalOut, { whole: true }) },
        ]}
      />
      {totalIn === 0 && totalOut === 0 ? (
        <EmptyState compact title="Son 14 günde hareket yok." />
      ) : (
        <div className="h-60">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={overview.last14Days} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barGap={2} barCategoryGap="24%">
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="date" {...axisProps} tickFormatter={(v) => formatChartDate(v)} minTickGap={12} />
              <YAxis {...axisProps} tickFormatter={compactMoney} width={52} />
              <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={<ChartTooltip labelFormatter={(l) => formatDate(l)} />} />
              <Bar dataKey="in" name="Giriş" fill={SERIES.aqua} radius={[3, 3, 0, 0]} maxBarSize={18} />
              <Bar dataKey="out" name="Çıkış" fill={SERIES.gold} radius={[3, 3, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </SectionCard>
  )
}

function ExpensesCard({ overview }: { overview: CashOverview }) {
  const rows = overview.expensesThisMonth
  const total = rows.reduce((s, r) => s + r.amount, 0)
  const max = Math.max(1, ...rows.map((r) => r.amount))
  return (
    <SectionCard title="Bu ayın giderleri" description={total > 0 ? `Toplam ${formatMoney(total, { whole: true })} · gider fişleri` : 'Gider fişleri'}>
      {rows.length === 0 ? (
        <EmptyState compact title="Bu ay gider kaydı yok." />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.category}>
              <div className="mb-1.5 flex items-center justify-between gap-3 text-sm">
                <span className="truncate">{r.category}</span>
                <span className="shrink-0 font-medium tabular">{formatMoney(r.amount, { whole: true })}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div className="h-full rounded-full" style={{ width: `${Math.max(3, (r.amount / max) * 100)}%`, background: SERIES.gold }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  )
}
