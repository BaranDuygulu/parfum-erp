import { Plus, Trash2, Wand2 } from 'lucide-react'
import { Controller, useFieldArray, useWatch, type UseFormReturn } from 'react-hook-form'
import { StatusBadge } from '@/components/data/badges'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'
import { isThirteenDigits, isValidEan13 } from './ean13'
import {
  marginPreview, newVariant, suggestSku, suggestVariantName, type ProductFormInput, type ProductFormValues, type VariantFormValues,
} from './product-form'

interface VariantEditorProps {
  form: UseFormReturn<ProductFormInput, unknown, ProductFormValues>
  showCost: boolean
  vatRates: number[]
  defaults: { vatRate: number; caseSize: number }
  /** Yeni ürün kaydında varyant başına başlangıç stoğunu da al. */
  showInitialStock?: boolean
  /** Mevcut varyantların toplam stoğu (stoklu varyant silinemez, pasife alınır). */
  stockByVariant: Map<number, number>
}

const QUICK_SIZES = [30, 50, 100]

/**
 * Varyant (boyut) editörü. Her varyant bir kart: kimlik (hacim, ad, SKU, barkod), fiyat ve stok ayarları.
 * Geniş ekranda kart satır gibi yoğun dizilir; mobilde alanlar iki sütuna iner.
 */
export function VariantEditor({ form, showCost, vatRates, defaults, stockByVariant, showInitialStock = false }: VariantEditorProps) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'variants' })
  const variants = useWatch({ control: form.control, name: 'variants' })
  const arrayError = form.formState.errors.variants
  const rootError = arrayError?.message ?? arrayError?.root?.message

  const usedVolumes = new Set((variants ?? []).map((v) => v.volumeMl))
  const quickSizes = QUICK_SIZES.filter((ml) => !usedVolumes.has(ml))

  return (
    <div className="space-y-3">
      {rootError && (
        <p className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
          {rootError}
        </p>
      )}

      {fields.map((field, index) => (
        <VariantRow
          key={field.id}
          form={form}
          index={index}
          showCost={showCost}
          showInitialStock={showInitialStock}
          vatRates={vatRates}
          stock={field.variantId ? stockByVariant.get(field.variantId) ?? 0 : null}
          canRemove={fields.length > 1}
          onRemove={() => remove(index)}
        />
      ))}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button type="button" variant="outline" size="sm" onClick={() => append(newVariant(defaults))}>
          <Plus /> Varyant ekle
        </Button>
        {quickSizes.length > 0 && <span className="text-xs text-muted-foreground">Hızlı ekle:</span>}
        {quickSizes.map((ml) => (
          <Button key={ml} type="button" variant="ghost" size="sm" onClick={() => append(newVariant(defaults, ml))}>
            + {ml} ml
          </Button>
        ))}
      </div>
    </div>
  )
}

interface VariantRowProps {
  form: UseFormReturn<ProductFormInput, unknown, ProductFormValues>
  index: number
  showCost: boolean
  showInitialStock: boolean
  vatRates: number[]
  /** Kayıtlı varyantın stoğu; yeni satırda null. */
  stock: number | null
  canRemove: boolean
  onRemove: () => void
}

