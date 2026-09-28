import { useQueries } from '@tanstack/react-query'
import { Boxes, LineChart as LineChartIcon, ShoppingCart } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartTooltip, SERIES, axisProps, compactMoney, formatChartDate, gridProps } from '@/components/charts/chart-kit'
import { SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useIsMobile } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatQuantity } from '@/lib/format'
import { unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { PriceChange } from '@/pages/purchasing/components/PriceChange'
import { priceChangePercent } from '@/pages/purchasing/components/purchasing-utils'
import { keys, stockApi } from '@/services'
import type { SupplierDetail, SupplierMaterial } from '@/types'

interface PricePoint { date: string; price: number; lotNo: string; quantity: number }

/**
 * Tedarikçiden alınan malzemeler: son fiyat, bir önceki alışa göre değişim ve fiyat geçmişi.
 * Fiyat geçmişi, bu tedarikçiden gelen lotların alış fiyatlarından çıkarılır (stok görme + maliyet görme yetkisi gerekir).
 */
export function SupplierMaterialsTab({ supplier }: { supplier: SupplierDetail }) {
  const { can } = useAuth()
  const isMobile = useIsMobile()
  const showCost = can(P.CostsView)
  const withHistory = showCost && can(P.StockView)
  const canOrder = can(P.PurchasingManage) && supplier.isActive
  const materials = supplier.materials
  const [selectedId, setSelectedId] = useState<number | null>(null)

  const histories = useQueries({
    queries: materials.map((m) => ({
      queryKey: [keys.stock, 'lots', 'supplier-history', m.materialId],
      queryFn: () => stockApi.lots({ kind: 'material', materialId: m.materialId, includeEmpty: true, pageSize: 200 }),
      enabled: withHistory,
      staleTime: 5 * 60_000,
    })),
  })

  const historyById = useMemo(() => {
    const map = new Map<number, { points: PricePoint[]; loading: boolean; error: unknown }>()
    materials.forEach((m, index) => {
      const q = histories[index]
      const points = (q?.data?.items ?? [])
        .filter((l) => l.supplierName === supplier.companyName && l.unitCost !== null)
        .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
        .map((l) => ({ date: l.receivedAt.slice(0, 10), price: l.unitCost!, lotNo: l.lotNo, quantity: l.initialQuantity }))
      map.set(m.materialId, { points, loading: !!q?.isLoading, error: q?.error })
    })
    return map
  }, [materials, histories, supplier.companyName])

  if (materials.length === 0) {
    return (
      <SectionCard>
        <EmptyState
          icon={Boxes}
          title="Bu tedarikçiden henüz malzeme alınmadı."
          description="Mal kabul yapıldıkça tedarik edilen malzemeler ve fiyatları burada listelenir."
          action={canOrder ? <Button asChild size="sm"><Link to={`/purchasing?new=1&supplierId=${supplier.id}`}><ShoppingCart /> Yeni sipariş</Link></Button> : undefined}
        />
      </SectionCard>
    )
  }

  const previousPrice = (m: SupplierMaterial) => {
    const points = historyById.get(m.materialId)?.points ?? []
    return points.length >= 2 ? points[points.length - 2].price : null
  }
  const selected = materials.find((m) => m.materialId === selectedId)
    ?? (withHistory ? materials.find((m) => (historyById.get(m.materialId)?.points.length ?? 0) >= 2) : undefined)
    ?? materials[0]

  return (
    <div className="space-y-4">
      <SectionCard
        title="Tedarik edilen malzemeler"
        description={withHistory ? 'Değişim, bu tedarikçiden bir önceki alışa göredir. Satıra tıklayınca fiyat geçmişi açılır.' : 'Bu tedarikçiden alınmış malzemeler ve son alış tarihleri.'}
        flush
      >
        {isMobile ? (
          <ul className="divide-y">
            {materials.map((m) => {
              const prev = previousPrice(m)
              return (
                <li
                  key={m.materialId}
                  className={cn('px-4 py-3', withHistory && 'cursor-pointer active:bg-muted/70', selected?.materialId === m.materialId && withHistory && 'bg-gold-soft/25')}
                  onClick={withHistory ? () => setSelectedId(m.materialId) : undefined}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link to={`/materials/${m.materialId}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{m.name}</Link>
                      <div className="text-xs text-muted-foreground">{m.code} · son alım {formatDate(m.lastPurchaseAt)}</div>
                    </div>
                    {showCost && (
                      <div className="shrink-0 text-right">
                        <div className="font-medium tabular">{formatMoney(m.lastPrice)}<span className="text-xs text-muted-foreground"> /{unitLabels[m.unit]}</span></div>
                        {withHistory && <PriceChange value={priceChangePercent(prev, m.lastPrice)} title={prev ? `Önceki: ${formatMoney(prev)}` : undefined} />}
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-sm">
              <thead className="bg-surface/70">
                <tr className="border-b text-left text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  <th className="px-4 py-2.5">Malzeme</th>
                  {showCost && <th className="px-4 py-2.5 text-right">Son fiyat</th>}
                  {withHistory && <th className="px-4 py-2.5 text-right">Önceki fiyat</th>}
                  {withHistory && <th className="px-4 py-2.5 text-right">Değişim</th>}
                  <th className="px-4 py-2.5">Son alım</th>
                  {canOrder && <th className="w-12 px-4 py-2.5" />}
                </tr>
              </thead>
              <tbody>
                {materials.map((m) => {
                  const h = historyById.get(m.materialId)
                  const prev = previousPrice(m)
                  return (
                    <tr
                      key={m.materialId}
                      className={cn(
                        'border-b transition-colors last:border-0 hover:bg-muted/50',
                        withHistory && 'cursor-pointer',
                        withHistory && selected?.materialId === m.materialId && 'bg-gold-soft/25',
                      )}
                      onClick={withHistory ? () => setSelectedId(m.materialId) : undefined}
                    >
                      <td className="px-4 py-3">
                        <Link to={`/materials/${m.materialId}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{m.name}</Link>
                        <div className="text-xs text-muted-foreground">{m.code}</div>
                      </td>
                      {showCost && (
                        <td className="px-4 py-3 text-right whitespace-nowrap tabular">
                          {formatMoney(m.lastPrice)}<span className="text-xs text-muted-foreground"> /{unitLabels[m.unit]}</span>
                        </td>
                      )}
                      {withHistory && (
                        <td className="px-4 py-3 text-right whitespace-nowrap text-muted-foreground tabular">
                          {h?.loading ? <Skeleton className="ml-auto h-4 w-16" /> : prev !== null ? formatMoney(prev) : '—'}
                        </td>
                      )}
                      {withHistory && (
                        <td className="px-4 py-3 text-right">{h?.loading ? <Skeleton className="ml-auto h-4 w-12" /> : <PriceChange value={priceChangePercent(prev, m.lastPrice)} />}</td>
                      )}
                      <td className="px-4 py-3 whitespace-nowrap tabular">{formatDate(m.lastPurchaseAt)}</td>
                      {canOrder && (
                        <td className="px-2 py-3 text-right">
                          <Button asChild variant="ghost" size="icon-sm" title="Bu malzemeden sipariş ver" onClick={(e) => e.stopPropagation()}>
                            <Link to={`/purchasing?new=1&materialId=${m.materialId}&supplierId=${supplier.id}`} aria-label={`${m.name} için sipariş ver`}>
                              <ShoppingCart />
                            </Link>
                          </Button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {withHistory && selected && <PriceHistoryCard material={selected} history={historyById.get(selected.materialId)} canOrder={canOrder} supplierId={supplier.id} />}
    </div>
  )
}

function PriceHistoryCard({ material, history, canOrder, supplierId }: {
  material: SupplierMaterial
  history?: { points: PricePoint[]; loading: boolean; error: unknown }
  canOrder: boolean
  supplierId: number
}) {
  const points = history?.points ?? []
  const unit = unitLabels[material.unit]
  const first = points[0]?.price
  const last = points[points.length - 1]?.price
  const change = points.length >= 2 ? priceChangePercent(first, last) : null
  return (
    <SectionCard
      title={<span className="inline-flex items-center gap-2"><LineChartIcon className="size-4 text-muted-foreground" /> Fiyat geçmişi · {material.name}</span>}
      description={points.length >= 2 ? <>İlk alıştan bu yana <PriceChange value={change} className="align-middle" /> · {points.length} alış</> : 'Bu tedarikçiden alınan lotların birim alış fiyatları (KDV hariç)'}
      actions={
        canOrder ? (
          <Button asChild size="sm" variant="outline">
            <Link to={`/purchasing?new=1&materialId=${material.materialId}&supplierId=${supplierId}`}><ShoppingCart /> Sipariş ver</Link>
          </Button>
        ) : undefined
      }
    >
      {history?.error ? (
        <ErrorState message={errorMessage(history.error)} />
      ) : history?.loading ? (
        <Skeleton className="h-56 w-full" />
      ) : points.length === 0 ? (
        <EmptyState compact title="Fiyat geçmişi bulunamadı." description="Bu malzemenin tedarikçiden gelen lot kaydı yok." />
      ) : (
        <div className="space-y-4">
          {points.length >= 2 ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={points} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="date" {...axisProps} tickFormatter={(v: string) => formatChartDate(v)} minTickGap={24} />
                  <YAxis {...axisProps} tickFormatter={compactMoney} width={56} domain={['auto', 'auto']} />
                  <Tooltip
                    cursor={{ stroke: 'var(--muted-foreground)', strokeDasharray: '3 3' }}
                    content={<ChartTooltip labelFormatter={(l) => formatDate(l)} valueFormatter={(v) => `${formatMoney(v)} /${unit}`} />}
                  />
                  <Line
                    type="monotone"
                    dataKey="price"
                    name="Birim fiyat"
                    stroke={SERIES.blue}
                    strokeWidth={2}
                    dot={{ r: 4, fill: SERIES.blue, stroke: 'var(--card)', strokeWidth: 2 }}
                    activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--card)' }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Grafik için en az iki alış gerekir; tek alış kaydı aşağıda.</p>
          )}
          <div className="overflow-x-auto scrollbar-thin">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Tarih</th>
                  <th className="py-2 pr-3 font-medium">Lot</th>
                  <th className="py-2 pr-3 text-right font-medium">Miktar</th>
                  <th className="py-2 text-right font-medium">Birim fiyat</th>
                </tr>
              </thead>
              <tbody>
                {[...points].reverse().map((p, i, arr) => {
                  const older = arr[i + 1]
                  return (
                    <tr key={`${p.lotNo}-${i}`} className="border-b last:border-0">
                      <td className="py-2 pr-3 whitespace-nowrap tabular">{formatDate(p.date)}</td>
                      <td className="py-2 pr-3">
                        <Link to={`/stock/lots?search=${encodeURIComponent(p.lotNo)}`} className="hover:underline">{p.lotNo}</Link>
                      </td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap tabular">{formatQuantity(p.quantity, unit)}</td>
                      <td className="py-2 text-right whitespace-nowrap tabular">
                        {formatMoney(p.price)}
                        {older && <PriceChange className="ml-2" value={priceChangePercent(older.price, p.price)} />}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </SectionCard>
  )
}
