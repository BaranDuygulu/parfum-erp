import { useQuery } from '@tanstack/react-query'
import { ScanBarcode } from 'lucide-react'
import { Link } from 'react-router'
import { ErrorState, PageSkeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { formatMoney, formatNumber } from '@/lib/format'
import { keys, portalApi } from '@/services'
import type { IntermediaryFigures } from '@/types'

function FiguresCard({ title, f }: { title: string; f: IntermediaryFigures }) {
  const rows: [string, string][] = [
    ['Satış', formatNumber(f.salesCount)],
    ['Son müşteriye satışım (cirom)', formatMoney(f.endTurnover)],
    ['Ana işletmeden alış', formatMoney(f.mainRevenue)],
    ['Fiyat farkım', formatMoney(f.intermediaryMargin)],
    ['Müşterilerden tahsilatım', formatMoney(f.intermediaryCollections)],
  ]
  return (
    <div className="rounded-xl border bg-card p-4 shadow-soft">
      <div className="mb-2 text-sm font-semibold">{title}</div>
      <dl className="space-y-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 text-sm">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export default function PortalHomePage() {
  usePageTitle('Aracı · Özet')
  const q = useQuery({ queryKey: [keys.portal, 'summary'], queryFn: portalApi.summary })
  if (q.isLoading) return <PageSkeleton />
  if (q.isError || !q.data) return <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
  const s = q.data
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Merhaba, {s.name}</h1>
        <p className="text-sm text-muted-foreground">Rakamlar yalnız sizin satışlarınızdır.</p>
      </div>
      <Button asChild size="lg" className="h-14 w-full text-base"><Link to="/portal/satis"><ScanBarcode /> Yeni satış gir</Link></Button>
      <div className="rounded-xl border bg-gold-soft p-4">
        <div className="text-sm text-muted-foreground">Ana işletmeye borcum</div>
        <div className="text-2xl font-semibold tabular">{formatMoney(s.debtToMain)}</div>
        <div className="mt-1 text-xs text-muted-foreground">Ödemenizi ana işletmeye yaptığınızda bu tutar düşer.</div>
      </div>
      <FiguresCard title="Bugün" f={s.today} />
      <FiguresCard title="Bu ay" f={s.thisMonth} />
    </div>
  )
}
