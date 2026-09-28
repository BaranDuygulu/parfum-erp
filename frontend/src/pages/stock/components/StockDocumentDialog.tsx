import { useMutation, useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, ArrowLeftRight, ClipboardCheck, Flame, Gift, Info, ListPlus, Loader2, PackagePlus, Plus, RefreshCw, TestTube2, Trash2,
} from 'lucide-react'
import { useMemo, useRef, useState, type ComponentType } from 'react'
import { toast } from 'sonner'
import { CustomerPicker, MaterialPicker, VariantPicker } from '@/components/forms/EntityPicker'
import { DatePicker, Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ApiError, errorMessage, type ProblemDetails } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { stockDocumentTypeLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, stockApi } from '@/services'
import type { Lot, StockDocument, StockDocumentInput, StockDocumentLineInput, StockDocumentType, StockItem, StockKind, UnitOfMeasure } from '@/types'
import { documentTypeOrder, qty, roundQty, stockItemKey, useWarehouses, useWarehouseStock } from '../stock-utils'
import { KindTag } from './StockBits'

// ---------------- Dış arayüz ----------------

export interface DraftLineInit {
  kind: StockKind
  itemId: number
  label: string
  code?: string | null
  unit: UnitOfMeasure
  quantity?: number | null
  lotId?: number | null
}

export interface StockDocumentDraft {
  type?: StockDocumentType
  /** Sayım düzeltmesinde "sayılan miktarı gir" modu (varsayılan açık). */
  countMode?: boolean
  warehouseId?: number
  reason?: string
  lines?: DraftLineInit[]
}

interface StockDocumentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial?: StockDocumentDraft
  onCreated?: (doc: StockDocument) => void
}

/**
 * Yeni stok belgesi: açılış (giriş), transfer, sayım/düzeltme, fire, numune, hediye.
 * Sayım modunda kullanıcı sayılan miktarı girer; sistemdeki miktarla farkı (+/−) hesaplanıp belge fark miktarıyla gönderilir.
 */
