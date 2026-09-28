import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Banknote, MoreHorizontal, Pencil, Plus, ShoppingCart, Trash2, Truck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { SelectField } from '@/components/forms/fields'
import { useConfirm } from '@/components/forms/confirm'
import { SupplierPaymentDialog } from '@/components/finance/PaymentDialogs'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber, formatRelative } from '@/lib/format'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { keys, suppliersApi } from '@/services'
import type { SupplierDetail, SupplierListItem } from '@/types'
import { BalanceAmount, BalanceLegend } from './components/BalanceAmount'
import { SupplierFormDialog } from './components/SupplierFormDialog'

/** Sunucu en çok 200 kayıt döndürür; şehir ve "borcumuz olanlar" filtreleri sunucuda olmadığı için bu kümede uygulanır. */
const CLIENT_FILTER_LIMIT = 200

export default function SuppliersPage() {
  usePageTitle('Tedarikçiler')
  const navigate = useNavigate()
  const { can } = useAuth()
  const confirm = useConfirm()
  const canManage = can(P.SuppliersManage)
  const canPay = can(P.PaymentsManage)
  const canOrder = can(P.PurchasingManage)
  const showFinance = can(P.AccountsView, P.CostsView)
  const list = useListParams({ sortBy: 'name' })
  const active = list.get('active')
  const city = list.get('city')
  const debtOnly = list.get('debt') === 'true'
  const clientMode = !!city || debtOnly

  const queryClient = useQueryClient()
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<SupplierDetail | null>(null)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [paymentTarget, setPaymentTarget] = useState<SupplierListItem | null>(null)

  const isActive = active === undefined ? undefined : active === 'true'
  const sortBy = list.sortBy === 'name' ? undefined : list.sortBy
  const query = clientMode
    ? { search: list.query.search, sortBy, desc: list.desc, isActive, page: 1, pageSize: CLIENT_FILTER_LIMIT }
    : { ...list.query, sortBy, isActive }
  const suppliers = useQuery({ queryKey: [keys.suppliers, 'list', query], queryFn: () => suppliersApi.list(query), placeholderData: keepPreviousData })
  const cityOptions = useQuery({
    queryKey: [keys.suppliers, 'list', 'cities'],
    queryFn: () => suppliersApi.list({ page: 1, pageSize: CLIENT_FILTER_LIMIT }),
    staleTime: 5 * 60_000,
    select: (r) => [...new Set(r.items.map((s) => s.city?.trim()).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, 'tr')),
  })

  const rows = useMemo(() => {
    const items = suppliers.data?.items
    if (!items || !clientMode) return items
    const filtered = items.filter((s) => (!city || s.city?.trim() === city) && (!debtOnly || s.balance > 0))
    return filtered.slice((list.page - 1) * list.pageSize, list.page * list.pageSize)
  }, [suppliers.data, clientMode, city, debtOnly, list.page, list.pageSize])
  const total = clientMode
    ? (suppliers.data?.items ?? []).filter((s) => (!city || s.city?.trim() === city) && (!debtOnly || s.balance > 0)).length
    : suppliers.data?.totalCount ?? 0
  const truncated = clientMode && (suppliers.data?.totalCount ?? 0) > CLIENT_FILTER_LIMIT

  const remove = useMutation({
    mutationFn: (id: number) => suppliersApi.delete(id),
    onSuccess: async () => {
      toast.success('Tedarikçi silindi.')
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }
  const openEdit = async (id: number) => {
    try {
      // Listede adres/vergi/not alanları yok; düzenleme için tam kayıt alınır.
      const detail = await queryClient.fetchQuery({ queryKey: [keys.suppliers, id], queryFn: () => suppliersApi.get(id) })
      setEditing(detail)
      setFormOpen(true)
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const onDelete = async (s: SupplierListItem) => {
    if (Math.abs(s.balance) > 0.004) {
      toast.error(`${s.companyName} silinemez.`, { description: `${formatMoney(Math.abs(s.balance))} açık cari bakiyesi var; önce bakiye kapanmalı.` })
      return
    }
    const ok = await confirm({
      title: `${s.companyName} silinsin mi?`,
      description: 'Tedarikçi listeden kaldırılır; geçmiş sipariş, alım ve ödeme kayıtları korunur. Bu işlem geri alınamaz.',
      confirmText: 'Sil',
      destructive: true,
    })
    if (ok) remove.mutate(s.id)
  }

  const columns: DataColumn<SupplierListItem>[] = [
    { key: 'code', header: 'Kod', hideBelow: 'lg', mobile: 'hidden', cell: (s) => <span className="text-muted-foreground tabular">{s.code}</span> },
    {
      key: 'company',
      header: 'Firma',
      sortKey: 'name',
      mobile: 'title',
      cell: (s) => (
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{s.companyName}</span>
          {!s.isActive && <StatusBadge tone="muted" dot={false} className="h-5 px-1.5 text-[11px]">Pasif</StatusBadge>}
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Yetkili',
      hideBelow: 'xl',
      mobile: 'subtitle',
      cell: (s) => (s.contactName ? <span className="truncate">{s.contactName}</span> : <span className="text-muted-foreground">—</span>),
    },
    {
      key: 'phone',
      header: 'Telefon',
      hideBelow: 'md',
      cell: (s) =>
        s.phone ? (
          <a href={`tel:${s.phone.replace(/\s/g, '')}`} className="whitespace-nowrap tabular hover:underline" onClick={(e) => e.stopPropagation()}>{s.phone}</a>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    { key: 'city', header: 'Şehir', hideBelow: 'lg', cell: (s) => s.city ?? <span className="text-muted-foreground">—</span> },
    {
      key: 'materials',
      header: 'Malzeme',
      label: 'Tedarik ettiği',
      align: 'right',
      hideBelow: 'xl',
      cell: (s) => <span className="tabular" title="Bu tedarikçiden alınmış farklı malzeme sayısı">{formatNumber(s.materialCount)}</span>,
    },
    ...(showFinance
      ? [
          {
            key: 'purchases',
            header: 'Toplam alım',
            sortKey: 'purchases',
            align: 'right' as const,
            hideBelow: 'lg' as const,
            cell: (s: SupplierListItem) => <BalanceAmount value={s.totalPurchases} neutral />,
          },
          {
            key: 'balance',
            header: 'Bakiye',
            sortKey: 'balance',
            align: 'right' as const,
            mobile: 'value' as const,
            cell: (s: SupplierListItem) => <BalanceAmount value={s.balance} withCaption />,
          },
        ]
      : []),
    {
      key: 'last',
      header: 'Son alım',
      hideBelow: 'lg',
      cell: (s) =>
        s.lastPurchaseAt ? (
          <span className="whitespace-nowrap tabular" title={formatRelative(s.lastPurchaseAt)}>{formatDate(s.lastPurchaseAt)}</span>
        ) : (
          <span className="text-muted-foreground">Alım yok</span>
        ),
    },
    ...(canManage || canPay || canOrder
      ? [{
          key: 'actions',
          header: '',
          align: 'right' as const,
          mobile: 'hidden' as const,
          className: 'w-12',
          cell: (s: SupplierListItem) => (
            <RowActions
              supplier={s}
              canManage={canManage}
              canPay={canPay}
              canOrder={canOrder}
              onEdit={() => void openEdit(s.id)}
              onPay={() => { setPaymentTarget(s); setPaymentOpen(true) }}
              onOrder={() => navigate(`/purchasing?new=1&supplierId=${s.id}`)}
              onDelete={() => void onDelete(s)}
            />
          ),
        }]
      : []),
  ]

  const filtered = !!(list.search || city || debtOnly || active)

  return (
    <div>
      <PageHeader
        title="Tedarikçiler"
        description="Hammadde ve ambalaj aldığınız firmalar; alım geçmişi, cari bakiye ve ödemeler."
        actions={
          canManage && (
            <Button onClick={openCreate}>
              <Plus /> Yeni tedarikçi
            </Button>
          )
        }
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Firma, yetkili, telefon veya kod…" />
        <SelectField
          className="sm:w-44"
          value={city ?? null}
          onChange={(v) => list.setFilter('city', v)}
          emptyLabel="Tüm şehirler"
          options={(cityOptions.data ?? []).map((c) => ({ value: c, label: c }))}
        />
        <SelectField
          className="sm:w-40"
          value={active ?? null}
          onChange={(v) => list.setFilter('active', v)}
          emptyLabel="Aktif + pasif"
          options={[
            { value: 'true', label: 'Yalnız aktif' },
            { value: 'false', label: 'Yalnız pasif' },
          ]}
        />
        {showFinance && (
          <div className="flex h-9 items-center gap-2 px-1">
            <Switch id="debtOnly" checked={debtOnly} onCheckedChange={(v) => list.setFilter('debt', v || null)} />
            <Label htmlFor="debtOnly" className="text-sm font-normal">Borcumuz olanlar</Label>
          </div>
        )}
      </FilterBar>
      {showFinance && <BalanceLegend className="-mt-1 mb-3" />}
      {truncated && (
        <p className="mb-3 text-xs text-warning">
          Şehir / borç filtresi ilk {CLIENT_FILTER_LIMIT} tedarikçi üzerinde uygulandı. Aramayı daraltarak tüm sonuçları görebilirsiniz.
        </p>
      )}

      <DataTable
        columns={columns}
        data={rows}
        getRowId={(s) => s.id}
        loading={suppliers.isLoading || suppliers.isFetching}
        error={suppliers.error}
        onRetry={() => void suppliers.refetch()}
        onRowClick={(s) => navigate(`/suppliers/${s.id}`)}
        // Sunucu firma adına göre yalnızca A→Z sıralar; ters yön yalnız bakiye ve toplam alımda anlamlı.
        sort={{ sortBy: list.sortBy, desc: list.desc, onSortChange: (key, d) => list.setSort(key, key === 'name' ? false : d) }}
        rowClassName={(s) => (!s.isActive ? 'opacity-70' : undefined)}
        pagination={{ page: list.page, pageSize: list.pageSize, total, onPageChange: list.setPage, onPageSizeChange: list.setPageSize }}
        empty={{
          icon: Truck,
          title: filtered ? 'Filtreye uyan tedarikçi bulunamadı.' : 'Henüz tedarikçi eklenmemiş.',
          description: filtered ? 'Filtreleri değiştirerek tekrar deneyin.' : 'Esans, alkol, şişe, kutu gibi malzemeleri aldığınız firmaları ekleyin.',
          action: canManage && !filtered ? <Button size="sm" onClick={openCreate}><Plus /> Yeni tedarikçi</Button> : undefined,
        }}
      />

      {canManage && <SupplierFormDialog open={formOpen} onOpenChange={setFormOpen} supplier={editing} />}
      {canPay && (
        <SupplierPaymentDialog
          open={paymentOpen}
          onOpenChange={setPaymentOpen}
          supplierId={paymentTarget?.id}
          supplierName={paymentTarget?.companyName}
          defaultAmount={paymentTarget && paymentTarget.balance > 0 ? paymentTarget.balance : undefined}
        />
      )}
    </div>
  )
}

function RowActions({ supplier, canManage, canPay, canOrder, onEdit, onPay, onOrder, onDelete }: {
  supplier: SupplierListItem; canManage: boolean; canPay: boolean; canOrder: boolean
  onEdit: () => void; onPay: () => void; onOrder: () => void; onDelete: () => void
}) {
  return (
    <div onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`${supplier.companyName} işlemleri`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {canPay && <DropdownMenuItem onSelect={onPay}><Banknote /> Ödeme yap</DropdownMenuItem>}
          {canOrder && supplier.isActive && <DropdownMenuItem onSelect={onOrder}><ShoppingCart /> Yeni sipariş</DropdownMenuItem>}
          {canManage && <DropdownMenuItem onSelect={onEdit}><Pencil /> Düzenle</DropdownMenuItem>}
          {canManage && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}><Trash2 /> Sil</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
