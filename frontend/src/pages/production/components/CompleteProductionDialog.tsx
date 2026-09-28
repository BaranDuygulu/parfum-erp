import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, Layers, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { DatePicker, Field, NumberInput } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { productionApi } from '@/services'
import type { ProductionOrderDetail } from '@/types'
import { useProductionSettings } from '../lib'
import { ShortageAlert, type ShortageItem } from './shared'

interface CompleteProductionDialogProps {
  order: ProductionOrderDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Üretimi tamamla: malzemeler kaynak depodan FEFO ile düşülür, parti (PRF-YYYY-NNNNN) oluşur, sağlam adet hedef depoya girer.
 * Başarıda oluşan parti numarası diyalogda vurgulanır.
 */
export function CompleteProductionDialog({ order, open, onOpenChange }: CompleteProductionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        {/* İçerik yalnız diyalog açıkken bağlanır; her açılışta form sıfırdan başlar. */}
        <CompleteProductionBody order={order} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function CompleteProductionBody({ order, onClose }: { order: ProductionOrderDetail; onClose: () => void }) {
  const navigate = useNavigate()
  const { can } = useAuth()
  const settings = useProductionSettings()
  const [produced, setProduced] = useState<number | null>(order.plannedQuantity)
  const [expiry, setExpiry] = useState<string | null>(null)
  const [notes, setNotes] = useState('')
  const [done, setDone] = useState<ProductionOrderDetail | null>(null)
  const [serverShortages, setServerShortages] = useState<ShortageItem[] | null>(null)

  const mutation = useMutation({
    mutationFn: () => productionApi.complete(order.id, { producedQuantity: produced, expiryDate: expiry, notes: notes.trim() || null }),
    onSuccess: async (result) => {
      setDone(result)
      toast.success(`${result.orderNo} tamamlandı${result.batch ? ` — parti ${result.batch.batchNo}` : ''}`, {
        description: `${formatNumber(result.producedQuantity ?? 0)} adet ${result.targetWarehouseName} stoğuna girdi.`,
      })
      await invalidateBusinessData()
    },
    onError: (e) => {
      if (e instanceof ApiError && e.shortages?.length) {
        setServerShortages(e.shortages.map((s, i) => ({ key: i, name: s.itemName, missing: s.missing, unitLabel: s.unit, required: s.required, available: s.available })))
        return
      }
      toast.error(errorMessage(e))
    },
  })

  const shortages: ShortageItem[] = order.items
    .filter((i) => !i.isSufficient)
    .map((i) => ({ key: i.materialId, materialId: i.materialId, name: i.materialName, missing: i.shortage, unitLabel: unitLabels[i.unit], required: i.required, available: i.available }))
  const waste = produced !== null ? order.plannedQuantity - produced : 0
  const producedError =
    produced === null
      ? undefined
      : produced <= 0 || produced > order.plannedQuantity
        ? `Üretilen sağlam adet 1 ile ${formatNumber(order.plannedQuantity)} arasında olmalı.`
        : undefined
  const canSubmit = order.canProduceNow && produced !== null && !producedError && !mutation.isPending

  return done ? (
    <>
      <DialogHeader>
        <DialogTitle>Üretim tamamlandı</DialogTitle>
        <DialogDescription>{done.orderNo} · {done.productName}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col items-center gap-3 rounded-xl border border-gold/40 bg-gold-soft/50 px-4 py-6 text-center">
        <CheckCircle2 className="size-8 text-success" />
        <div className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Oluşan parti numarası</div>
        <div className="font-mono text-2xl font-semibold tracking-wide text-gold tabular sm:text-3xl">{done.batch?.batchNo ?? '—'}</div>
        <div className="text-sm text-muted-foreground">
          {formatNumber(done.producedQuantity ?? 0)} adet {done.targetWarehouseName} stoğuna girdi
          {done.wasteQuantity ? ` · fire ${formatNumber(done.wasteQuantity)} adet` : ''}
          {done.batch?.expiryDate && ` · SKT ${formatDate(done.batch.expiryDate)}`}
        </div>
        {can(P.CostsView) && done.actualUnitCost !== null && (
          <div className="text-sm">
            Gerçek birim maliyet <span className="font-semibold tabular">{formatMoney(done.actualUnitCost)}</span>
          </div>
        )}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Kapat</Button>
        {done.batch && (
          <Button
            type="button"
            onClick={() => {
              onClose()
              navigate(`/production/batches/${done.batch!.id}`)
            }}
          >
            <Layers /> Partiye git
          </Button>
        )}
      </DialogFooter>
    </>
  ) : (
    <>
      <DialogHeader>
        <DialogTitle>Üretimi tamamla</DialogTitle>
        <DialogDescription>
          {order.orderNo} · {formatNumber(order.plannedQuantity)} adet {order.productName}. Malzemeler {order.sourceWarehouseName} deposundan son
          kullanma tarihi en yakın lottan başlayarak düşülür; ürün {order.targetWarehouseName} stoğuna parti numarasıyla girer.
        </DialogDescription>
      </DialogHeader>

      {!order.canProduceNow && (
        <ShortageAlert items={shortages} hint="Eksik malzemeler tamamlanmadan üretim tamamlanamaz." />
      )}
      {serverShortages && <ShortageAlert items={serverShortages} hint="Stok bu sayfa açıldıktan sonra değişmiş." />}

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSubmit) mutation.mutate()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Üretilen sağlam adet"
            required
            error={producedError}
            hint={waste > 0 ? `${formatNumber(waste)} adet fire olarak kaydedilir.` : 'Planlanan adetin tamamı'}
          >
            <NumberInput
              value={produced}
              decimals={0}
              min={0}
              suffix="adet"
              invalid={!!producedError}
              autoFocus
              onChange={(v) => setProduced(v === null ? null : Math.round(v))}
            />
          </Field>
          <Field
            label="Son kullanma tarihi"
            hint={
              settings.known
                ? `Boşsa bugünden ${settings.shelfLifeMonths} ay sonrası (sistem ayarı).`
                : 'Boşsa sistemdeki ürün raf ömrü kadar sonrası (varsayılan 36 ay).'
            }
          >
            <DatePicker value={expiry} onChange={setExpiry} clearable placeholder="Otomatik" />
          </Field>
        </div>
        <p className={cn('rounded-lg bg-surface px-3 py-2 text-xs text-muted-foreground', waste > 0 && 'bg-warning-soft text-warning')}>
          Malzeme tüketimi planlanan {formatNumber(order.plannedQuantity)} adete göre yapılır; eksik üretilen adet fire sayılır ve partinin birim
          maliyetine yansır.
        </p>
        <Field label="Notlar">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Örn. dolum hattı 2, kalite kontrol onaylı" maxLength={1000} rows={2} />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={!canSubmit}>
            {mutation.isPending && <Loader2 className="animate-spin" />}
            Tamamla ve stoğa al
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