export function StockDocumentDialog({ open, onOpenChange, initial, onCreated }: StockDocumentDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] gap-5 overflow-y-auto p-4 sm:max-w-4xl sm:p-6">
        {/* İçerik her açılışta yeniden oluşur (Radix kapalıyken içeriği kaldırır) — durum sıfırlaması için efekt gerekmez. */}
        <StockDocumentForm
          initial={initial}
          onCancel={() => onOpenChange(false)}
          onCreated={(doc) => {
            onOpenChange(false)
            onCreated?.(doc)
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

// ---------------- Tanımlar ----------------

const typeMeta: Record<StockDocumentType, { description: string; icon: ComponentType<{ className?: string }> }> = {
  Opening: { description: 'İlk kez ya da faturasız giren stok', icon: PackagePlus },
  Transfer: { description: 'Stoğu başka depoya taşı', icon: ArrowLeftRight },
  Adjustment: { description: 'Sayım farkı ya da hatalı kayıt', icon: ClipboardCheck },
  Waste: { description: 'Kırık, bozuk, SKT’si geçen', icon: Flame },
  Sample: { description: 'Tester / numune çıkışı', icon: TestTube2 },
  Gift: { description: 'Ücretsiz verilen ürün', icon: Gift },
}

const reasonPresets: Record<StockDocumentType, string[]> = {
  Opening: ['Açılış stoğu', 'Faturasız giriş'],
  Transfer: ['Mağaza ikmali', 'Depo düzenlemesi'],
  Adjustment: ['Dönem sonu sayımı', 'Sayım farkı', 'Hatalı kayıt düzeltmesi'],
  Waste: ['Kırık / hasarlı', 'SKT geçti', 'Tester (açılmış ürün)', 'Nem / depolama hasarı'],
  Sample: ['Mağaza tester', 'Müşteri numunesi'],
  Gift: ['Kampanya hediyesi', 'Müşteri memnuniyeti'],
}

type AdjustMode = 'count' | 'direct'
type Direction = 'in' | 'out'
/** Satırın gösterim biçimi. */
type LineMode = 'count' | 'entry' | 'adjust' | 'exit' | 'transfer'

interface DraftLine {
  key: string
  kind: StockKind
  itemId: number | null
  label: string | null
  code: string | null
  unit: UnitOfMeasure
  quantity: number | null
  direction: Direction
  counted: number | null
  lotId: number | null
  lotNo: string
  expiryDate: string | null
  unitCost: number | null
}

interface FormErrors {
  type?: string
  warehouseId?: string
  targetWarehouseId?: string
  reason?: string
  form?: string
  lines: Record<string, string>
}

type Shortage = NonNullable<ProblemDetails['shortages']>[number]

let keySeq = 0
const newKey = () => `line-${++keySeq}`

function emptyLine(kind: StockKind = 'product'): DraftLine {
  return {
    key: newKey(), kind, itemId: null, label: null, code: null, unit: 'Piece', quantity: null, direction: 'out', counted: null, lotId: null,
    lotNo: '', expiryDate: null, unitCost: null,
  }
}

function fromInit(init: DraftLineInit): DraftLine {
  return {
    ...emptyLine(init.kind), itemId: init.itemId, label: init.label, code: init.code ?? null, unit: init.unit, quantity: init.quantity ?? null,
    lotId: init.lotId ?? null,
  }
}

/** Backend'de SKT'si geçmiş lottan çıkışa izin verilen türler (fire ve sayım eksiği). Numune/hediyede geçmiş lot kullanılamaz. */
const expiredAllowed = (type: StockDocumentType) => type === 'Waste' || type === 'Adjustment'

function lineModeOf(type: StockDocumentType | null, adjustMode: AdjustMode): LineMode {
  if (type === 'Adjustment') return adjustMode === 'count' ? 'count' : 'adjust'
  if (type === 'Opening') return 'entry'
  if (type === 'Transfer') return 'transfer'
  return 'exit'
}

// ---------------- Form ----------------

function StockDocumentForm({ initial, onCancel, onCreated }: {
  initial?: StockDocumentDraft; onCancel: () => void; onCreated: (doc: StockDocument) => void
}) {
  const { can } = useAuth()
  const canCost = can(P.CostsView)
  const warehouses = useWarehouses()
  const active = useMemo(() => (warehouses.data ?? []).filter((w) => w.isActive), [warehouses.data])

  const [type, setType] = useState<StockDocumentType | null>(initial?.type ?? null)
  const [adjustMode, setAdjustMode] = useState<AdjustMode>(initial?.countMode === false ? 'direct' : 'count')
  const [warehouseChoice, setWarehouseChoice] = useState<number | null>(initial?.warehouseId ?? null)
  const [targetWarehouseId, setTargetWarehouseId] = useState<number | null>(null)
  const [customer, setCustomer] = useState<{ id: number; label: string } | null>(null)
  const [reason, setReason] = useState(initial?.reason ?? '')
  const [note, setNote] = useState('')
  const [lines, setLines] = useState<DraftLine[]>(() => (initial?.lines?.length ? initial.lines.map(fromInit) : [emptyLine()]))
  const [errors, setErrors] = useState<FormErrors>({ lines: {} })
  const [shortage, setShortage] = useState<{ message: string; items: Shortage[] } | null>(null)
  const submittedKeys = useRef<string[]>([])
  const rootRef = useRef<HTMLDivElement>(null)
  /** Uzun sayım listesinde hata/uyarı görünür alanın dışında kalmasın. */
  const revealFirstError = () =>
    requestAnimationFrame(() => rootRef.current?.querySelector('[data-error], p.text-danger')?.scrollIntoView({ block: 'center', behavior: 'smooth' }))

  const defaultWarehouseId = (active.find((w) => w.type === 'Main') ?? active[0])?.id ?? null
  const warehouseId = warehouseChoice ?? defaultWarehouseId
  const stockMap = useWarehouseStock(warehouseId)
  const mode = lineModeOf(type, adjustMode)
  const reasonRequired = type === 'Waste' || type === 'Adjustment'

  const stockOf = (line: DraftLine): StockItem | undefined =>
    line.itemId ? stockMap.data?.get(stockItemKey(line.kind, line.itemId)) : undefined

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)))
    if (errors.lines[key]) setErrors((e) => ({ ...e, lines: { ...e.lines, [key]: '' } }))
  }
  const removeLine = (key: string) => setLines((prev) => (prev.length === 1 ? [emptyLine(prev[0].kind)] : prev.filter((l) => l.key !== key)))
  const addLine = () => setLines((prev) => [...prev, emptyLine(prev.at(-1)?.kind ?? 'product')])

  const changeWarehouse = (id: number | null) => {
    setWarehouseChoice(id)
    // Lot seçimleri depoya özeldir.
    setLines((prev) => prev.map((l) => ({ ...l, lotId: null })))
    if (id && id === targetWarehouseId) setTargetWarehouseId(null)
  }

  /** Sayım modunda depodaki stoklu kalemleri listeye ekler (zaten ekli olanlar atlanır). */
  const addWarehouseItems = (filter: 'all' | StockKind) => {
    const items = [...(stockMap.data?.values() ?? [])].filter((i) => i.quantity !== 0 && (filter === 'all' || i.kind === filter))
    const existing = new Set(lines.filter((l) => l.itemId).map((l) => stockItemKey(l.kind, l.itemId!)))
    const added = items
      .filter((i) => !existing.has(stockItemKey(i.kind, i.itemId)))
      .map((i) => fromInit({ kind: i.kind, itemId: i.itemId, label: i.name, code: i.code, unit: i.unit }))
    if (added.length === 0) {
      toast.info('Eklenecek yeni kalem yok; depodaki stoklu kalemlerin hepsi listede.')
      return
    }
    setLines((prev) => [...prev.filter((l) => l.itemId), ...added])
    toast.success(`${formatNumber(added.length)} kalem sayım listesine eklendi.`)
  }

  // ---- Sayım özeti ----
  const countSummary = useMemo(() => {
    if (mode !== 'count') return null
    let counted = 0
    let diffLines = 0
    let value = 0
    for (const l of lines) {
      if (!l.itemId || l.counted === null) continue
      const item = stockMap.data?.get(stockItemKey(l.kind, l.itemId))
      if (!item) continue
      counted++
      const diff = roundQty(l.counted - item.quantity)
      if (diff !== 0) {
        diffLines++
        value += diff * (item.unitCost ?? 0)
      }
    }
    return { counted, diffLines, value }
  }, [mode, lines, stockMap.data])

  // ---- Doğrulama + gönderim verisi ----
  const build = (): { errors: FormErrors; input: StockDocumentInput | null; keys: string[] } => {
    const e: FormErrors = { lines: {} }
    if (!type) e.type = 'Belge türünü seçin.'
    if (!warehouseId) e.warehouseId = 'Depo seçin.'
    if (type === 'Transfer') {
      if (!targetWarehouseId) e.targetWarehouseId = 'Hedef depoyu seçin.'
      else if (targetWarehouseId === warehouseId) e.targetWarehouseId = 'Kaynak ve hedef depo aynı olamaz.'
    }
    if (reasonRequired && !reason.trim()) e.reason = type === 'Waste' ? 'Fire nedenini yazın.' : 'Düzeltme nedenini yazın.'

    const hasItems = lines.some((l) => l.itemId)
    const payload: StockDocumentLineInput[] = []
    const payloadKeys: string[] = []
    for (const l of lines) {
      if (!l.itemId) {
        // Tamamen boş satır, başka dolu satır varsa sessizce atlanır.
        if (hasItems && l.quantity === null && l.counted === null) continue
        e.lines[l.key] = 'Ürün veya malzeme seçin.'
        continue
      }
      const base: StockDocumentLineInput = l.kind === 'product' ? { productVariantId: l.itemId, quantity: 0 } : { materialId: l.itemId, quantity: 0 }
      if (mode === 'count') {
        if (l.counted === null) continue // sayılmayan satır gönderilmez
        if (l.counted < 0) {
          e.lines[l.key] = 'Sayılan miktar negatif olamaz.'
          continue
        }
        const item = stockOf(l)
        if (!item) {
          e.form = 'Depodaki mevcut miktarlar yükleniyor; birkaç saniye sonra tekrar deneyin.'
          continue
        }
        const diff = roundQty(l.counted - item.quantity)
        if (diff === 0) continue // fark yoksa gönderilmez
        payload.push({ ...base, quantity: diff })
        payloadKeys.push(l.key)
        continue
      }
      if (!l.quantity || l.quantity <= 0) {
        e.lines[l.key] = 'Miktar sıfırdan büyük olmalı.'
        continue
      }
      const quantity = roundQty(l.quantity)
      if (mode === 'entry') {
        payload.push({
          ...base, quantity, unitCost: canCost ? l.unitCost : null, lotNo: l.lotNo.trim() || null, expiryDate: l.expiryDate,
        })
      } else if (mode === 'adjust') {
        if (l.direction === 'out') payload.push({ ...base, quantity: -quantity, lotId: l.lotId })
        else if (l.lotId) payload.push({ ...base, quantity, lotId: l.lotId })
        else payload.push({ ...base, quantity, unitCost: canCost ? l.unitCost : null, lotNo: l.lotNo.trim() || null, expiryDate: l.expiryDate })
      } else if (mode === 'exit') {
        payload.push({ ...base, quantity, lotId: l.lotId })
      } else {
        payload.push({ ...base, quantity })
      }
      payloadKeys.push(l.key)
    }

    if (!hasItems) e.form = 'En az bir kalem ekleyin.'
    else if (payload.length === 0 && Object.values(e.lines).every((v) => !v) && !e.form) {
      e.form = mode === 'count'
        ? 'Kaydedilecek sayım farkı yok: girilen sayımlar sistemdeki miktarla aynı ya da hiç sayım girilmedi.'
        : 'En az bir kalem ekleyin.'
    }

    const valid = !e.type && !e.warehouseId && !e.targetWarehouseId && !e.reason && !e.form && Object.values(e.lines).every((v) => !v)
    if (!valid || !type || !warehouseId) return { errors: e, input: null, keys: payloadKeys }
    return {
      errors: e,
      keys: payloadKeys,
      input: {
        type,
        warehouseId,
        targetWarehouseId: type === 'Transfer' ? targetWarehouseId : null,
        customerId: type === 'Sample' || type === 'Gift' ? customer?.id ?? null : null,
        reason: reason.trim() || null,
        note: note.trim() || null,
        lines: payload,
      },
    }
  }

  const mutation = useMutation({
    mutationFn: (input: StockDocumentInput) => stockApi.createDocument(input),
    onSuccess: async (doc) => {
      toast.success(`${doc.documentNo} kaydedildi`, {
        description: `${stockDocumentTypeLabels[doc.type]} · ${formatNumber(doc.lineCount)} kalem${doc.totalCost !== null ? ` · ${formatMoney(doc.totalCost)}` : ''}`,
      })
      await invalidateBusinessData()
      onCreated(doc)
    },
    onError: (error) => {
      if (error instanceof ApiError && error.shortages?.length) {
        setShortage({ message: error.message, items: error.shortages })
        revealFirstError()
        return
      }
      if (error instanceof ApiError && error.errors) {
        const next: FormErrors = { lines: {} }
        for (const [field, messages] of Object.entries(error.errors)) {
          const message = messages[0]
          const lineMatch = /^lines\[(\d+)\]/i.exec(field)
          if (lineMatch) {
            const key = submittedKeys.current[Number(lineMatch[1])]
            if (key) next.lines[key] = message
          } else if (field === 'warehouseId') next.warehouseId = message
          else if (field === 'targetWarehouseId') next.targetWarehouseId = message
          else if (field === 'reason') next.reason = message
          else next.form = message
        }
        setErrors(next)
        revealFirstError()
      }
      toast.error(errorMessage(error))
    },
  })

  const submit = () => {
    const result = build()
    setErrors(result.errors)
    setShortage(null)
    if (!result.input) {
      revealFirstError()
      return
    }
    submittedKeys.current = result.keys
    mutation.mutate(result.input)
  }

  const title = type === 'Adjustment' && adjustMode === 'count' ? 'Sayım' : type ? stockDocumentTypeLabels[type] : 'Yeni stok belgesi'
  const lineCount = lines.filter((l) => l.itemId).length

  return (
    <div ref={rootRef} className="contents">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>
          Belge kaydedildiğinde stok hareketleri anında oluşur ve hareket defterine değiştirilemez olarak yazılır.
        </DialogDescription>
      </DialogHeader>

      {/* 1) Tür */}
      <section className="space-y-2">
        <h3 className="text-[0.8rem] font-medium">
          Belge türü <span className="text-danger">*</span>
        </h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Belge türü">
          {documentTypeOrder.map((t) => {
            const meta = typeMeta[t]
            const Icon = meta.icon
            const selected = type === t
            return (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setType(t)
                  setErrors((e) => ({ ...e, type: undefined, reason: undefined }))
                  setShortage(null)
                }}
                className={cn(
                  'flex items-start gap-2.5 rounded-lg border bg-card p-2.5 text-left transition-colors hover:bg-muted/50',
                  selected && 'border-foreground/60 bg-surface ring-1 ring-foreground/20',
                )}
              >
                <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground', selected && 'bg-primary text-primary-foreground')}>
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm leading-tight font-medium">{stockDocumentTypeLabels[t]}</span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">{meta.description}</span>
                </span>
              </button>
            )
          })}
        </div>
        {errors.type && <p className="text-xs text-danger">{errors.type}</p>}
      </section>

      {type && (
        <>
          {type === 'Adjustment' && (
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={adjustMode}
              onValueChange={(v) => v && setAdjustMode(v as AdjustMode)}
              className="w-full bg-card sm:w-auto"
            >
              <ToggleGroupItem value="count" className="flex-1 px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
                <ClipboardCheck /> Sayım (sayılan miktarı gir)
              </ToggleGroupItem>
              <ToggleGroupItem value="direct" className="flex-1 px-3 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
                Doğrudan düzeltme (+/−)
              </ToggleGroupItem>
            </ToggleGroup>
          )}

          {/* 2) Depo, müşteri, neden */}
          <section className="grid gap-4 sm:grid-cols-2">
            <Field label={type === 'Transfer' ? 'Kaynak depo' : 'Depo'} required error={errors.warehouseId}>
              <SelectField
                value={warehouseId ? String(warehouseId) : null}
                onChange={(v) => changeWarehouse(v ? Number(v) : null)}
                placeholder={warehouses.isLoading ? 'Depolar yükleniyor…' : 'Depo seçin'}
                options={active.map((w) => ({ value: String(w.id), label: w.name }))}
              />
            </Field>
            {type === 'Transfer' && (
              <Field label="Hedef depo" required error={errors.targetWarehouseId}>
                <SelectField
                  value={targetWarehouseId ? String(targetWarehouseId) : null}
                  onChange={(v) => {
                    setTargetWarehouseId(v ? Number(v) : null)
                    setErrors((e) => ({ ...e, targetWarehouseId: undefined }))
                  }}
                  placeholder="Hedef depo seçin"
                  options={active.filter((w) => w.id !== warehouseId).map((w) => ({ value: String(w.id), label: w.name }))}
                />
              </Field>
            )}
            {(type === 'Sample' || type === 'Gift') && (
              <Field label="Kime verildi" hint="İsteğe bağlı; müşteri kartında görünür.">
                <CustomerPicker
                  value={customer?.id ?? null}
                  selectedLabel={customer?.label}
                  placeholder="Müşteri seçin (isteğe bağlı)"
                  onChange={(c) => setCustomer(c ? { id: c.id, label: c.displayName } : null)}
                />
              </Field>
            )}
            <Field
              label={type === 'Waste' ? 'Fire nedeni' : type === 'Adjustment' ? 'Düzeltme nedeni' : 'Açıklama'}
              required={reasonRequired}
              error={errors.reason}
            >
              <Input
                value={reason}
                maxLength={200}
                placeholder={reasonRequired ? 'Örn. ' + reasonPresets[type][0] : 'İsteğe bağlı'}
                onChange={(e) => {
                  setReason(e.target.value)
                  if (errors.reason) setErrors((x) => ({ ...x, reason: undefined }))
                }}
              />
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {reasonPresets[type].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setReason(r)
                      setErrors((x) => ({ ...x, reason: undefined }))
                    }}
                    className="rounded-full border bg-card px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    {r}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Not" className={cn(type !== 'Transfer' && type !== 'Sample' && type !== 'Gift' && 'sm:col-span-2')}>
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={2} placeholder="İsteğe bağlı açıklama" className="min-h-9" />
            </Field>
          </section>

          {/* 3) Kalemler */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Kalemler</h3>
                <p className="text-xs text-muted-foreground">
                  {mode === 'count'
                    ? 'Sayılan miktarı girin; fark otomatik hesaplanır. Boş bıraktığınız ve farkı olmayan satırlar kaydedilmez.'
                    : mode === 'transfer'
                      ? 'Lotlar SKT sırasına göre otomatik seçilir; lot numarası, SKT ve maliyet hedef depoya aynen taşınır.'
                      : mode === 'exit'
                        ? 'Lot seçmezseniz çıkış SKT’si en yakın lottan başlar (FEFO).'
                        : mode === 'entry'
                          ? 'Her satır yeni bir lot olarak stoğa girer.'
                          : 'Fazla: stoğa ekler. Eksik: stoktan düşer (lot seçilmezse FEFO).'}
                </p>
              </div>
              {mode === 'count' && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => void stockMap.refetch()} disabled={!warehouseId || stockMap.isFetching}>
                    <RefreshCw className={cn(stockMap.isFetching && 'animate-spin')} /> Miktarları yenile
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="sm" disabled={!warehouseId || !stockMap.data}>
                        <ListPlus /> Depodaki kalemleri ekle
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => addWarehouseItems('all')}>Stoktaki tüm kalemler</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => addWarehouseItems('product')}>Yalnız mamuller</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => addWarehouseItems('material')}>Yalnız malzemeler</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              )}
            </div>

            {mode === 'count' && lineCount > 0 && (
              <div className="hidden grid-cols-[minmax(0,1fr)_8rem_9rem_7.5rem_2rem] gap-3 px-3 text-xs font-medium text-muted-foreground md:grid">
                <span>Kalem</span>
                <span className="text-right">Sistemde</span>
                <span>Sayılan</span>
                <span className="text-right">Fark</span>
                <span />
              </div>
            )}

            <ul className={cn(mode === 'count' ? 'space-y-1.5' : 'space-y-2.5')}>
              {lines.map((line, index) => (
                <li key={line.key}>
                  {mode === 'count' ? (
                    <CountLine
                      line={line}
                      item={stockOf(line)}
                      stockLoading={stockMap.isLoading}
                      warehouseId={warehouseId}
                      error={errors.lines[line.key]}
                      onChange={(patch) => updateLine(line.key, patch)}
                      onPick={(patch) => {
                        const exists =
                          !!patch.itemId && lines.some((l) => l.key !== line.key && l.kind === patch.kind && l.itemId === patch.itemId)
                        if (exists) {
                          toast.error('Bu kalem sayım listesinde zaten var.')
                          return
                        }
                        updateLine(line.key, patch)
                      }}
                      onRemove={() => removeLine(line.key)}
                    />
                  ) : (
                    <EditLine
                      index={index}
                      line={line}
                      type={type}
                      mode={mode}
                      item={stockOf(line)}
                      warehouseId={warehouseId}
                      canCost={canCost}
                      error={errors.lines[line.key]}
                      onChange={(patch) => updateLine(line.key, patch)}
                      onRemove={() => removeLine(line.key)}
                    />
                  )}
                </li>
              ))}
            </ul>

            <Button type="button" variant="outline" size="sm" onClick={addLine}>
              <Plus /> Satır ekle
            </Button>
          </section>

          {shortage && <ShortageAlert message={shortage.message} items={shortage.items} />}
          {errors.form && (
            <Alert variant="destructive" data-error>
              <AlertTriangle />
              <AlertDescription className="text-danger">{errors.form}</AlertDescription>
            </Alert>
          )}
        </>
      )}

      <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-col gap-3 border-t bg-popover px-4 py-3 sm:-mx-6 sm:-mb-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="min-w-0 text-xs text-muted-foreground">
          {countSummary ? (
            <span className="tabular">
              {formatNumber(countSummary.counted)} kalem sayıldı · <span className="font-medium text-foreground">{formatNumber(countSummary.diffLines)} kalemde fark</span>
              {canCost && countSummary.diffLines > 0 && (
                <>
                  {' '}· tahmini değer etkisi{' '}
                  <span className={cn('font-medium', countSummary.value < 0 ? 'text-danger' : 'text-success')}>
                    {countSummary.value > 0 ? '+' : ''}
                    {formatMoney(countSummary.value)}
                  </span>
                </>
              )}
            </span>
          ) : type ? (
            <span className="tabular">{formatNumber(lineCount)} kalem</span>
          ) : null}
        </div>
        <div className="flex gap-2 sm:shrink-0">
          <Button type="button" variant="outline" className="flex-1 sm:flex-none" onClick={onCancel}>
            Vazgeç
          </Button>
          <Button type="button" className="flex-1 sm:flex-none" disabled={!type || mutation.isPending} onClick={submit}>
            {mutation.isPending && <Loader2 className="animate-spin" />}
            {mode === 'count' && type ? 'Sayım farklarını kaydet' : 'Belgeyi kaydet'}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ---------------- Satırlar ----------------

