import { useQuery } from '@tanstack/react-query'
import { Handshake, Plus } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { intermediariesApi, keys } from '@/services'
import { IntermediaryFormDialog } from './IntermediaryFormDialog'

/**
 * Aracı satıcılar. Ana işletmenin bu ayki cirosu doğrudan / aracı üzerinden ayrı gösterilir; aracının son müşteri cirosu
 * ayrı kartta durur ve ana işletme cirosuna eklenmez.
 */
export default function IntermediariesPage() {
  usePageTitle('Aracı satıcılar')
  const navigate = useNavigate()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const [createOpen, setCreateOpen] = useState(false)
  const list = useQuery({ queryKey: [keys.intermediaries], queryFn: intermediariesApi.list })
  const split = useQuery({ queryKey: [keys.intermediaries, 'split'], queryFn: () => intermediariesApi.channelSplit() })

  return (
    <div className="space-y-4">
      <PageHeader
        title="Aracı Satıcılar"
        description="Aracıya satış ana işletmenin toptan satışıdır (ciro = aracıya satış fiyatı). Aracının son müşteriye sattığı fiyat ve fiyat farkı yalnız aracı rakamlarında yer alır."
        actions={<Button size="lg" onClick={() => setCreateOpen(true)}><Plus /> Yeni aracı</Button>}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Ana işletme cirosu · bu ay" value={formatMoney(split.data?.totalRevenue)} loading={split.isLoading} hint="KDV hariç, tüm satışlar" />
        <KpiCard label="Doğrudan satışlar" value={formatMoney(split.data?.directRevenue)} loading={split.isLoading}
          hint={showCost && split.data?.directGrossProfit != null ? `Brüt kâr ${formatMoney(split.data.directGrossProfit)}` : undefined} />
        <KpiCard label="Aracı üzerinden satışlar" value={formatMoney(split.data?.intermediaryRevenue)} loading={split.isLoading} accent
          hint={showCost && split.data?.intermediaryGrossProfit != null ? `Brüt kâr ${formatMoney(split.data.intermediaryGrossProfit)}` : undefined} />
        <KpiCard label="Aracıların son müşteri cirosu" value={formatMoney(split.data?.intermediaryEndTurnover)} loading={split.isLoading}
          hint={`Aracı fiyat farkı ${formatMoney(split.data?.intermediaryMargin)} · ana işletmeye dahil değil`} />
      </div>

      <SectionCard title="Aracılar" flush>
        {list.isLoading ? <TableSkeleton rows={3} columns={5} /> : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : (list.data ?? []).length === 0 ? (
          <EmptyState icon={Handshake} title="Henüz aracı yok" description='"Yeni aracı" ile ekleyin; aracıya telefondan giriş hesabı verebilirsiniz.' />
        ) : (
          <ul className="divide-y">
            {list.data!.map((i) => (
              <li key={i.id}>
                <button type="button" onClick={() => navigate(`/intermediaries/${i.id}`)}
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
                    <div><div className="text-xs text-muted-foreground">Bu ay satış</div><div className="tabular">{formatNumber(i.thisMonth.salesCount)}</div></div>
                    <div><div className="text-xs text-muted-foreground">Ana işletme cirosu</div><div className="tabular">{formatMoney(i.thisMonth.mainRevenue)}</div></div>
                    <div><div className="text-xs text-muted-foreground">Aracı cirosu</div><div className="tabular">{formatMoney(i.thisMonth.endTurnover)}</div></div>
                    <div><div className="text-xs text-muted-foreground">Borcu (cari)</div><div className="font-semibold tabular">{formatMoney(i.balance)}</div></div>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      <IntermediaryFormDialog open={createOpen} onOpenChange={setCreateOpen} onSaved={(d) => navigate(`/intermediaries/${d.id}`)} />
    </div>
  )
}
