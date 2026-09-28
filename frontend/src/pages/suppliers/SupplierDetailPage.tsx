import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import {
  Banknote, Boxes, ClipboardList, CreditCard, FileClock, Mail, MoreHorizontal, PackagePlus, Pencil, Phone, ScrollText, ShoppingCart,
  Trash2, Wallet,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { DetailList, KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { SupplierPaymentDialog } from '@/components/finance/PaymentDialogs'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { paymentMethodLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { PurchaseOrdersTable } from '@/pages/purchasing/components/PurchaseOrdersTable'
import { QuickPurchaseDialog } from '@/pages/purchasing/components/QuickPurchaseDialog'
import { ReceiptSheet } from '@/pages/purchasing/components/ReceiptSheet'
import { keys, paymentsApi, purchasingApi, suppliersApi } from '@/services'
import type { PaymentListItem, ReceiptListItem, SupplierDetail } from '@/types'
import { SupplierFormDialog } from './components/SupplierFormDialog'
import { SupplierMaterialsTab } from './components/SupplierMaterialsTab'
import { SupplierStatementPrint, SupplierStatementTab, type StatementRange } from './components/SupplierStatement'

type TabKey = 'materials' | 'orders' | 'receipts' | 'statement' | 'payments'

export default function SupplierDetailPage() {
  const { id } = useParams()
  const supplierId = Number(id)
  const valid = Number.isFinite(supplierId) && supplierId > 0
  const query = useQuery({ queryKey: [keys.suppliers, supplierId], queryFn: () => suppliersApi.get(supplierId), enabled: valid })
  usePageTitle(query.data?.companyName ?? 'Tedarikçi')

  if (!valid || query.isError) {
    const notFound = !valid || (query.error instanceof ApiError && query.error.status === 404)
    return (
      <div>
        <PageHeader title="Tedarikçi" back={{ to: '/suppliers', label: 'Tedarikçiler' }} />
        <div className="rounded-xl border bg-card shadow-soft">
          {notFound ? (
            <EmptyState
              title="Tedarikçi bulunamadı."
              description="Kayıt silinmiş ya da bağlantı hatalı olabilir."
              action={<Button asChild size="sm" variant="outline"><Link to="/suppliers">Tedarikçilere dön</Link></Button>}
            />
          ) : (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          )}
        </div>
      </div>
    )
  }
  if (!query.data) return <PageSkeleton />
  return <SupplierView supplier={query.data} />
}

function SupplierView({ supplier }: { supplier: SupplierDetail }) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { can } = useAuth()
  const canManage = can(P.SuppliersManage)
  const canPay = can(P.PaymentsManage)
  const canOrder = can(P.PurchasingManage) && supplier.isActive
  const canViewPurchasing = can(P.PurchasingView)
  const canStatement = can(P.AccountsView)
  const canPayments = can(P.AccountsView, P.PaymentsManage)
  const showFinance = can(P.AccountsView, P.CostsView)

  const [searchParams, setSearchParams] = useSearchParams()
  const available: TabKey[] = [
    'materials',
    ...(canViewPurchasing ? (['orders', 'receipts'] as const) : []),
    ...(canStatement ? (['statement'] as const) : []),
    ...(canPayments ? (['payments'] as const) : []),
  ]
  const requested = searchParams.get('tab') as TabKey | null
  const tab: TabKey = requested && available.includes(requested) ? requested : 'materials'
  const setTab = (value: string) =>
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value === 'materials') next.delete('tab')
        else next.set('tab', value)
        return next
      },
      { replace: true },
    )

  const [editOpen, setEditOpen] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [quickOpen, setQuickOpen] = useState(false)
  const [receiptId, setReceiptId] = useState<number | null>(null)
  const [range, setRange] = useState<StatementRange>({ from: null, to: null })

  const remove = useMutation({
    mutationFn: () => suppliersApi.delete(supplier.id),
    onSuccess: async () => {
      toast.success(`${supplier.companyName} silindi.`)
      await invalidateBusinessData()
      navigate('/suppliers', { replace: true })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const onDelete = async () => {
    if (Math.abs(supplier.balance) > 0.004) {
      toast.error(`${supplier.companyName} silinemez.`, { description: `${formatMoney(Math.abs(supplier.balance))} açık cari bakiyesi var; önce bakiye kapanmalı.` })
      return
    }
    const ok = await confirm({
      title: `${supplier.companyName} silinsin mi?`,
      description: 'Tedarikçi listeden kaldırılır; geçmiş sipariş, alım ve ödeme kayıtları korunur. Bu işlem geri alınamaz.',
      confirmText: 'Sil',
      destructive: true,
    })
    if (ok) remove.mutate()
  }

  const balance = supplier.balance
  const balanceHint = balance > 0.004 ? 'Tedarikçiye borcumuz' : balance < -0.004 ? 'Fazla ödeme · tedarikçiden alacağımız' : 'Hesap kapalı'

  return (
    <>
      <div className={cn('space-y-4', tab === 'statement' && 'print:hidden')}>
        <PageHeader
          back={{ to: '/suppliers', label: 'Tedarikçiler' }}
          title={supplier.companyName}
          badge={supplier.isActive ? <StatusBadge tone="success">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>}
          description={[supplier.code, supplier.contactName, supplier.city].filter(Boolean).join(' · ')}
          actions={
            <>
              {canManage && <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil /> Düzenle</Button>}
              {canPay && <Button variant="outline" onClick={() => setPayOpen(true)}><Banknote /> Ödeme yap</Button>}
              {canOrder && (
                <Button asChild>
                  <Link to={`/purchasing?new=1&supplierId=${supplier.id}`}><ShoppingCart /> Yeni sipariş</Link>
                </Button>
              )}
              {(canOrder || canManage) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Diğer işlemler"><MoreHorizontal /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-52">
                    {canOrder && <DropdownMenuItem onSelect={() => setQuickOpen(true)}><PackagePlus /> Siparişsiz hızlı alım</DropdownMenuItem>}
                    {canViewPurchasing && (
                      <DropdownMenuItem asChild>
                        <Link to={`/purchasing/receipts?supplierId=${supplier.id}`}><FileClock /> Alış geçmişinde aç</Link>
                      </DropdownMenuItem>
                    )}
                    {canManage && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => void onDelete()} disabled={remove.isPending}>
                          <Trash2 /> Tedarikçiyi sil
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          }
        />

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {showFinance ? (
            <>
              <KpiCard label="Toplam alım" icon={Wallet} value={formatMoney(supplier.totalPurchases)} hint={`${formatNumber(supplier.receiptCount)} mal kabul · KDV dahil`} accent />
              <KpiCard label="Ödenen" icon={CreditCard} value={formatMoney(supplier.totalPaid)} hint="İptal edilmemiş ödemeler" />
              <KpiCard
                label="Güncel borç"
                icon={Banknote}
                value={<span className={cn(balance > 0.004 && 'text-danger', balance < -0.004 && 'text-success')}>{formatMoney(Math.abs(balance))}</span>}
                hint={balanceHint}
                onClick={canStatement ? () => setTab('statement') : undefined}
              />
            </>
          ) : (
            <>
              <KpiCard label="Mal kabul" icon={FileClock} value={formatNumber(supplier.receiptCount)} hint="Bu tedarikçiden yapılan alımlar" />
              <KpiCard label="Tedarik edilen malzeme" icon={Boxes} value={formatNumber(supplier.materials.length)} />
              <KpiCard label="Ödeme vadesi" icon={Banknote} value={`${supplier.paymentTermDays} gün`} />
            </>
          )}
          <KpiCard
            label="Açık sipariş"
            icon={ClipboardList}
            value={formatNumber(supplier.openOrderCount)}
            hint="Verilmiş, teslimatı tamamlanmamış"
            onClick={canViewPurchasing ? () => setTab('orders') : undefined}
          />
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <SectionCard title="Firma bilgileri" className="xl:order-2 xl:self-start">
            <DetailList
              columns={1}
              className="sm:grid-cols-2 xl:grid-cols-1"
              items={[
                { label: 'Yetkili', value: supplier.contactName ?? '—' },
                {
                  label: 'Telefon',
                  value: supplier.phone ? (
                    <a href={`tel:${supplier.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1.5 hover:underline"><Phone className="size-3.5 text-muted-foreground" />{supplier.phone}</a>
                  ) : '—',
                },
                {
                  label: 'E-posta',
                  value: supplier.email ? (
                    <a href={`mailto:${supplier.email}`} className="inline-flex items-center gap-1.5 break-all hover:underline"><Mail className="size-3.5 shrink-0 text-muted-foreground" />{supplier.email}</a>
                  ) : '—',
                },
                { label: 'Adres', value: [supplier.address, supplier.city].filter(Boolean).join(', ') || '—' },
                { label: 'Vergi dairesi / no', value: [supplier.taxOffice, supplier.taxNumber].filter(Boolean).join(' · ') || '—' },
                { label: 'Ödeme vadesi', value: `${supplier.paymentTermDays} gün` },
                { label: 'Not', value: <span className="whitespace-pre-wrap">{supplier.notes}</span>, hidden: !supplier.notes },
              ]}
            />
          </SectionCard>

          <Tabs value={tab} onValueChange={setTab} className="min-w-0 gap-3 xl:order-1">
            <TabsList className="w-full justify-start overflow-x-auto no-scrollbar sm:w-fit">
              <TabsTrigger value="materials" className="flex-none px-3"><Boxes /> Malzemeler</TabsTrigger>
              {canViewPurchasing && <TabsTrigger value="orders" className="flex-none px-3"><ClipboardList /> Siparişler</TabsTrigger>}
              {canViewPurchasing && <TabsTrigger value="receipts" className="flex-none px-3"><FileClock /> Mal kabuller</TabsTrigger>}
              {canStatement && <TabsTrigger value="statement" className="flex-none px-3"><ScrollText /> Ekstre</TabsTrigger>}
              {canPayments && <TabsTrigger value="payments" className="flex-none px-3"><Banknote /> Ödemeler</TabsTrigger>}
            </TabsList>
            <TabsContent value="materials"><SupplierMaterialsTab supplier={supplier} /></TabsContent>
            {canViewPurchasing && <TabsContent value="orders"><OrdersTab supplier={supplier} canOrder={canOrder} /></TabsContent>}
            {canViewPurchasing && <TabsContent value="receipts"><ReceiptsTab supplier={supplier} onOpen={setReceiptId} /></TabsContent>}
            {canStatement && (
              <TabsContent value="statement">
                <SupplierStatementTab supplier={supplier} range={range} onRangeChange={setRange} onOpenReceipt={setReceiptId} />
              </TabsContent>
            )}
            {canPayments && <TabsContent value="payments"><PaymentsTab supplier={supplier} canPay={canPay} onPay={() => setPayOpen(true)} /></TabsContent>}
          </Tabs>
        </div>
      </div>

      {tab === 'statement' && canStatement && <SupplierStatementPrint supplier={supplier} range={range} />}

      {canManage && <SupplierFormDialog open={editOpen} onOpenChange={setEditOpen} supplier={supplier} />}
      {canPay && (
        <SupplierPaymentDialog
          open={payOpen}
          onOpenChange={setPayOpen}
          supplierId={supplier.id}
          supplierName={supplier.companyName}
          defaultAmount={balance > 0 ? balance : undefined}
        />
      )}
      {canOrder && (
        <QuickPurchaseDialog
          open={quickOpen}
          onOpenChange={setQuickOpen}
          initialSupplierId={supplier.id}
          initialSupplierName={supplier.companyName}
          onDone={(r) => setReceiptId(r.id)}
        />
      )}
      <ReceiptSheet receiptId={receiptId} onOpenChange={(o) => !o && setReceiptId(null)} />
    </>
  )
}

function OrdersTab({ supplier, canOrder }: { supplier: SupplierDetail; canOrder: boolean }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const query = { supplierId: supplier.id, page, pageSize }
  const orders = useQuery({ queryKey: [keys.purchasing, 'orders', query], queryFn: () => purchasingApi.orders(query), placeholderData: keepPreviousData })
  return (
    <PurchaseOrdersTable
      hideSupplier
      data={orders.data?.items}
      loading={orders.isLoading || orders.isFetching}
      error={orders.error}
      onRetry={() => void orders.refetch()}
      pagination={{ page, pageSize, total: orders.data?.totalCount ?? 0, onPageChange: setPage, onPageSizeChange: (s) => { setPageSize(s); setPage(1) } }}
      empty={{
        title: 'Bu tedarikçiye verilmiş sipariş yok.',
        description: 'Sipariş verdiğinizde teslimat durumu burada izlenir.',
        action: canOrder ? <Button asChild size="sm"><Link to={`/purchasing?new=1&supplierId=${supplier.id}`}><ShoppingCart /> Yeni sipariş</Link></Button> : undefined,
      }}
    />
  )
}

function ReceiptsTab({ supplier, onOpen }: { supplier: SupplierDetail; onOpen: (id: number) => void }) {
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const query = { supplierId: supplier.id, page, pageSize }
  const receipts = useQuery({ queryKey: [keys.purchasing, 'receipts', query], queryFn: () => purchasingApi.receipts(query), placeholderData: keepPreviousData })
  const columns: DataColumn<ReceiptListItem>[] = [
    { key: 'no', header: 'Kabul no', mobile: 'title', cell: (r) => <span className="font-medium tabular">{r.receiptNo}</span> },
    { key: 'date', header: 'Tarih', cell: (r) => <span className="tabular">{formatDate(r.receiptDate)}</span> },
    { key: 'order', header: 'Sipariş', hideBelow: 'lg', label: 'Sipariş', cell: (r) => r.orderNo ?? <span className="text-muted-foreground">Siparişsiz</span> },
    { key: 'invoice', header: 'Fatura no', hideBelow: 'md', label: 'Fatura', cell: (r) => r.supplierInvoiceNo ?? <span className="text-muted-foreground">—</span> },
    {
      key: 'materials',
      header: 'Malzemeler',
      mobile: 'subtitle',
      cell: (r) => <span className="block max-w-72 truncate" title={r.materials}>{r.materials}</span>,
    },
    ...(showCost
      ? [{ key: 'total', header: 'Tutar', align: 'right' as const, mobile: 'value' as const, cell: (r: ReceiptListItem) => <span className="font-medium tabular">{formatMoney(r.grandTotal)}</span> }]
      : []),
    { key: 'due', header: 'Vade', hideBelow: 'md', cell: (r) => <span className="tabular">{formatDate(r.dueDate)}</span> },
  ]
  return (
    <DataTable
      columns={columns}
      data={receipts.data?.items}
      getRowId={(r) => r.id}
      loading={receipts.isLoading || receipts.isFetching}
      error={receipts.error}
      onRetry={() => void receipts.refetch()}
      onRowClick={(r) => onOpen(r.id)}
      pagination={{ page, pageSize, total: receipts.data?.totalCount ?? 0, onPageChange: setPage, onPageSizeChange: (s) => { setPageSize(s); setPage(1) } }}
      empty={{ icon: FileClock, title: 'Bu tedarikçiden mal kabul yapılmadı.' }}
    />
  )
}

function PaymentsTab({ supplier, canPay, onPay }: { supplier: SupplierDetail; canPay: boolean; onPay: () => void }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const query = { supplierId: supplier.id, direction: 'Outgoing' as const, includeCancelled: true, page, pageSize }
  const payments = useQuery({ queryKey: [keys.payments, query], queryFn: () => paymentsApi.list(query), placeholderData: keepPreviousData })
  const columns: DataColumn<PaymentListItem>[] = [
    {
      key: 'no',
      header: 'Ödeme no',
      mobile: 'title',
      cell: (p) => <span className={cn('font-medium tabular', p.isCancelled && 'text-muted-foreground line-through')}>{p.paymentNo}</span>,
    },
    { key: 'date', header: 'Tarih', cell: (p) => <span className="tabular">{formatDateTime(p.paymentDate)}</span> },
    { key: 'method', header: 'Yöntem', cell: (p) => paymentMethodLabels[p.method] },
    { key: 'account', header: 'Hesap', hideBelow: 'lg', cell: (p) => p.cashAccountName ?? <span className="text-muted-foreground">—</span> },
    {
      key: 'desc',
      header: 'Açıklama',
      hideBelow: 'xl',
      mobile: 'subtitle',
      cell: (p) => <span className="block max-w-72 truncate" title={p.description ?? undefined}>{p.description ?? '—'}</span>,
    },
    {
      key: 'amount',
      header: 'Tutar',
      align: 'right',
      mobile: 'value',
      cell: (p) => <span className={cn('font-medium tabular', p.isCancelled && 'text-muted-foreground line-through')}>{formatMoney(p.amount)}</span>,
    },
    {
      key: 'status',
      header: 'Durum',
      cell: (p) => (p.isCancelled ? <StatusBadge tone="muted">İptal edildi</StatusBadge> : <StatusBadge tone="success">Geçerli</StatusBadge>),
    },
  ]
  return (
    <DataTable
      columns={columns}
      data={payments.data?.items}
      getRowId={(p) => p.id}
      loading={payments.isLoading || payments.isFetching}
      error={payments.error}
      onRetry={() => void payments.refetch()}
      pagination={{ page, pageSize, total: payments.data?.totalCount ?? 0, onPageChange: setPage, onPageSizeChange: (s) => { setPageSize(s); setPage(1) } }}
      empty={{
        icon: Banknote,
        title: 'Bu tedarikçiye ödeme kaydı yok.',
        description: 'Ödemeler kasa/banka hesabından düşülür ve tedarikçi borcunu azaltır.',
        action: canPay ? <Button size="sm" onClick={onPay}><Banknote /> Ödeme yap</Button> : undefined,
      }}
    />
  )
}
