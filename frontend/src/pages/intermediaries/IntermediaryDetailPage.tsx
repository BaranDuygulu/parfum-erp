import { useQuery, useQueryClient } from '@tanstack/react-query'
import { HandCoins, Pencil, ShoppingCart, Tags } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DetailList, MiniStat, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { CollectionDialog } from '@/components/finance/PaymentDialogs'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { intermediariesApi, keys } from '@/services'
import type { IntermediaryFigures } from '@/types'
import { IntermediaryFormDialog } from './IntermediaryFormDialog'
import { EndSalesList, HoldingsTable, PurchasesList } from './IntermediaryPanels'
import { SellToIntermediaryDialog } from './SellToIntermediaryDialog'

const methodLabels: Record<string, string> = { Cash: 'Nakit', Card: 'Kart', BankTransfer: 'Havale / EFT', Other: 'Diğer' }

function Figures({ title, f, mainProfit }: { title: string; f: IntermediaryFigures; mainProfit: number | null }) {
  return (
    <SectionCard title={title}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 rounded-lg border p-3">
          <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Ana işletme</div>
          <DetailList columns={1} items={[
            { label: 'Aracıya satış cirosu (KDV hariç)', value: formatMoney(f.mainRevenue) },
            { label: 'Brüt kâr', value: mainProfit === null ? '—' : formatMoney(mainProfit), hidden: mainProfit === null },
          ]} />
        </div>
        <div className="space-y-2 rounded-lg border border-dashed p-3">
          <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Aracı (ana işletmeye dahil değil)</div>
          <DetailList columns={1} items={[
            { label: 'Son müşteriye satış (aracı cirosu)', value: formatMoney(f.endTurnover) },
            { label: 'Aracının fiyat farkı', value: formatMoney(f.intermediaryMargin) },
            { label: 'Aracının son müşteriden tahsilatı', value: formatMoney(f.intermediaryCollections) },
            { label: 'Aracının satış sayısı', value: formatNumber(f.salesCount) },
          ]} />
        </div>
      </div>
    </SectionCard>
  )
}

export default function IntermediaryDetailPage() {
  const id = Number(useParams().id)
  const { can } = useAuth()
  const [editOpen, setEditOpen] = useState(false)
  const [collectOpen, setCollectOpen] = useState(false)
  const [sellOpen, setSellOpen] = useState(false)
  const qc = useQueryClient()
  const query = useQuery({ queryKey: [keys.intermediaries, id], queryFn: () => intermediariesApi.get(id), enabled: id > 0 })
  usePageTitle(query.data?.name ?? 'Aracı')

  if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
  if (!query.data) return <PageSkeleton />
  const d = query.data

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ to: '/sales/intermediary', label: 'Aracılı satış' }}
        title={d.name}
        badge={<>{!d.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}{d.loginEmail && <StatusBadge tone="info">Mobil giriş açık</StatusBadge>}</>}
        description={`Cari: ${d.customerCode} · vade ${d.paymentTermDays} gün${d.phone ? ` · ${d.phone}` : ''}`}
        actions={
          <>
            <Button variant="outline" asChild><Link to={`/customers/${d.customerId}`}><Tags /> Cari kart / ekstre</Link></Button>
            {can(P.PaymentsManage) && <Button variant="outline" onClick={() => setCollectOpen(true)}><HandCoins /> Aracıdan tahsilat al</Button>}
            <Button variant="outline" onClick={() => setEditOpen(true)}><Pencil /> Düzenle</Button>
            {d.isActive && <Button size="lg" onClick={() => setSellOpen(true)}><ShoppingCart /> Aracıya Satış Yap</Button>}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Aracının ana işletmeye borcu" value={formatMoney(d.balance)} tone={d.balance > 0 ? 'gold' : 'default'} />
        <MiniStat label="Elindeki ürün" value={`${formatNumber(d.holdings.reduce((s, h) => s + Math.max(0, h.onHand), 0))} adet`} />
        <MiniStat label="Bu ay ana işletme cirosu" value={formatMoney(d.thisMonth.mainRevenue)} />
        <MiniStat label="Bu ay aracı cirosu" value={formatMoney(d.thisMonth.endTurnover)} />
      </div>

      {d.loginEmail && d.loginMustChangePassword && (
        <p className="text-sm text-muted-foreground">Aracı henüz ilk girişini yapıp şifresini belirlemedi ({d.loginEmail}).</p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Figures title="Bu ay" f={d.thisMonth} mainProfit={d.thisMonthMainProfit} />
        <Figures title="Tüm zamanlar" f={d.allTime} mainProfit={d.allTimeMainProfit} />
      </div>

      <SectionCard title="Aracının elindeki ürünler" description="Aracıya teslim edilen ürünler (emanet kaydı, ayrı depo değildir)." flush>
        <HoldingsTable holdings={d.holdings} loadHistory={(variantId) => intermediariesApi.stockHistory(id, variantId)} />
      </SectionCard>

      <div className="grid gap-4 xl:grid-cols-2">
        <SectionCard title="Ana işletmeden aracıya satışlar" description="1. adım · iptal ve iade satış belgesinden yapılır" flush>
          <PurchasesList purchases={d.recentPurchases} />
        </SectionCard>
        <SectionCard title="Aracının kendi müşterilerine satışları" description="2. adım · ana işletmenin cirosuna eklenmez" flush>
          <EndSalesList sales={d.recentSales} onCancel={async (s, reason) => {
            await intermediariesApi.cancelEndSale(id, s.id, reason)
            await qc.invalidateQueries({ queryKey: [keys.intermediaries] })
          }} />
        </SectionCard>
      </div>
      <SectionCard title="Aracının son müşteri tahsilatları" description="Aracının kendi kaydıdır; ana işletme kasasına girmez." flush>
        {d.recentCollections.length === 0 ? <EmptyState title="Kayıt yok" /> : (
          <ul className="divide-y">
            {d.recentCollections.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                <span>{formatDateTime(c.collectedAt)} · {methodLabels[c.method] ?? c.method}{c.customerName ? ` · ${c.customerName}` : ''}</span>
                <span className="font-medium tabular">{formatMoney(c.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {sellOpen && <SellToIntermediaryDialog open={sellOpen} onOpenChange={setSellOpen} intermediaryId={d.id} />}
      {editOpen && <IntermediaryFormDialog open={editOpen} onOpenChange={setEditOpen} current={d} />}
      {can(P.PaymentsManage) && (
        <CollectionDialog open={collectOpen} onOpenChange={setCollectOpen} customerId={d.customerId} customerName={d.name} />
      )}
    </div>
  )
}
