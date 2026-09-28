import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatMoney } from '@/lib/format'
import { Ean13Barcode } from './Ean13Barcode'
import { labelSizes, printLabels, type LabelSize } from './print-labels'

export interface LabelSource {
  code: string
  /** Seçim listesinde görünen ad (örn. "Birincil barkod", "Koli ×24"). */
  kind: string
  title: string
  subtitle: string
  price: number | null
}

interface LabelPrintDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  sources: LabelSource[]
  /** Açılışta seçili barkod. */
  initialCode?: string
}

/** Barkod etiketi yazdırma: barkod, adet, etiket boyutu, fiyat ve kesim çizgisi seçimi + önizleme. */
export function LabelPrintDialog({ open, onOpenChange, sources, initialCode }: LabelPrintDialogProps) {
  const [code, setCode] = useState<string | null>(null)
  const [copies, setCopies] = useState<number | null>(1)
  const [size, setSize] = useState<LabelSize>('50x30')
  const [showPrice, setShowPrice] = useState(true)
  const [cutLines, setCutLines] = useState(true)

  // Yalnızca açılışta sıfırlanır; kaynak listesinin her yenilenmesinde kullanıcının seçimi korunur.
  const firstCode = sources[0]?.code ?? null
  useEffect(() => {
    if (open) {
      setCode(initialCode ?? firstCode)
      setCopies(1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialCode])

  const source = sources.find((s) => s.code === code) ?? sources[0]
  const copyCount = Math.min(500, Math.max(1, Math.floor(copies ?? 1)))
  const price = showPrice && source?.price !== null && source?.price !== undefined ? formatMoney(source.price) : null
  const dims = labelSizes[size]

  const print = () => {
    if (!source) return
    printLabels([{ code: source.code, title: source.title, subtitle: source.subtitle, price }], { size, copies: copyCount, cutLines })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Barkod etiketi yazdır</DialogTitle>
          <DialogDescription>Etiketler tarayıcının yazdırma penceresinden etiket yazıcısına ya da A4 kâğıda basılabilir.</DialogDescription>
        </DialogHeader>

        {!source ? (
          <p className="text-sm text-muted-foreground">Yazdırılacak barkod yok.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex justify-center rounded-xl border bg-surface/60 p-4">
              <div
                className="flex flex-col overflow-hidden rounded-md bg-card px-2.5 py-2 shadow-soft ring-1 ring-border"
                style={{ width: `${Math.min(dims.width * 4.2, 260)}px`, aspectRatio: `${dims.width} / ${dims.height}` }}
              >
                <div className="truncate text-[11px] leading-tight font-semibold">{source.title}</div>
                <div className="flex justify-between gap-2 text-[10px] leading-tight text-muted-foreground">
                  <span className="truncate">{source.subtitle}</span>
                  {price && <span className="shrink-0 font-semibold text-foreground">{price}</span>}
                </div>
                <div className="mt-1 min-h-0 flex-1">
                  <Ean13Barcode code={source.code} className="h-full w-full rounded-none" />
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {sources.length > 1 && (
                <Field label="Barkod" htmlFor="label-code" className="sm:col-span-2">
                  <SelectField
                    id="label-code"
                    value={source.code}
                    onChange={(v) => setCode(v)}
                    options={sources.map((s) => ({ value: s.code, label: `${s.kind} · ${s.code}` }))}
                  />
                </Field>
              )}
              <Field label="Etiket sayısı" htmlFor="label-copies" hint="En fazla 500">
                <NumberInput id="label-copies" value={copies} onChange={setCopies} decimals={0} min={1} suffix="adet" />
              </Field>
              <Field label="Etiket boyutu" htmlFor="label-size">
                <SelectField
                  id="label-size"
                  value={size}
                  onChange={(v) => setSize((v ?? '50x30') as LabelSize)}
                  options={(Object.keys(labelSizes) as LabelSize[]).map((k) => ({ value: k, label: labelSizes[k].label }))}
                />
              </Field>
            </div>
            <div className="flex flex-col gap-2.5 text-sm sm:flex-row sm:gap-6">
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox checked={showPrice} onCheckedChange={(v) => setShowPrice(v === true)} disabled={source.price === null} />
                Perakende fiyatı yaz
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <Checkbox checked={cutLines} onCheckedChange={(v) => setCutLines(v === true)} />
                Kesim çizgisi (A4 için)
              </label>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Kapat</Button>
          <Button type="button" onClick={print} disabled={!source}>
            <Printer /> {copyCount > 1 ? `${copyCount} etiket yazdır` : 'Yazdır'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
