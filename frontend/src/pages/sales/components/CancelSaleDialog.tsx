import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, Ban, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Field } from '@/components/forms/fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/api'
import { formatMoney } from '@/lib/format'
import { invalidateBusinessData } from '@/lib/query'
import { salesApi } from '@/services'
import type { SaleDetail } from '@/types'

/**
 * Satış iptali: silinmez; stok lotlarına döner, kasa/POS/banka eksi kayıtla geri alınır, cari kapatılır, denetim kaydına yazılır.
 * Kart ödemesinin kart iadesi POS cihazından ayrıca yapılmalıdır (program kartı iade edemez).
 */
export function CancelSaleDialog({ sale, open, onOpenChange }: { sale: SaleDetail; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [reason, setReason] = useState('')
  const cardAmount = sale.payments.filter((p) => p.method === 'Card').reduce((s, p) => s + p.amount, 0)
  const cashAmount = sale.payments.filter((p) => p.method === 'Cash').reduce((s, p) => s + p.amount, 0)

  const cancel = useMutation({
    mutationFn: () => salesApi.cancel(sale.id, reason.trim()),
    onSuccess: async () => {
      toast.success(`${sale.saleNo} iptal edildi. Stok ve kasa ters kayıtla düzeltildi.`)
      setReason('')
      onOpenChange(false)
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <Dialog open={open} onOpenChange={(o) => !cancel.isPending && onOpenChange(o)}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Satış iptal edilsin mi?</DialogTitle>
          <DialogDescription>{sale.saleNo} · {formatMoney(sale.grandTotal)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <ul className="list-disc space-y-1 pl-5">
            <li>Satış silinmez; durumu "İptal" olur ve raporlardan (ciro, kâr) düşer.</li>
            <li>Ürünler satıldıkları lotlara, aynı maliyetle stoğa geri döner.</li>
            <li>Kasa, POS ve banka hareketleri eksi kayıtla geri alınır{sale.customerId ? '; müşterinin carisi kapatılır' : ''}.</li>
          </ul>
          {cashAmount > 0 && (
            <Alert>
              <AlertDescription>Müşteriye {formatMoney(cashAmount)} nakit iade edin; kasa bu tutar kadar azalacak.</AlertDescription>
            </Alert>
          )}
          {cardAmount > 0 && (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertDescription>
                Kartla alınan {formatMoney(cardAmount)} program tarafından karta iade edilmez. Kart iadesini/iptalini POS cihazından ayrıca
                yapın; işlem Kart İşlemleri ekranında “iade bekliyor” olarak görünür, iade slip numarasıyla orada kapatın.
              </AlertDescription>
            </Alert>
          )}
          <Field label="İptal gerekçesi" htmlFor="cancel-reason" required hint="Denetim kaydına yazılır (örn. Yanlış ürün okutuldu).">
            <Textarea id="cancel-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" size="lg" onClick={() => onOpenChange(false)} disabled={cancel.isPending}>Vazgeç</Button>
          <Button variant="destructive" size="lg" onClick={() => cancel.mutate()} disabled={reason.trim().length < 3 || cancel.isPending}>
            {cancel.isPending ? <Loader2 className="animate-spin" /> : <Ban />} Satışı iptal et
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
