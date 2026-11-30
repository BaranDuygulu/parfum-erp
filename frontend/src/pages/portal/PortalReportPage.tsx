import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ErrorState, PageSkeleton } from '@/components/data/states'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { formatMoney, formatNumber } from '@/lib/format'
import { keys, portalApi } from '@/services'

/** Aracının kendi raporu: günlük (son 30 gün) ya da aylık (bu yıl). Ana işletmenin maliyet ve kârı burada yoktur. */
export default function PortalReportPage() {
  usePageTitle('Aracı · Rapor')
  const [groupBy, setGroupBy] = useState<'day' | 'month'>('day')
  const report = useQuery({ queryKey: [keys.portal, 'report', groupBy], queryFn: () => portalApi.report(groupBy) })

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Raporum</h1>
      <ToggleGroup type="single" variant="outline" value={groupBy} onValueChange={(v) => v && setGroupBy(v as 'day' | 'month')} className="w-full">
        <ToggleGroupItem value="day" className="flex-1">Günlük (30 gün)</ToggleGroupItem>
        <ToggleGroupItem value="month" className="flex-1">Aylık (bu yıl)</ToggleGroupItem>
      </ToggleGroup>
      {report.isLoading ? <PageSkeleton /> : report.isError || !report.data ? <ErrorState message={errorMessage(report.error)} /> : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {([
              ['Satışım (ciro)', report.data.total.endTurnover],
              ['Alışım', report.data.total.mainRevenue],
              ['Fiyat farkım', report.data.total.intermediaryMargin],
              ['Tahsilatım', report.data.total.intermediaryCollections],
            ] as const).map(([label, value]) => (
              <div key={label} className="rounded-xl border bg-card p-3">
                <div className="text-xs text-muted-foreground">{label}</div>
                <div className="text-lg font-semibold tabular">{formatMoney(value)}</div>
              </div>
            ))}
            <div className="col-span-2 rounded-xl border bg-gold-soft p-3">
              <div className="text-xs text-muted-foreground">Ana işletmeye güncel borcum</div>
              <div className="text-lg font-semibold tabular">{formatMoney(report.data.debtToMain)}</div>
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-surface text-xs text-muted-foreground">
                <tr><th className="px-3 py-2 text-left">Dönem</th><th className="px-3 py-2 text-right">Adet</th><th className="px-3 py-2 text-right">Satışım</th><th className="px-3 py-2 text-right">Farkım</th></tr>
              </thead>
              <tbody className="divide-y">
                {[...report.data.rows].reverse().filter((r) => groupBy === 'month' || r.figures.salesCount > 0 || r.figures.intermediaryCollections > 0).map((r) => (
                  <tr key={r.period}>
                    <td className="px-3 py-2">{r.period}</td>
                    <td className="px-3 py-2 text-right tabular">{formatNumber(r.figures.salesCount)}</td>
                    <td className="px-3 py-2 text-right tabular">{formatMoney(r.figures.endTurnover)}</td>
                    <td className="px-3 py-2 text-right tabular">{formatMoney(r.figures.intermediaryMargin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
