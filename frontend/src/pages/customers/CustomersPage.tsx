import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { Building2, HandCoins, MoreHorizontal, Pencil, Plus, ShoppingCart, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { CollectionDialog } from '@/components/finance/PaymentDialogs'
import { useConfirm } from '@/components/forms/confirm'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber, formatRelative } from '@/lib/format'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { customersApi, keys } from '@/services'
import type { CustomerDetail, CustomerListItem, CustomerType } from '@/types'
import { BalanceAmount } from '../finance/components/BalanceAmount'
import { CustomerFormDialog } from './components/CustomerFormDialog'
import { SegmentBadge } from './components/SegmentBadge'

/** /customers/retail ve /customers/wholesale — müşteri listesi. */
export default function CustomersPage({ type }: { type: CustomerType }) {
  const wholesale = type === 'Wholesale'
  const title = wholesale ? 'Toptan müşteriler' : 'Perakende müşteriler'
  usePageTitle(title)
  const navigate = useNavigate()
  const { can } = useAuth()
  const confirm = useConfirm()
  const list = useListParams({ sortBy: 'name' })
  const balance = list.get('balance') as 'debt' | 'overdue' | undefined
  const active = list.get('active')

  const [form, setForm] = useState<{ open: boolean; customer: CustomerDetail | null }>({ open: false, customer: null })
  const [collect, setCollect] = useState<CustomerListItem | null>(null)

  const query = {
    ...list.query,
    type,
    withBalanceOnly: balance === 'debt' || undefined,
    overdueOnly: balance === 'overdue' || undefined,
    isActive: active === undefined ? undefined : active === 'true',
  }
  const customers = useQuery({ queryKey: [keys.customers, query], queryFn: () => customersApi.list(query), placeholderData: keepPreviousData })

  const openEdit = async (c: CustomerListItem) => {
    try {
      const detail = await customersApi.get(c.id)
      setForm({ open: true, customer: detail })
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const remove = useMutation({
    mutationFn: (c: CustomerListItem) => customersApi.delete(c.id),
    onSuccess: async (_, c) => {
      toast.success(`${c.displayName} silindi.`)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const askDelete = async (c: CustomerListItem) => {
    const ok = await confirm({
      title: `${c.displayName} silinsin mi?`,
      description:
        'Müşteri listelerden kaldırılır; geçmiş satış ve cari kayıtları raporlarda korunur. Cari bakiyesi ya da açık siparişi olan müşteri silinemez.',
      confirmText: 'Sil',
      destructive: true,
    })
    if (ok) remove.mutate(c)
  }

  const canManage = can(P.CustomersManage)
  const canCollect = can(P.PaymentsManage)
  const canOrder = wholesale && can(P.WholesaleManage)
  const hasActions = canManage || canCollect || canOrder

  const columns: DataColumn<CustomerListItem>[] = [
    {
      key: 'name',
      header: wholesale ? 'Firma' : 'Müşteri',
      sortKey: 'name',
      mobile: 'title',
      cell: (c) => (
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{c.displayName}</span>
            {!c.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="md:hidden">{c.code} ·</span>
            <SegmentBadge segment={c.segment} />
            {c.email && <span className="hidden truncate lg:inline">{c.email}</span>}
          </div>
        </div>
      ),
    },
    { key: 'code', header: 'Kod', sortKey: 'code', hideBelow: 'md', mobile: 'hidden', cell: (c) => <span className="text-sm text-muted-foreground tabular">{c.code}</span> },
    { key: 'phone', header: 'Telefon', hideBelow: 'lg', mobile: 'subtitle', cell: (c) => <span className="text-sm whitespace-nowrap">{c.phone ?? '—'}</span> },
    { key: 'city', header: 'Şehir', hideBelow: 'lg', cell: (c) => <span className="text-sm">{c.city ?? '—'}</span> },
    ...(wholesale
      ? [{
          key: 'terms',
          header: 'Fiyat listesi · vade',
          hideBelow: 'xl' as const,
          label: 'Koşullar',
          cell: (c: CustomerListItem) => (
            <div className="text-sm leading-tight">
              <div className={c.priceListName ? undefined : 'text-muted-foreground'}>{c.priceListName ?? 'Varsayılan liste'}</div>
              <div className="text-xs text-muted-foreground">{c.paymentTermDays > 0 ? `${c.paymentTermDays} gün vade` : 'Peşin'}</div>
            </div>
          ),
        }]
      : []),
    {
      key: 'lastPurchase',
      header: 'Son alışveriş',
      sortKey: 'lastPurchase',
      hideBelow: 'md',
      label: 'Son alışveriş',
      cell: (c) =>
        c.lastPurchaseAt ? (
          <div className="text-sm leading-tight" title={formatDate(c.lastPurchaseAt)}>
            <div>{formatRelative(c.lastPurchaseAt)}</div>
            <div className="text-xs text-muted-foreground">{formatNumber(c.orderCount)} {wholesale ? 'belge' : 'alışveriş'}</div>
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">Alışveriş yok</span>
        ),
    },
    {
      key: 'revenue',
      header: 'Toplam ciro',
      sortKey: 'revenue',
      align: 'right',
      label: 'Ciro',
      cell: (c) => <span className="tabular">{formatMoney(c.totalRevenue, { whole: true })}</span>,
    },
    {
      key: 'balance',
      header: 'Bakiye',
      sortKey: 'balance',
      align: 'right',
      mobile: 'value',
      cell: (c) => (
        <div className="flex flex-col items-end">
          <BalanceAmount type="Customer" balance={c.balance} overdue={c.overdueAmount} />
          {c.overdueAmount > 0 && <span className="text-[11px] text-danger tabular">{formatMoney(c.overdueAmount, { whole: true })} gecikmiş</span>}
        </div>
      ),
    },
    ...(hasActions
      ? [{
          key: 'actions',
          header: '',
          align: 'right' as const,
          mobile: 'hidden' as const,
          className: 'w-12',
          cell: (c: CustomerListItem) => (
            <div onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`${c.displayName} için işlemler`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {canCollect && (
                    <DropdownMenuItem onSelect={() => setCollect(c)}>
                      <HandCoins /> Tahsilat al
                    </DropdownMenuItem>
                  )}
                  {canOrder && (
                    <DropdownMenuItem onSelect={() => navigate(`/orders/new?customerId=${c.id}`)}>
                      <ShoppingCart /> Yeni sipariş
                    </DropdownMenuItem>
                  )}
                  {canManage && (
                    <>
                      <DropdownMenuItem onSelect={() => void openEdit(c)}>
                        <Pencil /> Düzenle
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => void askDelete(c)}>
                        <Trash2 /> Sil
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ),
        }]
      : []),
  ]

  const newButton = canManage && (
    <Button onClick={() => setForm({ open: true, customer: null })}>
      <Plus /> {wholesale ? 'Yeni toptan müşteri' : 'Yeni müşteri'}
    </Button>
  )
  const filtered = !!(list.search || balance || active)

  return (
    <div>
      <PageHeader
        title={title}
        description={
          wholesale
            ? 'Bayi ve firma müşterileri. Bakiye, müşterinin bize olan borcudur (alacağımız); kırmızı tutarların vadesi geçmiştir.'
            : 'Mağaza müşterileri. Bakiye, müşterinin açık hesap borcudur (alacağımız); eksi bakiye müşterinin avansıdır.'
        }
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to={wholesale ? '/customers/retail' : '/customers/wholesale'}>
                {wholesale ? <Users /> : <Building2 />} {wholesale ? 'Perakende' : 'Toptan'}
              </Link>
            </Button>
            {newButton}
          </>
        }
      />

      <FilterBar>
        <SearchInput
          value={list.search}
          onChange={list.setSearch}
          placeholder={wholesale ? 'Firma, yetkili, telefon, kod, vergi no…' : 'Ad, telefon, e-posta veya kod…'}
        />
        <SelectField
          className="sm:w-48"
          value={balance ?? null}
          onChange={(v) => list.setFilter('balance', v)}
          emptyLabel="Tüm bakiyeler"
          options={[
            { value: 'debt', label: 'Bakiyesi olanlar' },
            { value: 'overdue', label: 'Vadesi geçmiş' },
          ]}
        />
        <SelectField
          className="sm:w-36"
          value={active ?? null}
          onChange={(v) => list.setFilter('active', v)}
          emptyLabel="Aktif + pasif"
          options={[
            { value: 'true', label: 'Aktif' },
            { value: 'false', label: 'Pasif' },
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={customers.data?.items}
        getRowId={(c) => c.id}
        loading={customers.isLoading || customers.isFetching}
        error={customers.error}
        onRetry={() => void customers.refetch()}
        onRowClick={(c) => navigate(`/customers/${c.id}`)}
        sort={{ sortBy: list.sortBy, desc: list.desc, onSortChange: list.setSort }}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: customers.data?.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: wholesale ? Building2 : Users,
          title: filtered ? 'Filtreye uyan müşteri bulunamadı.' : wholesale ? 'Henüz toptan müşteri yok.' : 'Henüz perakende müşteri yok.',
          description: filtered
            ? 'Arama metnini ya da filtreleri değiştirmeyi deneyin.'
            : wholesale
              ? 'Firma müşterisi ekleyin; fiyat listesi ve vade koşulları siparişlerde otomatik uygulanır.'
              : 'POS’tan satış yaparken de müşteri ekleyebilirsiniz.',
          action: !filtered && newButton ? (
            <Button size="sm" onClick={() => setForm({ open: true, customer: null })}>
              <Plus /> {wholesale ? 'Yeni toptan müşteri' : 'Yeni müşteri'}
            </Button>
          ) : undefined,
        }}
      />

      <CustomerFormDialog
        open={form.open}
        onOpenChange={(open) => setForm((s) => ({ ...s, open }))}
        type={type}
        customer={form.customer}
        onSaved={(c) => {
          if (!form.customer) navigate(`/customers/${c.id}`)
        }}
      />
      <CollectionDialog
        open={!!collect}
        onOpenChange={(open) => !open && setCollect(null)}
        customerId={collect?.id}
        customerName={collect?.displayName}
      />
    </div>
  )
}
