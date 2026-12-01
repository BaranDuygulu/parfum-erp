import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, Loader2, Truck } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Field, NumberInput } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ApiError, errorMessage, type ProblemDetails } from '@/lib/api'
import { formatCases, formatMoney, formatNumber } from '@/lib/format'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { round2 } from '@/pages/sales/components/list-params'
import { ordersApi } from '@/services'
import type { WholesaleOrderDetail } from '@/types'

type Shortage = NonNullable<ProblemDetails['shortages']>[number]

interface ShipDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  order: WholesaleOrderDetail
}

/**
 * Sevk et: satır başına sevk edilecek adet (varsayılan kalan). Kısmi sevk desteklenir; her sevkiyat bir toptan satış belgesi
 * (fatura) üretir, stok FEFO ile düşer, müşteri carisine vadeli borç yazılır. Stok yetmezse eksikler ekranda listelenir.
 */
export function ShipDialog({ open, onOpenChange, order }: ShipDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        {open && <ShipForm order={order} onClose={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function ShipForm({ order, onClose }: { order: WholesaleOrderDetail; onClose: () => void }) {
  const navigate = useNavigate()
  const pending = order.items.filter((i) => i.remainingQuantity > 0)
  const [qty, setQty] = useState<Record<number, number | null>>(() => Object.fromEntries(pending.map((i) => [i.id, i.remainingQuantity])))
  const [company, setCompany] = useState(order.shippingCompany ?? '')
  const [tracking, setTracking] = useState('')
  // Kargo entegrasyonu yok: demo kayıt varsayılan olarak kapalı (gerçek takip numarasını elle girin).
  const [createShipment, setCreateShipment] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [shortages, setShortages] = useState<Shortage[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  const totalQty = pending.reduce((s, i) => s + (qty[i.id] ?? 0), 0)
  const estimate = pending.reduce((s, i) => s + (i.quantity > 0 ? round2((i.lineTotal * (qty[i.id] ?? 0)) / i.quantity) : 0), 0)
  const partial = pending.some((i) => (qty[i.id] ?? 0) < i.remainingQuantity)

  const setLine = (id: number, v: number | null) => {
    setQty((q) => ({ ...q, [id]: v }))
    setErrors((e) => {
      if (!(id in e) && !e.lines) return e
      const next = { ...e }
      delete next[id]
      delete next.lines
      return next
    })
    setShortages(null)
    setFailure(null)
  }
  const fillAll = () => setQty(Object.fromEntries(pending.map((i) => [i.id, i.remainingQuantity])))
  const fillStock = () => setQty(Object.fromEntries(pending.map((i) => [i.id, Math.max(0, Math.min(i.remainingQuantity, Math.floor(i.availableStock)))])))
  const clearAll = () => setQty(Object.fromEntries(pending.map((i) => [i.id, 0])))

  const mutation = useMutation({
    mutationFn: () =>
      ordersApi.ship(order.id, {
        lines: pending.filter((i) => (qty[i.id] ?? 0) > 0).map((i) => ({ orderItemId: i.id, quantity: qty[i.id]! })),
        shippingCompany: company.trim() || null,
        trackingNumber: tracking.trim() || null,
        createShipment: createShipment && !tracking.trim() && !!company.trim(),
      }),
    onSuccess: async (updated) => {
      const known = new Set(order.shipments.map((s) => s.saleId))
      const created = updated.shipments.find((s) => !known.has(s.saleId))
      toast.success(created ? `Sevkiyat oluşturuldu: ${created.saleNo}` : 'Sevkiyat oluşturuldu', {
        description: created
          ? `${formatNumber(created.quantity)} adet · ${formatMoney(created.grandTotal)}${updated.trackingNumber ? ` · takip ${updated.trackingNumber}` : ''}`
          : undefined,
        action: created ? { label: 'Faturayı aç', onClick: () => navigate(`/sales/${created.saleId}`) } : undefined,
      })
      await invalidateBusinessData()
      onClose()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.shortages?.length) {
        setShortages(e.shortages)
        return
      }
      setFailure(errorMessage(e))
      toast.error(errorMessage(e))
    },
  })

  const submit = () => {
    if (mutation.isPending) return
    const next: Record<string, string> = {}
    for (const i of pending) {
      const v = qty[i.id] ?? 0
      if (!Number.isInteger(v) || v < 0) next[i.id] = 'Adet tam sayı olmalı.'
      else if (v > i.remainingQuantity) next[i.id] = `En fazla ${formatNumber(i.remainingQuantity)} adet sevk edilebilir.`
    }
    if (totalQty <= 0) next.lines = 'Sevk edilecek en az bir ürün için adet girin.'
    setErrors(next)
    if (Object.keys(next).length === 0) mutation.mutate()
  }

  return (
    <form
      noValidate
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <DialogHeader className="pr-8">
        <DialogTitle className="flex items-center gap-2">
          <Truck className="size-4 text-muted-foreground" /> Sevk et · {order.orderNo}
        </DialogTitle>
        <DialogDescription>
          {order.customerName} · {order.warehouseName} deposundan. Her sevkiyat bir toptan satış faturası oluşturur; {order.paymentTermDays} gün vadeli cariye yazılır.
        </DialogDescription>
      </DialogHeader>

      {shortages && (
        <Alert variant="destructive" className="border-danger/30 bg-danger-soft">
          <AlertTriangle />
          <AlertTitle>Stok yetersiz — sevkiyat yapılmadı</AlertTitle>
          <AlertDescription>
            <ul className="mt-1 space-y-1">
              {shortages.map((s) => (
                <li key={s.itemName} className="tabular">
                  <span className="font-medium">{s.itemName}</span>: gereken {formatNumber(s.required)} {s.unit}, kullanılabilir {formatNumber(s.available)} {s.unit},{' '}
                  <span className="font-medium">eksik {formatNumber(s.missing)} {s.unit}</span>
                </li>
              ))}
            </ul>
            <p className="mt-1.5">Adetleri düşürüp kısmi sevk edebilir ya da "Stok kadar" ile mevcut stoğu sevk edebilirsiniz.</p>
          </AlertDescription>
        </Alert>
      )}
      {failure && !shortages && (
        <Alert variant="destructive" className="border-danger/30 bg-danger-soft">
          <AlertTriangle />
          <AlertTitle>Sevkiyat yapılamadı</AlertTitle>
          <AlertDescription>{failure}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">Sevk edilecek miktarlar</span>
          <div className="flex gap-1">
            <Button type="button" variant="ghost" size="xs" onClick={fillAll}>Kalanın tümü</Button>
            <Button type="button" variant="ghost" size="xs" onClick={fillStock}>Stok kadar</Button>
            <Button type="button" variant="ghost" size="xs" onClick={clearAll}>Sıfırla</Button>
          </div>
        </div>
        {errors.lines && <p className="text-xs text-danger">{errors.lines}</p>}
        <ul className="divide-y rounded-lg border">
          {pending.map((i) => {
            const v = qty[i.id] ?? 0
            const stockShort = v > i.availableStock
            return (
              <li key={i.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{i.productName}</div>
                  <div className="text-xs text-muted-foreground tabular">
                    {i.sku} · sipariş {formatNumber(i.quantity)} · sevk edilen {formatNumber(i.shippedQuantity)} · kalan{' '}
                    <span className="font-medium text-foreground">{formatNumber(i.remainingQuantity)}</span>
                  </div>
                  <div className={cn('text-xs tabular', i.availableStock < i.remainingQuantity ? 'text-warning' : 'text-muted-foreground')}>
                    Depo stoğu: {formatNumber(i.availableStock)} adet
                  </div>
                </div>
                <div className="sm:w-40">
                  <NumberInput value={qty[i.id]} decimals={0} min={0} suffix="adet" invalid={!!errors[i.id] || stockShort} onChange={(val) => setLine(i.id, val)} />
                  <p className={cn('mt-1 text-[11px] tabular', errors[i.id] ? 'text-danger' : stockShort ? 'text-warning' : 'text-muted-foreground')}>
                    {errors[i.id] ?? (stockShort ? `Stokta ${formatNumber(i.availableStock)} adet var` : v > 0 ? formatCases(v, i.caseSize) : 'Bu sevkiyatta yok')}
                  </p>
                </div>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kargo firması">
          <Input value={company} onChange={(e) => setCompany(e.target.value)} maxLength={200} placeholder="Örn. Sürat Kargo" />
        </Field>
        <Field label="Takip numarası" hint="Biliniyorsa girin; boşsa kargo kaydı açılarak alınır.">
          <Input value={tracking} onChange={(e) => setTracking(e.target.value)} maxLength={100} placeholder="İsteğe bağlı" />
        </Field>
      </div>
      <label className={cn('flex items-center gap-2 text-sm', (tracking.trim() || !company.trim()) && 'opacity-50')}>
        <Checkbox
          checked={createShipment && !tracking.trim() && !!company.trim()}
          disabled={!!tracking.trim() || !company.trim()}
          onCheckedChange={(v) => setCreateShipment(v === true)}
        />
        Demo kargo kaydı oluştur (kargo firması bağlı değil; gerçek gönderi oluşmaz, takip no "DEMO…" olur)
      </label>

      <DialogFooter className="flex-col sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm">
          <span className="text-muted-foreground">{partial ? 'Kısmi sevk' : 'Tam sevk'} · {formatNumber(totalQty)} adet · tahmini </span>
          <span className="font-semibold tabular">{formatMoney(estimate)}</span>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={mutation.isPending || totalQty <= 0}>
            {mutation.isPending ? <Loader2 className="animate-spin" /> : <Truck />}
            Sevk et
          </Button>
        </div>
      </DialogFooter>
    </form>
  )
}
