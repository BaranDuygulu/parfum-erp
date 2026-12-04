import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, BarChart3, Handshake, Plus, ShoppingCart, Smartphone, Wallet } from 'lucide-react'
import { PhoneInstallShareDialog } from '@/pages/install/PhoneInstallShareDialog'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { intermediariesApi, keys } from '@/services'
import type { IntermediaryListItem } from '@/types'
import { EndSalesList, HoldingsTable, PurchasesList } from './IntermediaryPanels'
import { IntermediaryFormDialog } from './IntermediaryFormDialog'
import { SellToIntermediaryDialog } from './SellToIntermediaryDialog'

const TABS = ['aracilar', 'stok', 'gecmis', 'raporlar', 'cari'] as const
type Tab = (typeof TABS)[number]

/**
 * Satışlar › Aracılı Satış. İki adımlı satış:
 * 1) Ana işletme aracıya satar (fiyat elle, stok merkez depodan bir kez düşer, aracının carisine borç).
 * 2) Aracı elindeki üründen kendi müşterisine satar (ana işletmenin stoğu, cirosu ve carisi değişmez).
 */
export default function IntermediariesPage() {
  usePageTitle('Aracılı satış')
  const navigate = useNavigate()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const [params, setParams] = useSearchParams()
  const tab: Tab = (TABS as readonly string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as Tab) : 'aracilar'
  const [createOpen, setCreateOpen] = useState(false)
  const [sellOpen, setSellOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const list = useQuery({ queryKey: [keys.intermediaries], queryFn: intermediariesApi.list })
  const split = useQuery({ queryKey: [keys.intermediaries, 'split'], queryFn: () => intermediariesApi.channelSplit() })
  const items = list.data ?? []
  const [picked, setPicked] = useState<number | null>(null)
  const selectedId = picked ?? items.find((i) => i.isActive)?.id ?? items[0]?.id ?? null

  return (
    <div className="space-y-4">
      <PageHeader
        title="Aracılı Satış"
        description="Önce aracıya satış yapın (fiyatı siz girersiniz, stok merkez depodan bir kez düşer). Aracı elindeki üründen kendi müşterisine satar; bu satış ana işletmenin cirosuna eklenmez."
        actions={
          <>
            <Button variant="outline" size="lg" onClick={() => setShareOpen(true)}><Smartphone /> Telefona yükleme bağlantısı</Button>
            <Button variant="outline" size="lg" onClick={() => setCreateOpen(true)}><Plus /> Yeni aracı</Button>
            <Button size="lg" onClick={() => setSellOpen(true)} disabled={items.filter((i) => i.isActive).length === 0}>
              <ShoppingCart /> Aracıya Satış Yap
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Ana işletme cirosu · bu ay" value={formatMoney(split.data?.totalRevenue)} loading={split.isLoading} hint="KDV hariç, tüm satışlar" />
        <KpiCard label="Doğrudan satışlar" value={formatMoney(split.data?.directRevenue)} loading={split.isLoading}
          hint={showCost && split.data?.directGrossProfit != null ? `Brüt kâr ${formatMoney(split.data.directGrossProfit)}` : undefined} />
        <KpiCard label="Aracılara satış" value={formatMoney(split.data?.intermediaryRevenue)} loading={split.isLoading} accent
          hint="Ana işletmenin cirosu (KDV hariç)" />
        <KpiCard label="Aracıların kendi satışları" value={formatMoney(split.data?.intermediaryEndTurnover)} loading={split.isLoading}
          hint={`Fiyat farkı ${formatMoney(split.data?.intermediaryMargin)} · ana işletmeye dahil değil`} />
      </div>

      <Tabs value={tab} onValueChange={(v) => setParams((p) => { p.set('tab', v); return p }, { replace: true })} className="gap-4">
        <div className="-mx-4 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:px-0">
          <TabsList>
            <TabsTrigger value="aracilar">Aracılar</TabsTrigger>
            <TabsTrigger value="stok">Elindeki stok</TabsTrigger>
            <TabsTrigger value="gecmis">Satış geçmişi</TabsTrigger>
            <TabsTrigger value="raporlar">Raporlar</TabsTrigger>
            <TabsTrigger value="cari">Cari ve borç</TabsTrigger>
          </TabsList>
        </div>

        {list.isError ? <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} /> : list.isLoading ? (
          <TableSkeleton rows={3} columns={5} />
        ) : items.length === 0 ? (
          <SectionCard>
            <EmptyState icon={Handshake} title="Henüz aracı yok" description="“Yeni aracı” ile ekleyin; aracıya telefondan giriş hesabı verebilirsiniz."
              action={<Button onClick={() => setCreateOpen(true)}><Plus /> Yeni aracı</Button>} />
          </SectionCard>
        ) : (
          <>
            <TabsContent value="aracilar"><IntermediaryList items={items} onOpen={(id) => navigate(`/sales/intermediary/${id}`)} /></TabsContent>
            <TabsContent value="stok" className="space-y-3">
              <Picker items={items} value={selectedId} onChange={setPicked} />
              {selectedId && <StockTab id={selectedId} />}
            </TabsContent>
            <TabsContent value="gecmis" className="space-y-3">
              <Picker items={items} value={selectedId} onChange={setPicked} />
              {selectedId && <HistoryTab id={selectedId} />}
            </TabsContent>
            <TabsContent value="raporlar"><ReportsTab items={items} /></TabsContent>
            <TabsContent value="cari"><AccountsTab items={items} /></TabsContent>
          </>
        )}
      </Tabs>

      <IntermediaryFormDialog open={createOpen} onOpenChange={setCreateOpen} onSaved={(d) => navigate(`/sales/intermediary/${d.id}`)} />
      {shareOpen && <PhoneInstallShareDialog open={shareOpen} onOpenChange={setShareOpen} />}
      {sellOpen && <SellToIntermediaryDialog open={sellOpen} onOpenChange={setSellOpen} intermediaryId={selectedId ?? undefined} />}
    </div>
  )
}

function Picker({ items, value, onChange }: { items: IntermediaryListItem[]; value: number | null; onChange: (id: number) => void }) {
  return (
    <div className="w-full max-w-sm">
      <SelectField value={value ? String(value) : null} onChange={(v) => v && onChange(Number(v))}
        options={items.map((i) => ({ value: String(i.id), label: i.isActive ? i.name : `${i.name} (pasif)` }))} placeholder="Aracı seçin" />
    </div>
  )
}

function IntermediaryList({ items, onOpen }: { items: IntermediaryListItem[]; onOpen: (id: number) => void }) {
  return (
    <SectionCard title="Aracı satıcılar" flush>
      <ul className="divide-y">
        {items.map((i) => (
          <li key={i.id}>
            <button type="button" onClick={() => onOpen(i.id)}
              className="flex w-full flex-col gap-2 px-5 py-4 text-left hover:bg-surface sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{i.name}</span>
                  {!i.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
                  {i.loginEmail ? <StatusBadge tone="info">Mobil giriş: {i.loginEmail}</StatusBadge> : <StatusBadge tone="warning">Giriş hesabı yok</StatusBadge>}
                </div>
                <div className="text-xs text-muted-foreground">{i.phone ?? '—'}</div>
              </div>
              <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4 sm:text-right">
                <div><div className="text-xs text-muted-foreground">Bu ay aracıya satış</div><div className="tabular">{formatMoney(i.thisMonth.mainRevenue)}</div></div>
                <div><div className="text-xs text-muted-foreground">Aracının satışı</div><div className="tabular">{formatMoney(i.thisMonth.endTurnover)}</div></div>
                <div><div className="text-xs text-muted-foreground">Satış adedi</div><div className="tabular">{formatNumber(i.thisMonth.salesCount)}</div></div>
                <div><div className="text-xs text-muted-foreground">Borcu (cari)</div><div className="font-semibold tabular">{formatMoney(i.balance)}</div></div>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}

function StockTab({ id }: { id: number }) {
  const detail = useQuery({ queryKey: [keys.intermediaries, id], queryFn: () => intermediariesApi.get(id) })
  if (detail.isError) return <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
  if (!detail.data) return <TableSkeleton rows={3} columns={6} />
  return (
    <SectionCard title={`${detail.data.name} · elindeki ürünler`} description="Aracıya teslim edilen ürünler (emanet kaydı). Ayrı bir depo değildir; ana işletmenin stoğu merkez depodadır." flush>
      <HoldingsTable holdings={detail.data.holdings} loadHistory={(variantId) => intermediariesApi.stockHistory(id, variantId)} />
    </SectionCard>
  )
}

function HistoryTab({ id }: { id: number }) {
  const qc = useQueryClient()
  const detail = useQuery({ queryKey: [keys.intermediaries, id], queryFn: () => intermediariesApi.get(id) })
  if (detail.isError) return <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
  if (!detail.data) return <TableSkeleton rows={3} columns={5} />
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <SectionCard title="Ana işletmeden aracıya satışlar" description="1. adım · iptal ve iade satış belgesinden yapılır" flush>
        <PurchasesList purchases={detail.data.recentPurchases} />
      </SectionCard>
      <SectionCard title="Aracının kendi müşterilerine satışları" description="2. adım · ana işletmenin cirosuna eklenmez" flush>
        <EndSalesList sales={detail.data.recentSales} onCancel={async (s, reason) => {
          await intermediariesApi.cancelEndSale(id, s.id, reason)
          await qc.invalidateQueries({ queryKey: [keys.intermediaries] })
        }} />
      </SectionCard>
    </div>
  )
}

function ReportsTab({ items }: { items: IntermediaryListItem[] }) {
  return (
    <div className="space-y-4">
      <SectionCard title="Aracı bazında bu ay" flush>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Aracı</th>
                <th className="px-4 py-2 text-right font-medium">Aracıya satış (ana işletme cirosu)</th>
                <th className="px-4 py-2 text-right font-medium">Aracının satışı</th>
                <th className="px-4 py-2 text-right font-medium">Aracının fiyat farkı</th>
                <th className="px-4 py-2 text-right font-medium">Aracının tahsilatı</th>
                <th className="px-4 py-2 text-right font-medium">Satış adedi</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-2.5 font-medium">{i.name}</td>
                  <td className="px-4 py-2.5 text-right tabular">{formatMoney(i.thisMonth.mainRevenue)}</td>
                  <td className="px-4 py-2.5 text-right tabular">{formatMoney(i.thisMonth.endTurnover)}</td>
                  <td className="px-4 py-2.5 text-right tabular">{formatMoney(i.thisMonth.intermediaryMargin)}</td>
                  <td className="px-4 py-2.5 text-right tabular">{formatMoney(i.thisMonth.intermediaryCollections)}</td>
                  <td className="px-4 py-2.5 text-right tabular">{formatNumber(i.thisMonth.salesCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
      <div className="grid gap-3 sm:grid-cols-2">
        <Button variant="outline" size="lg" asChild className="justify-between">
          <Link to="/reports/intermediaries"><span className="inline-flex items-center gap-2"><BarChart3 /> Aracı satıcı raporu (tarih seçimli, Excel / PDF)</span><ArrowRight /></Link>
        </Button>
        <Button variant="outline" size="lg" asChild className="justify-between">
          <Link to="/reports/channel-split"><span className="inline-flex items-center gap-2"><BarChart3 /> Doğrudan / aracı satış ayrımı</span><ArrowRight /></Link>
        </Button>
      </div>
    </div>
  )
}

function AccountsTab({ items }: { items: IntermediaryListItem[] }) {
  const total = items.reduce((s, i) => s + i.balance, 0)
  return (
    <SectionCard title="Aracıların ana işletmeye borcu" description={`Toplam ${formatMoney(total)} · ekstre ve tahsilat müşteri (cari) kartından yapılır`} flush>
      <ul className="divide-y">
        {items.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div>
              <div className="font-medium">{i.name}</div>
              <div className="text-xs text-muted-foreground">Bu ay aracıya satış {formatMoney(i.thisMonth.mainRevenue)}</div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-lg font-semibold tabular">{formatMoney(i.balance)}</span>
              <Button variant="outline" asChild><Link to={`/customers/${i.customerId}`}><Wallet /> Ekstre / tahsilat</Link></Button>
            </div>
          </li>
        ))}
      </ul>
    </SectionCard>
  )
}
