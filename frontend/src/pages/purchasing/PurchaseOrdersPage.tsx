import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FileClock, Lightbulb, ListChecks, PackagePlus, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { SupplierPicker } from '@/components/forms/EntityPicker'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { purchaseStatusLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { keys, purchasingApi, suppliersApi } from '@/services'
import type { PurchaseOrderStatus } from '@/types'
import { PurchaseOrderDialog } from './components/PurchaseOrderDialog'
import { PurchaseOrdersTable } from './components/PurchaseOrdersTable'
import { SuggestionsPanel } from './components/SuggestionsPanel'

type Tab = 'orders' | 'suggestions'

/**
 * Satın alma: siparişler + satın alma önerileri.
 * URL sözleşmesi: ?new=1[&materialId=][&supplierId=] → yeni sipariş diyaloğu (ön dolu); ?tab=suggestions → öneriler sekmesi.
 */
export default function PurchaseOrdersPage() {
  usePageTitle('Satın alma')
  const navigate = useNavigate()
  const { can } = useAuth()
  const canManage = can(P.PurchasingManage)
  const [searchParams, setSearchParams] = useSearchParams()
  const list = useListParams()
  const tab: Tab = list.get('tab') === 'suggestions' ? 'suggestions' : 'orders'
  const status = list.get('status') as PurchaseOrderStatus | undefined
  const supplierId = list.getNumber('supplierId')
  const openOnly = list.get('openOnly') === 'true'
  const [dialog, setDialog] = useState<{ open: boolean; supplierId?: number; materialId?: number }>({ open: false })
  const location = useLocation()
  const [consumed, setConsumed] = useState<string | null>(null)
  const newRequested = searchParams.get('new') === '1'

  // Bağlantı sözleşmesi: ?new=1 geldiğinde parametreleri oku ve diyaloğu aç (render sırasında, bir kez)…
  if (newRequested && consumed !== location.key) {
    setConsumed(location.key)
    if (canManage) {
      setDialog({
        open: true,
        supplierId: Number(searchParams.get('supplierId')) || undefined,
        materialId: Number(searchParams.get('materialId')) || undefined,
      })
    }
  }

  // …sonra parametreleri URL'den temizle.
  useEffect(() => {
    if (!newRequested) return
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('new')
        next.delete('supplierId')
        next.delete('materialId')
        return next
      },
      { replace: true },
    )
  }, [newRequested, setSearchParams])

  const query = { ...list.query, status, supplierId, openOnly: openOnly || undefined }
  const orders = useQuery({
    queryKey: [keys.purchasing, 'orders', query],
    queryFn: () => purchasingApi.orders(query),
    placeholderData: keepPreviousData,
    enabled: tab === 'orders',
  })
  const suggestions = useQuery({ queryKey: [keys.purchasing, 'suggestions'], queryFn: purchasingApi.suggestions, staleTime: 60_000 })
  const supplierFilter = useQuery({
    queryKey: [keys.suppliers, supplierId],
    queryFn: () => suppliersApi.get(supplierId!),
    enabled: !!supplierId,
    staleTime: 5 * 60_000,
  })
  const supplierLabel = supplierFilter.data?.companyName ?? orders.data?.items.find((o) => o.supplierId === supplierId)?.supplierName ?? null
  const filtered = !!(list.search || status || supplierId || openOnly)

  return (
    <div>
      <PageHeader
        title="Satın alma"
        description="Tedarikçilere verilen siparişler, teslimat takibi ve stok durumuna göre satın alma önerileri."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/purchasing/receipts"><FileClock /> Alış geçmişi</Link>
            </Button>
            {canManage && (
              <Button onClick={() => setDialog({ open: true })}>
                <Plus /> Yeni sipariş
              </Button>
            )}
          </>
        }
      />

      <Tabs value={tab} onValueChange={(v) => list.setFilter('tab', v === 'suggestions' ? 'suggestions' : null)} className="gap-4">
        <TabsList className="w-full sm:w-fit">
          <TabsTrigger value="orders" className="px-3"><ListChecks /> Siparişler</TabsTrigger>
          <TabsTrigger value="suggestions" className="px-3">
            <Lightbulb /> <span className="sm:hidden">Öneriler</span><span className="hidden sm:inline">Satın alma önerileri</span>
            {!!suggestions.data?.length && (
              <span className="rounded-full bg-gold-soft px-1.5 text-[11px] font-semibold text-gold tabular">{suggestions.data.length}</span>
            )}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="orders">
          <FilterBar>
            <SearchInput value={list.search} onChange={list.setSearch} placeholder="Sipariş no veya tedarikçi…" />
            <SelectField
              className="sm:w-44"
              value={status ?? null}
              onChange={(v) => list.setFilter('status', v)}
              emptyLabel="Tüm durumlar"
              options={(Object.keys(purchaseStatusLabels) as PurchaseOrderStatus[]).map((s) => ({ value: s, label: purchaseStatusLabels[s][0] }))}
            />
            <div className="flex min-w-0 items-center gap-1 sm:w-64">
              <SupplierPicker
                value={supplierId ?? null}
                selectedLabel={supplierLabel}
                placeholder="Tüm tedarikçiler"
                onChange={(s) => list.setFilter('supplierId', s?.id ?? null)}
              />
              {supplierId && (
                <Button variant="ghost" size="icon" onClick={() => list.setFilter('supplierId', null)} aria-label="Tedarikçi filtresini kaldır">
                  <X />
                </Button>
              )}
            </div>
            <div className="flex h-9 items-center gap-2 px-1">
              <Switch id="openOnly" checked={openOnly && !status} disabled={!!status} onCheckedChange={(v) => list.setFilter('openOnly', v || null)} />
              <Label htmlFor="openOnly" className="text-sm font-normal" title={status ? 'Durum filtresi seçiliyken geçerli değil' : undefined}>
                Yalnız açık siparişler
              </Label>
            </div>
          </FilterBar>

          <PurchaseOrdersTable
            data={orders.data?.items}
            loading={orders.isLoading || orders.isFetching}
            error={orders.error}
            onRetry={() => void orders.refetch()}
            pagination={{
              page: list.page,
              pageSize: list.pageSize,
              total: orders.data?.totalCount ?? 0,
              onPageChange: list.setPage,
              onPageSizeChange: list.setPageSize,
            }}
            empty={{
              title: filtered ? 'Filtreye uyan sipariş bulunamadı.' : 'Henüz satın alma siparişi yok.',
              description: filtered
                ? 'Filtreleri değiştirerek tekrar deneyin.'
                : 'Tedarikçiye sipariş vererek başlayın ya da “Satın alma önerileri” sekmesinden eksik malzemeleri görün.',
              action: canManage && !filtered ? (
                <Button size="sm" onClick={() => setDialog({ open: true })}><PackagePlus /> Yeni sipariş</Button>
              ) : undefined,
            }}
          />
        </TabsContent>

        <TabsContent value="suggestions">
          <SuggestionsPanel
            onCreated={(created) => {
              if (created.length === 1) {
                navigate(`/purchasing/orders/${created[0].id}`)
              } else {
                // Birden çok taslak: siparişler sekmesinde taslakları göster.
                list.setFilter('tab', null)
                list.setFilter('status', 'Draft')
              }
            }}
          />
        </TabsContent>
      </Tabs>

      <PurchaseOrderDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        initialSupplierId={dialog.supplierId}
        initialMaterialId={dialog.materialId}
        onSaved={(order) => navigate(`/purchasing/orders/${order.id}`)}
      />
    </div>
  )
}