function ItemPicker({ line, warehouseId, canCost, invalid, onPick }: {
  line: DraftLine; warehouseId: number | null; canCost: boolean; invalid?: boolean
  onPick: (patch: Partial<DraftLine>) => void
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
      <ToggleGroup
        type="single"
        variant="outline"
        size="lg"
        value={line.kind}
        onValueChange={(v) => v && v !== line.kind && onPick({ kind: v as StockKind, itemId: null, label: null, code: null, unit: 'Piece', lotId: null })}
        className="shrink-0 self-start bg-card"
        aria-label="Kalem türü"
      >
        <ToggleGroupItem value="product" className="px-2.5 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Ürün</ToggleGroupItem>
        <ToggleGroupItem value="material" className="px-2.5 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Malzeme</ToggleGroupItem>
      </ToggleGroup>
      <div className="min-w-0 flex-1">
        {line.kind === 'product' ? (
          <VariantPicker
            value={line.itemId}
            selectedLabel={line.label}
            warehouseId={warehouseId}
            showCost={canCost}
            invalid={invalid}
            onChange={(v) => v && onPick({ kind: 'product', itemId: v.id, label: v.displayName, code: v.sku, unit: 'Piece', lotId: null })}
          />
        ) : (
          <MaterialPicker
            value={line.itemId}
            selectedLabel={line.label}
            invalid={invalid}
            onChange={(m) => m && onPick({ kind: 'material', itemId: m.id, label: m.name, code: m.code, unit: m.unit, lotId: null })}
          />
        )}
      </div>
    </div>
  )
}

