import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertCircle, ArrowRight, CheckCircle2, FlaskConical, Loader2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { DatePicker, Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useDebounce } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber, formatQuantity } from '@/lib/format'
import { materialTypeLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, productionApi, recipesApi, warehousesApi } from '@/services'
import type { ProductionPreview, RequirementLine } from '@/types'
import { useProductionSettings, useVariant } from '../lib'
import { ShortageAlert, type ShortageItem } from './shared'

const MAX_QUANTITY = 1_000_000

interface NewProductionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Açılışta seçili gelecek varyant (ürün sayfasından "Üret" gibi). */
  initialVariantId?: number | null
}

/**
 * Yeni üretim emri: ürün + adet → reçeteden canlı malzeme ihtiyacı, stok yeterliliği, üretilebilir en fazla adet
 * ve tahmini maliyet. Stok yetmese de planlı emir açılabilir; "hemen üret ve tamamla" yalnız stok yeterliyse.
 */
export function NewProductionDialog({ open, onOpenChange, initialVariantId }: NewProductionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'max-h-[92svh] overflow-y-auto sm:max-w-3xl',
          // Mobilde tam ekran: uzun ihtiyaç listesi rahat kaydırılsın.
          'max-sm:top-0 max-sm:left-0 max-sm:h-svh max-sm:max-h-svh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none',
        )}
      >
        {/* İçerik yalnız diyalog açıkken bağlanır; her açılışta form sıfırdan başlar. */}
        <NewProductionForm initialVariantId={initialVariantId ?? null} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function NewProductionForm({ initialVariantId, onClose }: { initialVariantId: number | null; onClose: () => void }) {
  const navigate = useNavigate()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const settings = useProductionSettings()

  const [variantId, setVariantId] = useState<number | null>(initialVariantId)
  const [quantity, setQuantity] = useState<number | null>(null)
  const [plannedDate, setPlannedDate] = useState<string | null>(null)
  const [sourceId, setSourceId] = useState<number | null>(null)
  const [targetId, setTargetId] = useState<number | null>(null)
  const [notes, setNotes] = useState('')
  const [completeNow, setCompleteNow] = useState(false)
  const [serverShortages, setServerShortages] = useState<ShortageItem[] | null>(null)
  const [quantityError, setQuantityError] = useState<string | null>(null)

  const variant = useVariant(variantId)
  const warehouses = useQuery({ queryKey: [keys.warehouses], queryFn: warehousesApi.list, staleTime: 5 * 60_000 })
  const recipeLookup = useQuery({
    queryKey: [keys.recipes, 'by-variant', variantId],
    queryFn: () => recipesApi.byVariant(variantId!),
    enabled: !!variantId,
  })
  const noRecipe = recipeLookup.data?.recipeId === null

  const quantityValid = quantity !== null && quantity > 0 && quantity <= MAX_QUANTITY
  const debouncedQuantity = useDebounce(quantity, 300)
  const previewInput = { productVariantId: variantId ?? 0, quantity: debouncedQuantity ?? 0, sourceWarehouseId: sourceId }
  const preview = useQuery({
    queryKey: [keys.production, 'preview', previewInput],
    queryFn: () => productionApi.preview(previewInput),
    enabled: !!variantId && debouncedQuantity !== null && debouncedQuantity > 0 && debouncedQuantity <= MAX_QUANTITY && !noRecipe,
    // Aynı ürün için adet değişirken eski önizleme görünür kalsın; ürün değişince temizlensin.
    placeholderData: (prev) => (prev && prev.productVariantId === variantId ? prev : undefined),
    staleTime: 10_000,
  })
  const data: ProductionPreview | undefined = preview.data?.productVariantId === variantId ? preview.data : undefined
  const previewCurrent = !!data && data.quantity === quantity && !preview.isPlaceholderData
  const calculating = quantityValid && (quantity !== debouncedQuantity || preview.isFetching)

  const completeAllowed = previewCurrent && data!.canProduce
  const completeImmediately = completeNow && completeAllowed
  const shortageItems: ShortageItem[] = (data?.lines ?? []).filter((l) => !l.isSufficient).map(toShortage)

  const mutation = useMutation({
    mutationFn: () =>
      productionApi.create({
        productVariantId: variantId!,
        quantity: quantity!,
        sourceWarehouseId: sourceId,
        targetWarehouseId: targetId,
        plannedDate,
        notes: notes.trim() || null,
        completeImmediately,
      }),
    onSuccess: async (order) => {
      if (order.status === 'Completed' && order.batch) {
        toast.success(`${order.orderNo} üretildi — parti ${order.batch.batchNo}`, {
          description: `${formatNumber(order.producedQuantity ?? order.plannedQuantity)} adet ${order.productName} ${order.targetWarehouseName} stoğuna girdi.`,
        })
      } else {
        toast.success(`${order.orderNo} üretim emri oluşturuldu`, {
          description: `${formatNumber(order.plannedQuantity)} adet ${order.productName} · planlanan tarih ${formatDate(order.plannedDate)}`,
        })
      }
      await invalidateBusinessData()
      onClose()
      navigate(`/production/orders/${order.id}`)
    },
    onError: (e) => {
      if (e instanceof ApiError && e.shortages?.length) {
        setServerShortages(e.shortages.map((s, i) => ({ key: i, name: s.itemName, missing: s.missing, unitLabel: s.unit, required: s.required, available: s.available })))
        return
      }
      if (e instanceof ApiError && e.errors) {
        const q = e.errors.quantity?.[0] ?? e.errors.Quantity?.[0]
        if (q) setQuantityError(q)
      }
      toast.error(errorMessage(e))
    },
  })

  // "Hemen tamamla" seçiliyken önizleme yenilenene dek bekle; stok yetmezse düğme etiketi "Üretim emri oluştur"a döner.
  const waitingForPreview = completeNow && !completeAllowed && calculating
  const canSubmit = !!variantId && quantityValid && !noRecipe && !preview.isError && !mutation.isPending && !waitingForPreview
  const activeWarehouses = (warehouses.data ?? []).filter((w) => w.isActive)
  const qtyMessage =
    quantityError ?? (quantity !== null && quantity <= 0 ? 'Üretim miktarı sıfırdan büyük olmalı.' : quantity !== null && quantity > MAX_QUANTITY ? 'Üretim miktarı çok büyük.' : undefined)

  return (
    <>
      <DialogHeader>
        <DialogTitle>Yeni üretim</DialogTitle>
        <DialogDescription>
          Reçeteden malzeme ihtiyacı ve stok yeterliliği anlık hesaplanır. Üretim tamamlanınca malzemeler son kullanma tarihi en yakın
          lottan başlayarak düşülür, parti numarası verilir ve ürün stoğa girer.
        </DialogDescription>
      </DialogHeader>

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSubmit) mutation.mutate()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
          <Field label="Ürün" required>
            <VariantPicker
              value={variantId}
              selectedLabel={variant.data?.displayName ?? null}
              showCost={showCost}
              onChange={(v) => {
                setVariantId(v?.id ?? null)
                setServerShortages(null)
                setCompleteNow(false)
              }}
            />
          </Field>
          <Field label="Adet" required error={qtyMessage}>
            <NumberInput
              value={quantity}
              decimals={0}
              min={0}
              suffix="adet"
              invalid={!!qtyMessage}
              placeholder="0"
              onChange={(v) => {
                setQuantity(v === null ? null : Math.round(v))
                setQuantityError(null)
                setServerShortages(null)
              }}
            />
          </Field>
        </div>

        {/* Önizleme */}
        {variantId && noRecipe ? (
          <Alert className="border-warning/30 bg-warning-soft/60">
            <FlaskConical className="text-warning" />
            <AlertTitle>Bu ürünün reçetesi yok.</AlertTitle>
            <AlertDescription>
              Üretim, reçetedeki malzemelere göre hesaplanır. Önce bu ürün için bir reçete (malzeme listesi) tanımlayın.
              {can(P.RecipesManage) && (
                <Button asChild size="sm" variant="outline" className="mt-2 no-underline!">
                  <Link to={`/production/recipes/new?variantId=${variantId}`}>
                    <FlaskConical /> Reçete oluştur
                  </Link>
                </Button>
              )}
            </AlertDescription>
          </Alert>
        ) : preview.isError && variantId ? (
          <Alert variant="destructive" className="border-danger/30 bg-danger-soft/60">
            <AlertCircle />
            <AlertTitle className="text-danger">Önizleme hesaplanamadı.</AlertTitle>
            <AlertDescription className="text-danger/90">
              {errorMessage(preview.error)}
              {recipeLookup.data?.recipeId && (
                <Link to={`/production/recipes/${recipeLookup.data.recipeId}`} className="mt-1 inline-flex items-center gap-1 font-medium text-danger">
                  Reçeteyi aç <ArrowRight className="size-3.5" />
                </Link>
              )}
            </AlertDescription>
          </Alert>
        ) : !variantId || !quantityValid ? (
          <div className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            {variantId ? 'Adet girin; malzeme ihtiyacı ve stok durumu burada görünür.' : 'Ürün ve adet seçin; malzeme ihtiyacı ve stok durumu burada görünür.'}
          </div>
        ) : !data ? (
          <PreviewSkeleton />
        ) : (
          <div className={cn('space-y-4 transition-opacity', calculating && 'opacity-60')} aria-busy={calculating}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label="Reçete">
                <Link to={`/production/recipes/${data.recipeId}`} className="hover:underline">v{data.recipeVersionNo} (aktif)</Link>
              </Stat>
              <Stat label="Kaynak depo">{data.sourceWarehouseName}</Stat>
              <Stat label="Üretilebilir en fazla">
                {data.maxProducible > 0 && data.maxProducible !== quantity ? (
                  <button
                    type="button"
                    className="text-left font-semibold text-foreground underline decoration-dotted underline-offset-4 hover:decoration-solid"
                    title="Bu adedi yaz"
                    onClick={() => {
                      setQuantity(data.maxProducible)
                      setServerShortages(null)
                    }}
                  >
                    {formatNumber(data.maxProducible)} adet
                  </button>
                ) : (
                  <span className={cn(data.maxProducible === 0 && 'text-danger')}>{formatNumber(data.maxProducible)} adet</span>
                )}
              </Stat>
              {showCost && (
                <Stat label="Tahmini maliyet" hint={`birim ${formatMoney(data.estimatedUnitCost)}`}>
                  {formatMoney(data.estimatedTotalCost)}
                </Stat>
              )}
            </div>

            {data.canProduce ? (
              <div className="flex items-center gap-2 rounded-lg bg-success-soft px-3 py-2 text-sm text-success">
                <CheckCircle2 className="size-4 shrink-0" />
                Tüm malzemeler yeterli.
                {data.maxProducible > (quantity ?? 0) && (
                  <span className="text-success/80">Bu stokla en fazla {formatNumber(data.maxProducible)} adet üretilebilir.</span>
                )}
              </div>
            ) : (
              <ShortageAlert
                items={shortageItems}
                hint={
                  data.maxProducible > 0 ? (
                    <>
                      Mevcut stokla en fazla{' '}
                      <button type="button" className="font-semibold underline" onClick={() => setQuantity(data.maxProducible)}>
                        {formatNumber(data.maxProducible)} adet
                      </button>{' '}
                      üretilebilir. Planlı emir oluşturabilir, malzemeler gelince üretimi tamamlayabilirsiniz.
                    </>
                  ) : (
                    'Mevcut stokla hiç üretilemiyor. Planlı emir oluşturabilir, malzemeler gelince üretimi tamamlayabilirsiniz.'
                  )
                }
              />
            )}

            <RequirementsList lines={data.lines} showCost={showCost} />
          </div>
        )}

        {serverShortages && <ShortageAlert items={serverShortages} hint="Stok, önizlemeden sonra değişmiş olabilir. Adedi azaltın ya da planlı emir oluşturun." />}

        {/* Seçenekler */}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Planlanan tarih" hint="Boşsa bugün">
            <DatePicker value={plannedDate} onChange={setPlannedDate} clearable />
          </Field>
          <Field label="Kaynak depo" hint="Malzemelerin düşüleceği depo">
            <SelectField
              value={sourceId ? String(sourceId) : null}
              onChange={(v) => setSourceId(v ? Number(v) : null)}
              emptyLabel={data && !sourceId ? `Varsayılan (${data.sourceWarehouseName})` : 'Varsayılan depo'}
              options={activeWarehouses.map((w) => ({ value: String(w.id), label: w.name }))}
            />
          </Field>
          <Field label="Hedef depo" hint="Ürünün gireceği depo">
            <SelectField
              value={targetId ? String(targetId) : null}
              onChange={(v) => setTargetId(v ? Number(v) : null)}
              emptyLabel="Varsayılan depo"
              options={activeWarehouses.map((w) => ({ value: String(w.id), label: w.name }))}
            />
          </Field>
        </div>
        <Field label="Notlar">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Örn. Kış sezonu hazırlığı" maxLength={1000} rows={2} />
        </Field>

        <label
          className={cn(
            'flex items-start justify-between gap-4 rounded-lg border p-3.5',
            completeAllowed ? 'cursor-pointer hover:bg-muted/40' : 'cursor-not-allowed opacity-70',
            completeImmediately && 'border-gold/50 bg-gold-soft/40',
          )}
        >
          <span className="min-w-0 space-y-0.5">
            <span className="block text-sm font-medium">Hemen üret ve tamamla</span>
            <span className="block text-xs text-muted-foreground">
              {completeAllowed
                ? `Malzemeler şimdi stoktan düşülür, parti numarası verilir ve ${formatNumber(quantity ?? 0)} adet stoğa girer. SKT: üretimden ${settings.shelfLifeMonths} ay sonra${settings.known ? '' : ' (varsayılan)'}.`
                : previewCurrent
                  ? 'Stok yetersiz olduğu için yalnız planlı emir oluşturulabilir.'
                  : 'Önizleme hesaplanınca seçilebilir.'}
            </span>
          </span>
          <Switch checked={completeImmediately} disabled={!completeAllowed} onCheckedChange={(v) => setCompleteNow(v === true)} />
        </label>

        <DialogFooter className="sticky -bottom-4 z-10 bg-muted">
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={!canSubmit}>
            {mutation.isPending && <Loader2 className="animate-spin" />}
            {completeImmediately ? 'Üret ve tamamla' : 'Üretim emri oluştur'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

function toShortage(l: RequirementLine): ShortageItem {
  return {
    key: l.materialId, name: l.materialName, missing: l.shortage, unitLabel: unitLabels[l.unit], required: l.required, available: l.available,
    materialId: l.materialId,
  }
}

function Stat({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border bg-surface/60 px-3 py-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 truncate text-sm font-semibold tabular">{children}</div>
      {hint && <div className="truncate text-[11px] text-muted-foreground tabular">{hint}</div>}
    </div>
  )
}

function PreviewSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Hesaplanıyor">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-lg" />)}
      </div>
      <Skeleton className="h-40 rounded-lg" />
    </div>
  )
}

