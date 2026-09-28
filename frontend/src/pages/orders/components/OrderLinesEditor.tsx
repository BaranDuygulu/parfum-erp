import { AlertTriangle, Gift, Layers, Lightbulb, Loader2, PackagePlus, Trash2, Undo2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { StatusBadge } from '@/components/data/badges'
import { EmptyState } from '@/components/data/states'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { NumberInput } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatCases, formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { QuoteLine, VariantLookup } from '@/types'
import type { ComputedLine, OrderLine } from './order-form'
import { classifyPriceSource } from './order-utils'

interface OrderLinesEditorProps {
  rows: ComputedLine[]
  variantInfo: Map<number, VariantLookup | undefined>
  warehouseId: number | null
  warehouseLabel: string
  pricesIncludeVat: boolean
  quotePending: boolean
  canOverride: boolean
  showCost: boolean
  errors: Record<string, string>
  onAdd: (variant: VariantLookup) => void
  onUpdate: (key: string, patch: Partial<OrderLine>) => void
  onRemove: (key: string) => void
}

/** Sipariş satır editörü: ürün ekle, miktarı adet ya da koli olarak gir; fiyat sunucudan (özel fiyat → kademe → liste) gelir. */
export function OrderLinesEditor({
  rows, variantInfo, warehouseId, warehouseLabel, pricesIncludeVat, quotePending, canOverride, showCost, errors, onAdd, onUpdate, onRemove,
}: OrderLinesEditorProps) {
  return (
    <div>
      {rows.length === 0 ? (
        <EmptyState
          compact
          icon={PackagePlus}
          title="Siparişte henüz ürün yok."
          description="Aşağıdan ürün arayıp ekleyin. Fiyat, müşterinin fiyat listesi ve miktar kademesine göre otomatik gelir."
        />
      ) : (
        <ul className="divide-y">
          {rows.map((row) => (
            <LineRow
              key={row.line.key}
              row={row}
              info={variantInfo.get(row.line.variantId)}
              warehouseLabel={warehouseLabel}
              pricesIncludeVat={pricesIncludeVat}
              quotePending={quotePending}
              canOverride={canOverride}
              showCost={showCost}
              error={errors[row.line.key]}
              onUpdate={(patch) => onUpdate(row.line.key, patch)}
              onRemove={() => onRemove(row.line.key)}
            />
          ))}
        </ul>
      )}
      <div className="border-t bg-surface/50 p-4">
        <Label className="mb-1.5 text-[0.8rem]">Ürün ekle</Label>
        <VariantPicker value={null} warehouseId={warehouseId} showCost={showCost} onChange={(v) => v && onAdd(v)} placeholder="Ürün ara (ad, SKU veya barkod) ve ekle" />
      </div>
    </div>
  )
}

function SourceBadge({ line, quote }: { line: OrderLine; quote: QuoteLine | undefined }) {
  if (line.isGift) return <StatusBadge tone="gold" dot={false}><Gift className="size-3" /> Hediye</StatusBadge>
  if (line.priceOverride !== null) return <StatusBadge tone="warning">Elle girilen fiyat</StatusBadge>
  if (!quote) return null
  const kind = classifyPriceSource(quote.source, quote.tierRange)
  const title = quote.source
  if (kind === 'special') return <span title={title}><StatusBadge tone="gold">Özel fiyat</StatusBadge></span>
  if (kind === 'tier') return <span title={title}><StatusBadge tone="info">Kademe: {quote.tierRange ?? ''} adet</StatusBadge></span>
  return <span title={title}><StatusBadge tone="muted">Liste fiyatı</StatusBadge></span>
}

function TiersPopover({ quote, units }: { quote: QuoteLine; units: number }) {
  if (quote.tiers.length === 0) return null
  const active = [...quote.tiers].reverse().find((t) => units >= t.minQuantity)
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          <Layers className="size-3" /> Kademeler
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 p-2">
        <div className="px-1.5 pb-1.5 text-xs font-medium text-muted-foreground">Miktar kademeleri</div>
        <ul className="space-y-0.5">
          {quote.tiers.map((t) => (
            <li
              key={t.minQuantity}
              className={cn('flex justify-between rounded-md px-1.5 py-1 text-sm tabular', active?.minQuantity === t.minQuantity && 'bg-gold-soft font-medium text-gold')}
            >
              <span>{t.range} adet</span>
              <span>{formatMoney(t.unitPrice)}</span>
            </li>
          ))}
        </ul>
        {classifyPriceSource(quote.source, quote.tierRange) === 'special' && (
          <p className="px-1.5 pt-1.5 text-[11px] text-muted-foreground">Müşteriye özel fiyat tanımlı olduğu için kademeler uygulanmaz.</p>
        )}
      </PopoverContent>
    </Popover>
  )
}