function VariantRow({ form, index, showCost, showInitialStock, vatRates, stock, canRemove, onRemove }: VariantRowProps) {
  const { control, register, setValue } = form
  const productName = useWatch({ control, name: 'name' })
  const v = useWatch({ control, name: `variants.${index}` }) as VariantFormValues | undefined
  const errors = form.formState.errors.variants?.[index]
  const id = (key: string) => `variant-${index}-${key}`

  if (!v) return null
  const skuSuggestion = suggestSku(productName ?? '', v.volumeMl, v.isSample)
  const nameSuggestion = suggestVariantName(v.volumeMl)
  const title = v.name.trim() || nameSuggestion || 'Yeni varyant'
  const preview = marginPreview(v.retailPrice, v.vatRate, v.unitCost)
  const barcodeLooksEan = isThirteenDigits(v.barcode)
  const hasStock = stock !== null && stock > 0
  const removeBlockedReason = !canRemove
    ? 'Ürünün en az bir varyantı olmalı.'
    : hasStock
      ? `Bu varyantta ${formatNumber(stock)} adet stok var; silmek yerine pasife alın.`
      : null
  const vatOptions = [...new Set([...vatRates, ...(v.vatRate !== null ? [v.vatRate] : [])])].sort((a, b) => a - b)

  return (
    <div className={cn('rounded-xl border bg-card p-4 shadow-soft transition-opacity', !v.isActive && 'bg-surface/60')}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-surface text-xs font-semibold tabular">{index + 1}</span>
          <span className="truncate font-medium">{title}</span>
          {stock === null ? (
            <StatusBadge tone="info" dot={false}>Yeni</StatusBadge>
          ) : (
            <span className="text-xs text-muted-foreground tabular">Stok: {formatNumber(stock)} adet</span>
          )}
          {!v.isActive && <StatusBadge tone="muted">Pasif</StatusBadge>}
        </div>
        <div className="flex items-center gap-3">
          <Controller
            control={control}
            name={`variants.${index}.isActive`}
            render={({ field }) => (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Satışa açık" />
                <span className="text-muted-foreground">Satışta</span>
              </label>
            )}
          />
          <Tooltip>
            <TooltipTrigger asChild>
              {/* Devre dışı düğme ipucunu tetiklemediği için sarmalayıcı kullanılır. */}
              <span tabIndex={removeBlockedReason ? 0 : -1}>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-danger"
                  disabled={!!removeBlockedReason}
                  onClick={onRemove}
                  aria-label={`${title} varyantını kaldır`}
                >
                  <Trash2 />
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{removeBlockedReason ?? 'Varyantı kaldır (kaydedince uygulanır)'}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-6">
        <Field label="Hacim" htmlFor={id('volume')} required error={errors?.volumeMl?.message}>
          <Controller
            control={control}
            name={`variants.${index}.volumeMl`}
            render={({ field }) => (
              <NumberInput id={id('volume')} value={field.value} onChange={field.onChange} suffix="ml" decimals={1} min={0} invalid={!!errors?.volumeMl} />
            )}
          />
        </Field>
        <Field label="Varyant adı" htmlFor={id('name')} error={errors?.name?.message}>
          <Input id={id('name')} placeholder={nameSuggestion || 'örn. 100 ml'} maxLength={100} aria-invalid={!!errors?.name || undefined} {...register(`variants.${index}.name`)} />
        </Field>
        <Field
          label="SKU"
          htmlFor={id('sku')}
          className="col-span-2"
          error={errors?.sku?.message}
          hint={!v.sku.trim() && skuSuggestion ? `Boş bırakılırsa ${skuSuggestion} kullanılır.` : undefined}
        >
          <InputGroup>
            <InputGroupInput
              id={id('sku')}
              placeholder={skuSuggestion || 'örn. OB-100'}
              maxLength={40}
              className="font-mono uppercase"
              aria-invalid={!!errors?.sku || undefined}
              {...register(`variants.${index}.sku`, {
                setValueAs: (value: string) => value.toUpperCase(),
              })}
            />
            {skuSuggestion && v.sku.trim().toUpperCase() !== skuSuggestion && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="SKU önerisini kullan"
                  title={`Öneri: ${skuSuggestion}`}
                  onClick={() => setValue(`variants.${index}.sku`, skuSuggestion, { shouldDirty: true, shouldValidate: true })}
                >
                  <Wand2 />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
        </Field>
        <Field
          label="Barkod"
          htmlFor={id('barcode')}
          className="col-span-2"
          error={errors?.barcode?.message}
          hint={
            v.barcode.trim()
              ? barcodeLooksEan && isValidEan13(v.barcode)
                ? 'Geçerli EAN-13.'
                : undefined
              : 'Boş bırakabilirsiniz; ürün sayfasından EAN-13 üretilebilir.'
          }
        >
          <Input
            id={id('barcode')}
            inputMode="numeric"
            maxLength={40}
            className="font-mono"
            placeholder="869…"
            aria-invalid={!!errors?.barcode || undefined}
            {...register(`variants.${index}.barcode`)}
          />
        </Field>

        <Field label="Perakende (KDV dahil)" htmlFor={id('retail')} required error={errors?.retailPrice?.message}>
          <Controller
            control={control}
            name={`variants.${index}.retailPrice`}
            render={({ field }) => (
              <NumberInput id={id('retail')} value={field.value} onChange={field.onChange} prefix="₺" min={0} invalid={!!errors?.retailPrice} />
            )}
          />
        </Field>
        <Field label="Toptan taban" htmlFor={id('wholesale')} required error={errors?.wholesalePrice?.message}>
          <Controller
            control={control}
            name={`variants.${index}.wholesalePrice`}
            render={({ field }) => (
              <NumberInput id={id('wholesale')} value={field.value} onChange={field.onChange} prefix="₺" min={0} invalid={!!errors?.wholesalePrice} />
            )}
          />
        </Field>
        <Field label="Min. toptan adet" htmlFor={id('minWholesale')} required error={errors?.minWholesaleQuantity?.message}>
          <Controller
            control={control}
            name={`variants.${index}.minWholesaleQuantity`}
            render={({ field }) => (
              <NumberInput id={id('minWholesale')} value={field.value} onChange={field.onChange} decimals={0} min={0} suffix="adet" invalid={!!errors?.minWholesaleQuantity} />
            )}
          />
        </Field>
        <Field label="KDV oranı" htmlFor={id('vat')} required error={errors?.vatRate?.message}>
          <Controller
            control={control}
            name={`variants.${index}.vatRate`}
            render={({ field }) => (
              <SelectField
                id={id('vat')}
                value={field.value === null ? null : String(field.value)}
                onChange={(value) => field.onChange(value === null ? null : Number(value))}
                options={vatOptions.map((rate) => ({ value: String(rate), label: `%${formatNumber(rate)}` }))}
              />
            )}
          />
        </Field>
        <Field label="Kritik stok" htmlFor={id('minStock')} required error={errors?.minStock?.message} hint="Altına düşünce uyarır">
          <Controller
            control={control}
            name={`variants.${index}.minStock`}
            render={({ field }) => (
              <NumberInput id={id('minStock')} value={field.value} onChange={field.onChange} decimals={0} min={0} suffix="adet" invalid={!!errors?.minStock} />
            )}
          />
        </Field>
        {showInitialStock && stock === null && (
          <Field label="Başlangıç stoğu" htmlFor={id('initialStock')} error={errors?.initialStock?.message} hint="Reçete / üretim gerekmez">
            <Controller
              control={control}
              name={`variants.${index}.initialStock`}
              render={({ field }) => (
                <NumberInput id={id('initialStock')} value={field.value} onChange={field.onChange} decimals={0} min={0} suffix="adet" invalid={!!errors?.initialStock} />
              )}
            />
          </Field>
        )}
        <Field label="Koli içi" htmlFor={id('caseSize')} required error={errors?.caseSize?.message}>
          <Controller
            control={control}
            name={`variants.${index}.caseSize`}
            render={({ field }) => (
              <NumberInput id={id('caseSize')} value={field.value} onChange={field.onChange} decimals={0} min={0} suffix="adet" invalid={!!errors?.caseSize} />
            )}
          />
        </Field>
        {showCost && (
          <Field
            label="Birim maliyet"
            htmlFor={id('cost')}
            error={errors?.unitCost?.message}
            hint="Üretimle otomatik güncellenir; elle değişiklik maliyet geçmişine yazılır."
            className="col-span-2 sm:col-span-2"
          >
            <Controller
              control={control}
              name={`variants.${index}.unitCost`}
              render={({ field }) => (
                <NumberInput id={id('cost')} value={field.value} onChange={field.onChange} prefix="₺" decimals={4} min={0} placeholder="Henüz yok" invalid={!!errors?.unitCost} />
              )}
            />
          </Field>
        )}
      </div>

      <div className="mt-3 flex flex-col gap-2 border-t pt-3 text-xs sm:flex-row sm:items-center sm:justify-between">
        <Controller
          control={control}
          name={`variants.${index}.isSample`}
          render={({ field }) => (
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={field.value} onCheckedChange={(checked) => field.onChange(checked === true)} />
              Numune / tester varyantı
            </label>
          )}
        />
        {preview && (
          <span className="text-muted-foreground tabular">
            KDV hariç {formatMoney(preview.net)}
            {showCost && preview.margin !== null && (
              <>
                {' · '}
                <span className={cn('font-medium', preview.margin < 0 ? 'text-danger' : preview.margin < 30 ? 'text-warning' : 'text-foreground')}>
                  marj {formatPercent(preview.margin)}
                </span>
              </>
            )}
            {v.caseSize !== null && v.caseSize > 1 && v.wholesalePrice !== null && v.wholesalePrice > 0 && (
              <> · koli {formatMoney(v.wholesalePrice * v.caseSize)}</>
            )}
          </span>
        )}
      </div>
    </div>
  )
}
