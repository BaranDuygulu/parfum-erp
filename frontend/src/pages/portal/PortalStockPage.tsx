import { useQuery } from '@tanstack/react-query'
import { ErrorState, PageSkeleton } from '@/components/data/states'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { keys, portalApi } from '@/services'
import { HoldingsTable } from '../intermediaries/IntermediaryPanels'

/** Aracının elindeki ürünler: yalnız kendi kayıtları (ana işletmenin deposu, maliyeti ve finansı görünmez). */
export default function PortalStockPage() {
  usePageTitle('Aracı · Stoğum')
  const stock = useQuery({ queryKey: [keys.portal, 'stock'], queryFn: portalApi.stock })
  const total = (stock.data ?? []).reduce((s, h) => s + Math.max(0, h.onHand), 0)
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Stoğum</h1>
        <p className="text-sm text-muted-foreground">Ana işletmeden aldığınız ve henüz satmadığınız ürünler · toplam {formatNumber(total)} adet</p>
      </div>
      {stock.isLoading ? <PageSkeleton /> : stock.isError ? <ErrorState message={errorMessage(stock.error)} onRetry={() => void stock.refetch()} /> : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <HoldingsTable holdings={stock.data ?? []} loadHistory={portalApi.stockHistory}
            emptyText="Ana işletmeden ürün aldığınızda burada görünür." />
        </div>
      )}
    </div>
  )
}