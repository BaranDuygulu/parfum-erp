import { useQuery } from '@tanstack/react-query'
import { HandCoins, Pencil, Tags } from 'lucide-react'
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
            { label: 'Satış adedi', value: formatNumber(f.salesCount) },
          ]} />
        </div>
        <div className="space-y-2 rounded-lg border border-dashed p-3">
          <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Aracı (ana işletmeye dahil değil)</div>
          <DetailList columns={1} items={[
            { label: 'Son müşteriye satış (aracı cirosu)', value: formatMoney(f.endTurnover) },
            { label: 'Aracının fiyat farkı', value: formatMoney(f.intermediaryMargin) },
            { label: 'Aracının son müşteriden tahsilatı', value: formatMoney(f.intermediaryCollections) },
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
  const query = useQuery({ queryKey: [keys.intermediaries, id], queryFn: () => intermediariesApi.get(id), enabled: id > 0 })
  usePageTitle(query.data?.name ?? 'Aracı')

  if (query.isError) return <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
  if (!query.data) return <PageSkeleton />
  const d = query.data

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ to: '/intermediaries', label: 'Aracı satıcılar' }}
        title={d.name}
        badge={<>{!d.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}{d.loginEmail && <StatusBadge tone="info">Mobil giriş açık</StatusBadge>}</>}
        description={`Cari: ${d.customerCode} · vade ${d.paymentTermDays} gün${d.phone ? ` · ${d.phone}` : ''}`}
        actions={
          <>
            <Button variant="outline" asChild><Link to={`/customers/${d.customerId}`}><Tags /> Aracı fiyatları / cari</Link></Button>
            {can(P.PaymentsManage) && <Button variant="outline" onClick={() => setCollectOpen(true)}><HandCoins /> Aracıdan tahsilat al</Button>}
            <Button onClick={() => setEditOpen(true)}><Pencil /> Düzenle</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Aracının ana işletmeye borcu" value={formatMoney(d.balance)} tone={d.balance > 0 ? 'gold' : 'default'} />
        <MiniStat label="Bu ay satış" value={formatNumber(d.thisMonth.salesCount)} />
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

      <SectionCard title="Son satış bildirimleri" description="Her bildirim, ana işletmede aracıya karşı bir toptan satış belgesi oluşturur." flush>
        {d.recentSales.length === 0 ? <EmptyState title="Henüz satış yok" description="Aracı telefondan satış bildirdiğinde burada görünür." /> : (
          <ul className="divide-y">
            {d.recentSales.map((s) => (
              <li key={s.id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium tabular">{s.saleNo}</span>
                    <span className="text-muted-foreground">{formatDateTime(s.saleDate)}</span>
                    <Link to={`/sales/${s.mainSaleId}`} className="text-xs underline-offset-4 hover:underline">Ana işletme belgesi {s.mainSaleNo}</Link>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {s.customerName ?? 'Müşteri belirtilmedi'} · {s.lines.map((l) => `${l.productName} × ${formatNumber(l.quantity)}`).join(', ')}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-x-5 text-right text-sm">
                  <div><div className="text-xs text-muted-foreground">Ana işletme</div><div className="tabular">{formatMoney(s.purchaseTotal)}</div></div>
                  <div><div className="text-xs text-muted-foreground">Son müşteri</div><div className="tabular">{formatMoney(s.endTotal)}</div></div>
                  <div><div className="text-xs text-muted-foreground">Fark</div><div className="tabular">{formatMoney(s.margin)}</div></div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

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

      {editOpen && <IntermediaryFormDialog open={editOpen} onOpenChange={setEditOpen} current={d} />}
      {can(P.PaymentsManage) && (
        <CollectionDialog open={collectOpen} onOpenChange={setCollectOpen} customerId={d.customerId} customerName={d.name} />
      )}
    </div>
  )
}