function CountLine({ line, item, stockLoading, warehouseId, error, onChange, onPick, onRemove }: {
  line: DraftLine; item: StockItem | undefined; stockLoading: boolean; warehouseId: number | null; error?: string
  onChange: (patch: Partial<DraftLine>) => void; onPick: (patch: Partial<DraftLine>) => void; onRemove: () => void
}) {
  const system = item?.quantity
  const diff = line.counted !== null && system !== undefined ? roundQty(line.counted - system) : null
  const decimals = line.unit === 'Piece' ? 0 : 3
  return (
    <div className={cn('rounded-lg border bg-card px-3 py-2.5', error && 'border-danger/50')}>
      {!line.itemId ? (
        <div className="flex items-start gap-2">
          <ItemPicker line={line} warehouseId={warehouseId} canCost={false} invalid={!!error} onPick={onPick} />
          <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Satırı sil">
            <Trash2 />
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 items-center gap-x-3 gap-y-2 md:grid-cols-[minmax(0,1fr)_8rem_9rem_7.5rem_2rem]">
          <div className="col-span-2 flex min-w-0 items-center gap-2 md:col-span-1">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-medium">{line.label}</span>
                <KindTag kind={line.kind} />
              </div>
              {line.code && <div className="truncate text-xs text-muted-foreground">{line.code}</div>}
            </div>
            <Button type="button" variant="ghost" size="icon-sm" className="md:hidden" onClick={onRemove} aria-label="Satırı sil">
              <Trash2 />
            </Button>
          </div>
          <div className="text-sm md:text-right">
            <span className="text-xs text-muted-foreground md:hidden">Sistemde: </span>
            {system !== undefined ? (
              <span className="tabular">{qty(system, line.unit)}</span>
            ) : stockLoading ? (
              <span className="text-xs text-muted-foreground">yükleniyor…</span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>
          <NumberInput
            value={line.counted}
            onChange={(v) => onChange({ counted: v })}
            decimals={decimals}
            min={0}
            suffix={unitLabels[line.unit]}
            placeholder="Sayılan"
            invalid={!!error}
            className="col-span-1"
          />
          <div className="text-right text-sm font-medium tabular">
            <span className="mr-1 text-xs font-normal text-muted-foreground md:hidden">Fark:</span>
            {diff === null ? (
              <span className="text-xs font-normal text-muted-foreground">Sayılmadı</span>
            ) : diff === 0 ? (
              <span className="font-normal text-muted-foreground">Eşit</span>
            ) : (
              <span className={diff > 0 ? 'text-success' : 'text-danger'}>
                {diff > 0 ? '+' : '−'}
                {qty(Math.abs(diff), line.unit)}
              </span>
            )}
          </div>
          <Button type="button" variant="ghost" size="icon-sm" className="hidden md:inline-flex" onClick={onRemove} aria-label="Satırı sil">
            <Trash2 />
          </Button>
        </div>
      )}
      {error && <p className="mt-1.5 text-xs text-danger">{error}</p>}
    </div>
  )
}

function EditLine({ index, line, type, mode, item, warehouseId, canCost, error, onChange, onRemove }: {
  index: number; line: DraftLine; type: StockDocumentType | null; mode: LineMode; item: StockItem | undefined; warehouseId: number | null
  canCost: boolean; error?: string; onChange: (patch: Partial<DraftLine>) => void; onRemove: () => void
}) {
  const unit = unitLabels[line.unit]
  const decimals = line.unit === 'Piece' ? 0 : 3
  const isOut = mode === 'exit' || mode === 'transfer' || (mode === 'adjust' && line.direction === 'out')
  const wantsLots = !!line.itemId && !!warehouseId && (mode === 'exit' || mode === 'adjust')
  const lots = useQuery({
    queryKey: [keys.stock, 'lots', 'line', line.kind, line.itemId, warehouseId],
    queryFn: () =>
      stockApi.lots({
        productVariantId: line.kind === 'product' ? line.itemId! : undefined,
        materialId: line.kind === 'material' ? line.itemId! : undefined,
        warehouseId: warehouseId!,
        pageSize: 100,
      }),
    enabled: wantsLots,
    staleTime: 15_000,
  })
  const selectedLot = lots.data?.items.find((l) => l.id === line.lotId)
  const newLotFields = mode === 'entry' || (mode === 'adjust' && line.direction === 'in' && !line.lotId)
  const onHand = item?.quantity
  const overdraw = isOut && line.quantity !== null && (selectedLot ? line.quantity > selectedLot.remainingQuantity : onHand !== undefined && line.quantity > onHand)

  return (
    <div className={cn('rounded-lg border bg-card p-3', error && 'border-danger/50')}>
      <div className="flex items-start gap-2">
        <span className="mt-1.5 hidden w-5 shrink-0 text-xs text-muted-foreground tabular sm:block">{index + 1}.</span>
        <ItemPicker line={line} warehouseId={warehouseId} canCost={canCost} invalid={!!error && !line.itemId} onPick={onChange} />
        <Button type="button" variant="ghost" size="icon-sm" onClick={onRemove} aria-label="Satırı sil">
          <Trash2 />
        </Button>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:pl-7">
        {mode === 'adjust' && (
          <Field label="Yön">
            <ToggleGroup
              type="single"
              variant="outline"
              size="lg"
              value={line.direction}
              onValueChange={(v) => v && onChange({ direction: v as Direction, lotId: null })}
              className="w-full bg-card"
            >
              <ToggleGroupItem value="in" className="flex-1 data-[state=on]:bg-success-soft data-[state=on]:text-success">Fazla (+)</ToggleGroupItem>
              <ToggleGroupItem value="out" className="flex-1 data-[state=on]:bg-danger-soft data-[state=on]:text-danger">Eksik (−)</ToggleGroupItem>
            </ToggleGroup>
          </Field>
        )}

        <Field
          label="Miktar"
          required
          hint={
            onHand !== undefined && mode !== 'entry' ? (
              <span className={cn(overdraw && 'text-warning')}>
                {selectedLot ? `Seçili lotta ${qty(selectedLot.remainingQuantity, line.unit)}` : `Depoda ${qty(onHand, line.unit)}`}
                {overdraw && ' — yetersiz olabilir'}
              </span>
            ) : undefined
          }
        >
          <NumberInput value={line.quantity} onChange={(v) => onChange({ quantity: v })} decimals={decimals} min={0} suffix={unit} invalid={!!error && !!line.itemId} />
        </Field>

        {(mode === 'exit' || mode === 'adjust') && (
          <Field label={mode === 'adjust' && line.direction === 'in' ? 'Lot' : 'Lot (isteğe bağlı)'}>
            <LotSelect
              lots={lots.data?.items}
              loading={lots.isLoading && wantsLots}
              disabled={!line.itemId || !warehouseId}
              value={line.lotId}
              autoLabel={mode === 'adjust' && line.direction === 'in' ? 'Yeni lot oluştur' : 'Otomatik (SKT’si en yakın önce)'}
              allowExpired={!!type && (expiredAllowed(type) && isOut)}
              unit={line.unit}
              onChange={(lotId) => onChange({ lotId })}
            />
          </Field>
        )}

        {canCost && newLotFields && (
          <Field label="Birim maliyet" hint="Boşsa kalemin güncel maliyeti">
            <NumberInput value={line.unitCost} onChange={(v) => onChange({ unitCost: v })} prefix="₺" decimals={4} min={0} />
          </Field>
        )}
        {newLotFields && (
          <>
            <Field label="Lot no" hint="Boşsa belge numarası">
              <Input value={line.lotNo} onChange={(e) => onChange({ lotNo: e.target.value })} maxLength={60} placeholder="Örn. L-2026-001" />
            </Field>
            <Field label="Son kullanma tarihi">
              <DatePicker value={line.expiryDate} onChange={(v) => onChange({ expiryDate: v })} clearable placeholder="SKT (isteğe bağlı)" />
            </Field>
          </>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-danger sm:pl-7">{error}</p>}
    </div>
  )
}

const AUTO = '__auto__'

function LotSelect({ lots, loading, disabled, value, autoLabel, allowExpired, unit, onChange }: {
  lots: Lot[] | undefined; loading: boolean; disabled: boolean; value: number | null; autoLabel: string; allowExpired: boolean
  unit: UnitOfMeasure; onChange: (lotId: number | null) => void
}) {
  return (
    <Select value={value ? String(value) : AUTO} onValueChange={(v) => onChange(v === AUTO ? null : Number(v))} disabled={disabled}>
      <SelectTrigger className="w-full">
        <SelectValue placeholder={loading ? 'Lotlar yükleniyor…' : autoLabel} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={AUTO}>{autoLabel}</SelectItem>
        {(lots ?? []).map((l) => {
          const expired = l.daysToExpiry !== null && l.daysToExpiry < 0
          const blocked = expired && !allowExpired
          return (
            <SelectItem key={l.id} value={String(l.id)} disabled={blocked}>
              {l.lotNo} · {qty(l.remainingQuantity, unit)} · {l.expiryDate ? `SKT ${formatDate(l.expiryDate)}` : 'SKT yok'}
              {expired && (blocked ? ' (süresi doldu, kullanılamaz)' : ' (süresi doldu)')}
            </SelectItem>
          )
        })}
        {!loading && lots && lots.length === 0 && (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">Bu depoda bu kaleme ait lot yok.</div>
        )}
      </SelectContent>
    </Select>
  )
}

function ShortageAlert({ message, items }: { message: string; items: Shortage[] }) {
  return (
    <Alert variant="destructive" className="border-danger/40 bg-danger-soft/40" data-error>
      <AlertTriangle />
      <AlertTitle className="text-danger">Stok yetersiz — belge kaydedilmedi</AlertTitle>
      <AlertDescription className="space-y-2 text-foreground/80">
        <p>{message}</p>
        <ul className="divide-y rounded-md border bg-card text-sm">
          {items.map((s) => (
            <li key={s.itemName} className="grid grid-cols-2 gap-x-3 gap-y-0.5 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_repeat(3,auto)]">
              <span className="col-span-2 truncate font-medium sm:col-span-1">{s.itemName}</span>
              <span className="text-xs text-muted-foreground tabular sm:text-sm">Gereken {formatNumber(s.required, 3)} {s.unit}</span>
              <span className="text-xs text-muted-foreground tabular sm:text-sm">Mevcut {formatNumber(s.available, 3)} {s.unit}</span>
              <span className="col-span-2 text-xs font-medium text-danger tabular sm:col-span-1 sm:text-sm">
                Eksik {formatNumber(s.missing ?? s.required - s.available, 3)} {s.unit}
              </span>
            </li>
          ))}
        </ul>
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          SKT’si geçmiş lotlar numune ve hediye çıkışında kullanılamaz; bu yüzden mevcut miktar depodaki toplamdan az görünebilir.
        </p>
      </AlertDescription>
    </Alert>
  )
}
