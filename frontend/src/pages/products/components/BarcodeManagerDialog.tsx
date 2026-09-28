import { zodResolver } from '@hookform/resolvers/zod'
import { Barcode, Copy, Loader2, Plus, Printer, Sparkles, Trash2 } from 'lucide-react'
import { useEffect } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { useConfirm } from '@/components/forms/confirm'
import { Field, NumberInput } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { formatNumber } from '@/lib/format'
import type { BarcodeDto, VariantDetail } from '@/types'
import { Ean13Barcode } from './Ean13Barcode'
import { ean13CheckDigit, isThirteenDigits, isValidEan13 } from './ean13'
import { applyServerErrors } from './form-errors'
import { useBarcodeActions } from './useBarcodeActions'

const schema = z.object({
  code: z
    .string()
    .trim()
    .min(1, 'Barkod zorunludur.')
    .max(40, 'Barkod en fazla 40 karakter olabilir.')
    .refine((c) => !isThirteenDigits(c) || isValidEan13(c), 'EAN-13 barkodun kontrol hanesi hatalı.'),
  multiplier: z
    .number()
    .nullable()
    .refine((v) => v !== null && Number.isInteger(v) && v >= 1, 'Çarpan en az 1 olan bir tam sayı olmalı.'),
  description: z.string().trim().max(200, 'Açıklama en fazla 200 karakter olabilir.'),
})
type Values = z.input<typeof schema>

interface BarcodeManagerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  productName: string
  variant: VariantDetail | null
  canManage: boolean
  onPrint: (code: string) => void
}

/**
 * Bir varyantın barkodları: birincil barkod (satışta okutulan) ve ek barkodlar (koli/paket barkodu — okutulunca
 * çarpan kadar adet eklenir). EAN-13 üretimi ayarlardaki firma önekini kullanır.
 */
