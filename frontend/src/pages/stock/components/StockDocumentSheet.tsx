import { useQuery } from '@tanstack/react-query'
import { ArrowRight, History } from 'lucide-react'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { DetailList } from '@/components/data/layout-blocks'
import { ErrorState } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatMoney, formatNumber } from '@/lib/format'
import { stockDocumentTypeLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, stockApi } from '@/services'
import type { StockDocument, StockDocumentLine } from '@/types'
import { documentTypeTones, qty } from '../stock-utils'
import { KindTag } from './StockBits'

/** Stok belgesi detayı (sağdan açılan panel): başlık bilgileri, kalemler, lot ve maliyet. */
export function StockDocumentSheet({ id, fallback, onOpenChange }: {
  id: number | undefined; fallback?: StockDocument; onOpenChange: (open: boolean) => void
}) {
  return (
    <Sheet open={!!id} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-xl">
        {id ? <DocumentBody id={id} fallback={fallback} /> : null}
      </SheetContent>
    </Sheet>
  )
}

function DocumentBody({ id, fallback }: { id: number; fallback?: StockDocument }) {
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const doc = useQuery({
    queryKey: [keys.stock, 'document', id],
    queryFn: () => stockApi.document(id),
    placeholderData: fallback,
  })
  const d = doc.data

  if (!d) {
    return (
      <>
        <SheetHeader className="border-b p-5">
          <SheetTitle>Stok belgesi</SheetTitle>
          <SheetDescription>{doc.isError ? 'Belge açılamadı.' : 'Yükleniyor…'}</SheetDescription>
        </SheetHeader>
        {doc.isError ? (
          <ErrorState message={errorMessage(doc.error)} onRetry={() => void doc.refetch()} />
        ) : (
          <div className="space-y-3 p-5">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
      </>
    )
  }

  const signed = d.type === 'Adjustment'
  return (
    <>
      <SheetHeader className="border-b p-5 pr-12">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="text-lg tabular">{d.documentNo}</SheetTitle>
          <StatusBadge tone={documentTypeTones[d.type]}>{stockDocumentTypeLabels[d.type]}</StatusBadge>
        </div>
        <SheetDescription>
          {formatDateTime(d.documentDate)}
          {d.createdBy && ` · ${d.createdBy}`}
        </SheetDescription>
      </SheetHeader>

      <div className="space-y-5 p-5">
        <DetailList
          items={[
            {
              // Tek merkez depo: depo yalnız 2.0 öncesi eski transfer belgelerinde (salt okunur arşiv) gösterilir.
              label: 'Eski transfer (arşiv)',
              hidden: d.type !== 'Transfer',
              value: (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  {d.warehouseName} <ArrowRight className="size-3.5 text-muted-foreground" /> {d.targetWarehouseName ?? '—'}
                </span>
              ),
            },
            { label: 'Müşteri', value: d.customerName, hidden: !d.customerName },
            { label: 'Neden', value: d.reason, hidden: !d.reason },
            { label: 'Kalem sayısı', value: formatNumber(d.lineCount) },
            { label: signed ? 'Net maliyet etkisi' : 'Toplam maliyet', value: <span className="tabular">{formatMoney(d.totalCost)}</span>, hidden: !showCost },
            { label: 'Oluşturan', value: d.createdBy },
          ]}
        />
        {d.note && (
          <div className="rounded-lg border bg-surface/60 p-3 text-sm">
            <div className="mb-0.5 text-xs text-muted-foreground">Not</div>
            <p className="whitespace-pre-wrap">{d.note}</p>
          </div>
        )}

        <div>
          <h3 className="mb-2 text-sm font-semibold">Kalemler</h3>
          {d.lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Bu belgede kalem yok.</p>
          ) : (
            <ul className="divide-y rounded-lg border">
              {d.lines.map((line) => (
                <LineRow key={line.id} line={line} signed={signed} showCost={showCost} />
              ))}
            </ul>
          )}
        </div>

        <Button asChild variant="outline" className="w-full sm:w-auto">
          <Link to={`/stock/movements?search=${encodeURIComponent(d.documentNo)}`}>
            <History /> Bu belgenin stok hareketleri
          </Link>
        </Button>
      </div>
    </>
  )
}

function LineRow({ line, signed, showCost }: { line: StockDocumentLine; signed: boolean; showCost: boolean }) {
  const negative = line.quantity < 0
  return (
    <li className="px-3.5 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{line.itemName}</span>
            <KindTag kind={line.kind} />
          </div>
          <div className="mt-0.5 text-xs break-words text-muted-foreground">Lot: {line.lotNo || '—'}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className={cn('text-sm font-medium tabular', signed && (negative ? 'text-danger' : 'text-success'))}>
            {signed ? (negative ? '−' : '+') : ''}
            {qty(Math.abs(line.quantity), line.unit)}
          </div>
          {showCost && (
            <div className="text-xs text-muted-foreground tabular">
              <span className="text-foreground">{formatMoney(line.totalCost)}</span>
              <span className="block">birim {formatMoney(line.unitCost)}</span>
            </div>
          )}
        </div>
      </div>
    </li>
  )
}