/** Gereksinim listesi: sm+ tablo, mobilde kart. Eksik satırlar kırmızı. */
function RequirementsList({ lines, showCost }: { lines: RequirementLine[]; showCost: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg border">
      <table className="hidden w-full text-sm sm:table">
        <thead className="bg-surface/70 text-xs text-muted-foreground uppercase">
          <tr className="border-b">
            <th className="px-3 py-2 text-left font-medium">Malzeme</th>
            <th className="px-3 py-2 text-right font-medium">Birim başı</th>
            <th className="px-3 py-2 text-right font-medium">Gereken</th>
            <th className="px-3 py-2 text-right font-medium">Mevcut</th>
            <th className="px-3 py-2 text-right font-medium">Eksik</th>
            {showCost && <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Maliyet</th>}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => {
            const unit = unitLabels[l.unit]
            return (
              <tr key={l.materialId} className={cn('border-b last:border-0', !l.isSufficient && 'bg-danger-soft/50 text-danger')}>
                <td className="px-3 py-2">
                  <div className="font-medium">{l.materialName}</div>
                  <div className={cn('text-xs', l.isSufficient ? 'text-muted-foreground' : 'text-danger/75')}>
                    {l.materialCode} · {materialTypeLabels[l.materialType]}
                  </div>
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">{formatQuantity(l.perUnit, unit)}</td>
                <td className="px-3 py-2 text-right font-medium whitespace-nowrap">{formatQuantity(l.required, unit)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap">{formatQuantity(l.available, unit)}</td>
                <td className="px-3 py-2 text-right font-medium whitespace-nowrap">{l.shortage > 0 ? formatQuantity(l.shortage, unit) : '—'}</td>
                {showCost && <td className="hidden px-3 py-2 text-right whitespace-nowrap md:table-cell">{formatMoney(l.totalCost)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
      <ul className="divide-y sm:hidden">
        {lines.map((l) => {
          const unit = unitLabels[l.unit]
          return (
            <li key={l.materialId} className={cn('px-3 py-2.5 text-sm', !l.isSufficient && 'bg-danger-soft/50')}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className={cn('truncate font-medium', !l.isSufficient && 'text-danger')}>{l.materialName}</div>
                  <div className="text-xs text-muted-foreground tabular">
                    Gereken {formatQuantity(l.required, unit)} · mevcut {formatQuantity(l.available, unit)}
                  </div>
                </div>
                <span className={cn('shrink-0 text-right text-xs font-medium tabular', l.isSufficient ? 'text-success' : 'text-danger')}>
                  {l.isSufficient ? 'Yeterli' : `Eksik ${formatQuantity(l.shortage, unit)}`}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