export function BarcodeManagerDialog({ open, onOpenChange, productName, variant, canManage, onPrint }: BarcodeManagerDialogProps) {
  const confirm = useConfirm()
  const { generate, add, remove } = useBarcodeActions()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { code: '', multiplier: null, description: '' } })
  const errors = form.formState.errors
  const code = useWatch({ control: form.control, name: 'code' })

  const variantId = variant?.id
  const caseSize = variant?.caseSize ?? 1
  useEffect(() => {
    if (open && variantId) form.reset({ code: '', multiplier: caseSize, description: '' })
  }, [open, variantId, caseSize, form])

  if (!variant) return null
  const title = `${productName} ${variant.name}`
  const trimmed = code.trim()
  const completion = /^\d{12}$/.test(trimmed) ? `${trimmed}${ean13CheckDigit(trimmed)}` : null

  const submit = form.handleSubmit(async (v) => {
    try {
      await add.mutateAsync({
        variantId: variant.id,
        input: { code: v.code.trim(), multiplier: v.multiplier ?? 1, description: v.description.trim() || null },
      })
      form.reset({ code: '', multiplier: variant.caseSize, description: '' })
    } catch (e) {
      applyServerErrors(form, e, ['code', 'multiplier', 'description'])
    }
  })

  const removeBarcode = async (b: BarcodeDto) => {
    const ok = await confirm({
      title: 'Ek barkod silinsin mi?',
      description: `${b.code} (×${b.multiplier}) artık okutulduğunda bu ürünü bulmayacak.`,
      confirmText: 'Sil',
      destructive: true,
    })
    if (ok) remove.mutate({ variantId: variant.id, barcodeId: b.id })
  }

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success('Barkod kopyalandı.')
    } catch {
      toast.error('Panoya kopyalanamadı.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Barkodlar</DialogTitle>
          <DialogDescription>
            {title} · <span className="font-mono">{variant.sku}</span>
          </DialogDescription>
        </DialogHeader>

        <section className="space-y-2.5">
          <h3 className="text-sm font-semibold">Birincil barkod</h3>
          {variant.barcode ? (
            <div className="flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center">
              <div className="w-full max-w-[240px] self-center">
                <Ean13Barcode code={variant.barcode} />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="font-mono text-sm break-all">{variant.barcode}</div>
                <p className="text-xs text-muted-foreground">
                  {isValidEan13(variant.barcode) ? 'EAN-13 · kasada tek adet olarak okutulur.' : 'EAN-13 değil (serbest kod).'} Değiştirmek için ürünü düzenleyin.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Button type="button" variant="outline" size="sm" onClick={() => onPrint(variant.barcode!)}>
                    <Printer /> Etiket yazdır
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => void copy(variant.barcode!)}>
                    <Copy /> Kopyala
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed p-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground">Bu varyantın barkodu yok. Kasada SKU ile de bulunabilir.</p>
              {canManage && (
                <Button type="button" size="sm" onClick={() => generate.mutate(variant.id)} disabled={generate.isPending}>
                  {generate.isPending ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  EAN-13 üret
                </Button>
              )}
            </div>
          )}
        </section>

        <Separator />

        <section className="space-y-2.5">
          <div>
            <h3 className="text-sm font-semibold">Ek barkodlar</h3>
            <p className="text-xs text-muted-foreground">Koli veya paket barkodu: okutulduğunda çarpan kadar adet eklenir (örn. koli ×{formatNumber(variant.caseSize)}).</p>
          </div>
          {variant.barcodes.length === 0 ? (
            <p className="rounded-lg bg-surface/60 px-3 py-2.5 text-sm text-muted-foreground">Ek barkod tanımlı değil.</p>
          ) : (
            <ul className="divide-y rounded-xl border">
              {variant.barcodes.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                  <Barcode className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-sm break-all">{b.code}</div>
                    <div className="text-xs text-muted-foreground">
                      ×{formatNumber(b.multiplier)} adet{b.description ? ` · ${b.description}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`${b.code} etiketini yazdır`} title="Etiket yazdır" onClick={() => onPrint(b.code)}>
                      <Printer />
                    </Button>
                    {canManage && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="text-muted-foreground hover:text-danger"
                        aria-label={`${b.code} barkodunu sil`}
                        title="Sil"
                        disabled={remove.isPending}
                        onClick={() => void removeBarcode(b)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {canManage && (
            <form onSubmit={submit} noValidate className="space-y-3 rounded-xl border bg-surface/40 p-3">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
                <Field
                  label="Yeni ek barkod"
                  htmlFor="extra-code"
                  required
                  error={errors.code?.message}
                  hint={
                    completion ? (
                      <button
                        type="button"
                        className="underline underline-offset-2 hover:text-foreground"
                        onClick={() => form.setValue('code', completion, { shouldValidate: true })}
                      >
                        Kontrol hanesini ekle: {completion}
                      </button>
                    ) : undefined
                  }
                >
                  <Input id="extra-code" inputMode="numeric" maxLength={40} className="font-mono" placeholder="869…" aria-invalid={!!errors.code || undefined} {...form.register('code')} />
                </Field>
                <Field label="Çarpan" htmlFor="extra-multiplier" required error={errors.multiplier?.message}>
                  <Controller
                    control={form.control}
                    name="multiplier"
                    render={({ field }) => (
                      <NumberInput id="extra-multiplier" value={field.value} onChange={field.onChange} decimals={0} min={1} suffix="adet" invalid={!!errors.multiplier} />
                    )}
                  />
                </Field>
              </div>
              <Field label="Açıklama" htmlFor="extra-description" error={errors.description?.message}>
                <Input id="extra-description" maxLength={200} placeholder={`örn. Koli barkodu (${variant.caseSize} adet)`} {...form.register('description')} />
              </Field>
              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : <Plus />}
                  Barkod ekle
                </Button>
              </div>
            </form>
          )}
        </section>
      </DialogContent>
    </Dialog>
  )
}
