import { CheckCircle2, ExternalLink, Printer } from 'lucide-react'
import { Link } from 'react-router'
import { SaleReceipt, printSaleReceipt } from '@/components/sales/SaleReceipt'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatMoney } from '@/lib/format'
import type { PosSaleResult } from '@/types'

interface Props {
  result: PosSaleResult | null
  onClose: () => void
}

/** Satış sonrası: belge no, para üstü, fiş önizleme ve yazdırma. Enter/ESC yeni satışa döner. */
export function SaleCompleteDialog({ result, onClose }: Props) {
  const sale = result?.sale
  return (
    <Dialog open={!!result} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[94svh] overflow-y-auto sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="items-center text-center">
          <CheckCircle2 className="size-12 text-success" />
          <DialogTitle className="text-xl">Satış tamamlandı</DialogTitle>
          <DialogDescription>{sale?.saleNo} · {formatMoney(sale?.grandTotal)}</DialogDescription>
        </DialogHeader>

        {result && result.changeAmount > 0 && (
          <div className="rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-center">
            <div className="text-xs font-medium text-success">Para üstü</div>
            <div className="font-brand text-4xl font-semibold tabular">{formatMoney(result.changeAmount)}</div>
          </div>
        )}

        {sale && (
          <div className="max-h-72 overflow-y-auto rounded-lg border bg-white scrollbar-thin">
            <SaleReceipt sale={sale} changeAmount={result?.changeAmount} />
          </div>
        )}

        <div className="grid gap-2 sm:grid-cols-2">
          <Button variant="outline" onClick={printSaleReceipt}>
            <Printer /> Fişi yazdır
          </Button>
          {sale && (
            <Button variant="outline" asChild>
              <Link to={`/sales/${sale.id}`}>
                <ExternalLink /> Satış detayı
              </Link>
            </Button>
          )}
          <Button size="lg" className="sm:col-span-2" autoFocus onClick={onClose}>
            Yeni satış
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