function FieldBlock({ label, extra, children, className }: { label: string; extra?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0 space-y-1.5', className)}>
      <div className="flex min-h-5 items-center justify-between gap-2">
        <span className="text-[0.8rem] font-medium">{label}</span>
        {extra}
      </div>
      {children}
    </div>
  )
}

function LineRow({
  row, info, warehouseLabel, pricesIncludeVat, quotePending, canOverride, showCost, error, onUpdate, onRemove,
}: {
  row: ComputedLine
  info: VariantLookup | undefined
  warehouseLabel: string
  pricesIncludeVat: boolean
  quotePending: boolean
  canOverride: boolean
  showCost: boolean
  error: string | undefined
  onUpdate: (patch: Partial<OrderLine>) => void
  onRemove: () => void
}) {
  const { line, quote, unitPrice, calc } = row
  const units = line.units ?? 0
  const caseSize = line.caseSize
  const cases = caseSize > 0 ? Math.floor(units / caseSize) : 0
  const loose = caseSize > 0 ? units - cases * caseSize : units
  const minQty = line.minQty ?? info?.minWholesaleQuantity ?? null
  const stock = info?.stock
  const short = stock !== undefined && units > stock ? units - Math.max(0, stock) : 0
  const kind = quote ? classifyPriceSource(quote.source, quote.tierRange) : null
  const showNextTier = !!quote?.nextTierQuantity && quote.nextTierPrice !== null && line.priceOverride === null && !line.isGift && kind !== 'special'
  const cost = showCost && info?.unitCost != null && calc ? info.unitCost * units : null

  return (
    <li className="p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{line.name}</div>
          <div className="mt-0.5 text-xs text-muted-foreground tabular">
            {line.sku}
            {caseSize > 0 && ` · koli içi ${caseSize}`}
            {` · KDV ${formatPercent(line.vatRate, 0)}`}
            {minQty ? ` · min. ${formatNumber(minQty)} adet` : ''}
            {stock !== undefined && (
              <span className={cn(short > 0 && 'text-warning')}> · {warehouseLabel}: {formatNumber(stock)} adet</span>
            )}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="flex items-center justify-end gap-1.5 font-semibold tabular">
            {quotePending && line.priceOverride === null && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
            {formatMoney(calc?.total)}
          </div>
          {calc && (
            <div className="text-xs text-muted-foreground tabular">
              {pricesIncludeVat ? `KDV hariç ${formatMoney(calc.net)}` : `+KDV ${formatMoney(calc.vat)}`}
            </div>
          )}
        </div>
        <Button type="button" variant="ghost" size="icon-sm" className="-mt-1 -mr-2 shrink-0 text-muted-foreground" onClick={onRemove} aria-label={`${line.name} satırını sil`}>
          <Trash2 />
        </Button>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,0.75fr)]">
        <FieldBlock
          label="Miktar"
          extra={
            caseSize > 0 && (
              <ToggleGroup
                type="single"
                size="sm"
                variant="outline"
                spacing={0}
                value={line.mode}
                onValueChange={(v) => v && onUpdate({ mode: v as OrderLine['mode'] })}
                aria-label="Miktar giriş biçimi"
              >
                <ToggleGroupItem value="units" className="h-6 px-2 text-xs data-[state=on]:bg-muted">Adet</ToggleGroupItem>
                <ToggleGroupItem value="cases" className="h-6 px-2 text-xs data-[state=on]:bg-muted">Koli</ToggleGroupItem>
              </ToggleGroup>
            )
          }
        >
          {line.mode === 'cases' && caseSize > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              <NumberInput value={cases} decimals={0} min={0} suffix="koli" invalid={!!error} onChange={(v) => onUpdate({ units: (v ?? 0) * caseSize + loose })} />
              <NumberInput value={loose} decimals={0} min={0} suffix="adet" invalid={!!error} onChange={(v) => onUpdate({ units: cases * caseSize + (v ?? 0) })} />
            </div>
          ) : (
            <NumberInput value={line.units} decimals={0} min={0} suffix="adet" invalid={!!error} onChange={(v) => onUpdate({ units: v })} />
          )}
          <p className="text-xs text-muted-foreground tabular">{units > 0 ? formatCases(units, caseSize) : 'Miktar girin'}</p>
        </FieldBlock>

        <FieldBlock label={`Birim fiyat (${pricesIncludeVat ? 'KDV dahil' : 'KDV hariç'})`} extra={quote && <TiersPopover quote={quote} units={units} />}>
          {canOverride && !line.isGift ? (
            <NumberInput
              value={line.priceOverride}
              prefix="₺"
              min={0}
              placeholder={quote ? formatNumber(quote.unitPrice, 2) : 'Fiyat hesaplanıyor…'}
              onChange={(v) => onUpdate({ priceOverride: v })}
            />
          ) : (
            <div className="flex h-9 items-center rounded-lg border bg-muted/40 px-3 text-sm tabular">
              {unitPrice !== null ? formatMoney(unitPrice) : <span className="text-muted-foreground">Hesaplanıyor…</span>}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            <SourceBadge line={line} quote={quote} />
            {line.priceOverride !== null && quote && (
              <button type="button" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => onUpdate({ priceOverride: null })}>
                <Undo2 className="size-3" /> Sunucu fiyatı {formatMoney(quote.unitPrice)}
              </button>
            )}
          </div>
        </FieldBlock>

        <FieldBlock label="İskonto" className="sm:col-span-2 xl:col-span-1">
          <NumberInput
            value={line.isGift ? 100 : line.discountPercent}
            suffix="%"
            min={0}
            disabled={line.isGift}
            onChange={(v) => onUpdate({ discountPercent: v === null ? null : Math.min(100, v) })}
          />
          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
            <Checkbox checked={line.isGift} onCheckedChange={(v) => onUpdate({ isGift: v === true })} />
            Hediye (ücretsiz, minimum miktar aranmaz)
          </label>
        </FieldBlock>
      </div>

      <div className="mt-2 space-y-1 text-xs">
        {showNextTier && (
          <p className="flex flex-wrap items-center gap-x-1.5 text-muted-foreground">
            <Lightbulb className="size-3.5 text-gold" />
            <span>
              <span className="font-medium text-foreground tabular">{formatNumber(quote!.nextTierQuantity!)}</span> adete
              {caseSize > 0 && quote!.nextTierQuantity! >= caseSize && ` (${formatCases(quote!.nextTierQuantity!, caseSize)})`} çıkarsanız birim fiyat{' '}
              <span className="font-medium text-foreground tabular">{formatMoney(quote!.nextTierPrice)}</span>
              {unitPrice !== null && unitPrice > 0 && ` (%${formatNumber(((unitPrice - quote!.nextTierPrice!) / unitPrice) * 100, 1)} daha ucuz)`}
            </span>
            <button
              type="button"
              className="font-medium text-foreground underline underline-offset-4"
              onClick={() => onUpdate({ units: quote!.nextTierQuantity!, mode: caseSize > 0 && quote!.nextTierQuantity! % caseSize === 0 ? 'cases' : line.mode })}
            >
              Uygula
            </button>
          </p>
        )}
        {short > 0 && (
          <p className="flex items-start gap-1.5 text-warning">
            <AlertTriangle className="mt-px size-3.5 shrink-0" />
            <span>
              Stok yetersiz: {warehouseLabel} deposunda {formatNumber(Math.max(0, stock!))} adet var, {formatNumber(short)} adet eksik. Sipariş yine kaydedilir; stok sevkiyatta kontrol edilir.
            </span>
          </p>
        )}
        {line.droppedManualPrice !== undefined && line.priceOverride === null && (
          <p className="text-warning">
            Bu satırda elle girilmiş {formatMoney(line.droppedManualPrice)} fiyat vardı; fiyat değiştirme yetkiniz olmadığından kaydedince sunucu fiyatı uygulanır.
          </p>
        )}
        {cost !== null && calc && (
          <p className="text-muted-foreground tabular">
            Tahmini maliyet {formatMoney(cost)} · tahmini brüt kâr{' '}
            <span className={cn(calc.net - cost < 0 ? 'text-danger' : 'text-foreground')}>{formatMoney(calc.net - cost)}</span>
          </p>
        )}
        {error && <p className="font-medium text-danger">{error}</p>}
      </div>
    </li>
  )
}
