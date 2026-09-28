import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Calculator, Info, Minus, Plus, RotateCcw, SquarePen, Tags } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState } from '@/components/data/states'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { usePageTitle } from '@/hooks'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber, formatPercent } from '@/lib/format'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, settingsApi } from '@/services'
import type { VariantLookup } from '@/types'
import {
  breakdownForGross, breakdownForNet, money, suggestPrice, type PriceBreakdown, type PriceInputs, type Rounding, type RoundingBase,
  type TargetMode,
} from './price-math'

const SCENARIO_MARGINS = [20, 30, 40, 50, 60]

interface TierScenario {
  minQuantity: number | null
  discount: number | null
}

const DEFAULT_TIERS: TierScenario[] = [
  { minQuantity: 1, discount: 0 },
  { minQuantity: 10, discount: 5 },
  { minQuantity: 50, discount: 10 },
  { minQuantity: 100, discount: 15 },
  { minQuantity: 250, discount: 20 },
]

const roundingOptions: { value: Rounding; label: string }[] = [
  { value: 'none', label: 'Yuvarlama yok (kuruşuna kadar)' },
  { value: '90', label: ',90 ile bitir (ör. 849,90)' },
  { value: '99', label: ',99 ile bitir (ör. 849,99)' },
  { value: 'whole', label: 'Tam sayıya yuvarla (ör. 850)' },
]

/**
 * Fiyat hesaplayıcı: maliyet + hedef marj/markup + KDV + ek giderlerden önerilen satış fiyatı.
 * KARAR KULLANICIDADIR — bu ekran hiçbir fiyatı kaydetmez veya değiştirmez.
 */
export default function PriceCalculatorPage() {
  usePageTitle('Fiyat hesaplayıcı')
  const { can } = useAuth()
  const settings = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })

  const [source, setSource] = useState<'variant' | 'manual'>('variant')
  const [variant, setVariant] = useState<VariantLookup | null>(null)
  const [cost, setCost] = useState<number | null>(null)
  const [vatOverride, setVatOverride] = useState<number | null>(null)
  const [mode, setMode] = useState<TargetMode>('margin')
  const [target, setTarget] = useState<number | null>(40)
  const [commission, setCommission] = useState<number | null>(0)
  const [extraCost, setExtraCost] = useState<number | null>(0)
  const [rounding, setRounding] = useState<Rounding>('90')
  const [roundingBase, setRoundingBase] = useState<RoundingBase>('gross')
  const [tiers, setTiers] = useState<TierScenario[]>(DEFAULT_TIERS)
  const [tierBase, setTierBase] = useState<'suggested' | 'wholesale'>('suggested')

  const activeVariant = source === 'variant' ? variant : null
  const vatRates = settings.data?.vatRates?.length ? settings.data.vatRates : [0, 1, 10, 20]
  const vatRate = vatOverride ?? activeVariant?.vatRate ?? settings.data?.defaultVatRate ?? 20

  const inputs = useMemo<PriceInputs | null>(
    () =>
      cost !== null && cost >= 0 && target !== null
        ? {
            cost,
            extraCost: Math.max(0, extraCost ?? 0),
            commissionPercent: Math.max(0, commission ?? 0),
            vatRate,
            mode,
            targetPercent: target,
            rounding,
            roundingBase,
          }
        : null,
    [cost, extraCost, commission, vatRate, mode, target, rounding, roundingBase],
  )
  const result = useMemo(() => (inputs ? suggestPrice(inputs) : null), [inputs])

  const selectVariant = (v: VariantLookup | null) => {
    setVariant(v)
    setVatOverride(null)
    setCost(v?.unitCost ?? null)
    if (!v) setTierBase('suggested')
  }

  const changeSource = (next: 'variant' | 'manual') => {
    setSource(next)
    setVatOverride(null)
    if (next === 'manual') setTierBase('suggested')
    if (next === 'variant' && variant) setCost(variant.unitCost ?? null)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Fiyat hesaplayıcı"
        description="Maliyet ve hedef kârlılığa göre satış fiyatı önerisi. Bu araç hiçbir fiyatı değiştirmez; karar sizindir."
        badge={<StatusBadge tone="muted" dot={false}>Yalnızca hesaplama</StatusBadge>}
      />

      <div className="grid gap-4 lg:grid-cols-5">
        {/* ---------------- Girdiler ---------------- */}
        <div className="space-y-4 lg:col-span-2">
          <SectionCard title="Maliyet" description="Ürün seçin ya da maliyeti elle girin (KDV hariç birim maliyet).">
            <div className="space-y-4">
              <Segmented
                value={source}
                onChange={(v) => changeSource(v as 'variant' | 'manual')}
                options={[
                  { value: 'variant', label: 'Ürün seç' },
                  { value: 'manual', label: 'Elle gir' },
                ]}
              />
              {source === 'variant' && (
                <Field label="Ürün">
                  <VariantPicker value={variant?.id ?? null} selectedLabel={variant?.displayName} onChange={selectVariant} showCost />
                </Field>
              )}
              {activeVariant && (
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border bg-surface/60 p-3 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Kayıtlı maliyet</dt>
                    <dd className="font-medium tabular">{formatMoney(activeVariant.unitCost)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">KDV oranı</dt>
                    <dd className="font-medium tabular">%{formatNumber(activeVariant.vatRate)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Perakende (KDV dahil)</dt>
                    <dd className="font-medium tabular">{formatMoney(activeVariant.retailPrice)}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Toptan (KDV hariç)</dt>
                    <dd className="font-medium tabular">{formatMoney(activeVariant.wholesalePrice)}</dd>
                  </div>
                </dl>
              )}
              <Field
                label="Birim maliyet (KDV hariç)"
                htmlFor="calc-cost"
                hint={
                  activeVariant && activeVariant.unitCost !== null && cost !== activeVariant.unitCost ? (
                    <button type="button" className="inline-flex items-center gap-1 underline" onClick={() => setCost(activeVariant.unitCost)}>
                      <RotateCcw className="size-3" /> Kayıtlı maliyete dön ({formatMoney(activeVariant.unitCost)})
                    </button>
                  ) : activeVariant && activeVariant.unitCost === null ? (
                    'Bu ürünün kayıtlı maliyeti yok; maliyeti elle girin.'
                  ) : (
                    'Bir adedin size maliyeti (reçete + ambalaj).'
                  )
                }
              >
                <NumberInput id="calc-cost" value={cost} onChange={setCost} prefix="₺" min={0} decimals={4} placeholder="0,00" />
              </Field>
              <Field label="KDV oranı" hint={activeVariant ? 'Ürün kartındaki oran seçili; senaryo için değiştirebilirsiniz.' : undefined}>
                <SelectField
                  value={String(vatRate)}
                  onChange={(v) => setVatOverride(v === null ? null : Number(v))}
                  options={[...new Set([...vatRates, vatRate])].sort((a, b) => a - b).map((r) => ({ value: String(r), label: `%${formatNumber(r)}` }))}
                />
              </Field>
            </div>
          </SectionCard>

          <SectionCard title="Hedef kârlılık">
            <div className="space-y-4">
              <Segmented
                value={mode}
                onChange={(v) => setMode(v as TargetMode)}
                options={[
                  { value: 'margin', label: 'Kâr marjı' },
                  { value: 'markup', label: 'Maliyet üzerine ekleme' },
                ]}
              />
              <Field label={mode === 'margin' ? 'Hedef kâr marjı' : 'Maliyet üzerine ekleme (markup)'} htmlFor="calc-target">
                <NumberInput id="calc-target" value={target} onChange={setTarget} suffix="%" decimals={2} min={mode === 'margin' ? 0 : -99} />
              </Field>
              <p className="flex gap-2 rounded-lg bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
                <Info className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  <strong className="font-medium text-foreground">Marj</strong> kârın satış fiyatına,{' '}
                  <strong className="font-medium text-foreground">markup</strong> ise kârın maliyete oranıdır: ₺100 maliyetli ürünü ₺150'ye (KDV
                  hariç) satmak %50 markup ama %33,3 marjdır.
                </span>
              </p>
            </div>
          </SectionCard>

          <SectionCard title="Ek giderler ve yuvarlama">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <Field label="Komisyon" hint="KDV dahil satış fiyatı üzerinden (pazaryeri, sanal POS).">
                <NumberInput value={commission} onChange={setCommission} suffix="%" min={0} />
              </Field>
              <Field label="Kargo / ambalaj (adet başı)" hint="KDV hariç tutar.">
                <NumberInput value={extraCost} onChange={setExtraCost} prefix="₺" min={0} />
              </Field>
              <Field
                label="Yuvarlama"
                className="sm:col-span-2 lg:col-span-1 xl:col-span-2"
                hint={rounding !== 'none' ? 'Hedefin altına düşmemek için her zaman yukarı yuvarlanır.' : undefined}
              >
                <SelectField value={rounding} onChange={(v) => setRounding((v ?? 'none') as Rounding)} options={roundingOptions} />
              </Field>
              {rounding !== 'none' && (
                <div className="sm:col-span-2 lg:col-span-1 xl:col-span-2">
                  <Segmented
                    value={roundingBase}
                    onChange={(v) => setRoundingBase(v as RoundingBase)}
                    options={[
                      { value: 'gross', label: 'KDV dahil fiyata' },
                      { value: 'net', label: 'KDV hariç fiyata' },
                    ]}
                  />
                  <p className="mt-1.5 text-xs text-muted-foreground">Perakende etiket fiyatı KDV dahil, toptan fiyat KDV hariç yuvarlanır.</p>
                </div>
              )}
            </div>
          </SectionCard>
        </div>

        {/* ---------------- Sonuçlar ---------------- */}
        <div className="min-w-0 space-y-4 lg:col-span-3">
          {!inputs ? (
            <SectionCard>
              <EmptyState
                icon={Calculator}
                title={cost === null ? 'Hesaplamak için bir maliyet girin.' : 'Hedef oranı girin.'}
                description="Bir ürün seçtiğinizde kayıtlı maliyeti, KDV oranı ve mevcut fiyatları otomatik gelir."
              />
            </SectionCard>
          ) : !result ? (
            <Alert variant="destructive" className="border-danger/30 bg-danger-soft">
              <AlertTriangle />
              <AlertTitle>Bu hedefle fiyat hesaplanamaz.</AlertTitle>
              <AlertDescription>
                {mode === 'margin'
                  ? "Kâr marjı ile komisyonun toplam etkisi %100'e ulaşıyor. Marjı ya da komisyonu düşürün (marj %100'ün altında olmalı)."
                  : 'Komisyon bu markup ile satış fiyatının tamamını tüketiyor. Komisyonu ya da hedefi düşürün.'}
              </AlertDescription>
            </Alert>
          ) : (
            <>
              <ResultCard result={result} inputs={inputs} />
              {activeVariant && <ComparisonCard variant={activeVariant} result={result} inputs={inputs} canEdit={can(P.ProductsManage)} />}
              <ScenarioCard inputs={inputs} />
              <TierScenarioCard
                inputs={inputs}
                suggestedNet={result.net}
                wholesaleNet={activeVariant?.wholesalePrice ?? null}
                base={tierBase}
                onBaseChange={setTierBase}
                tiers={tiers}
                onTiersChange={setTiers}
                canManagePricing={can(P.PricingManage)}
              />
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function Segmented({ value, onChange, options }: { value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return (
    <ToggleGroup type="single" variant="outline" size="sm" value={value} onValueChange={(v) => v && onChange(v)} className="w-full bg-card">
      {options.map((o) => (
        <ToggleGroupItem key={o.value} value={o.value} className="flex-1 px-3 whitespace-nowrap data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function ProfitText({ value, children, className }: { value: number | null; children: ReactNode; className?: string }) {
  return <span className={cn('tabular', value !== null && value < 0 && 'text-danger', className)}>{children}</span>
}

function ResultCard({ result, inputs }: { result: PriceBreakdown; inputs: PriceInputs }) {
  return (
    <div className="relative overflow-hidden rounded-xl border bg-card shadow-soft before:absolute before:inset-x-5 before:top-0 before:h-0.5 before:rounded-full before:bg-gold">
      <div className="grid gap-5 p-5 sm:grid-cols-[1.15fr_1fr]">
        <div className="min-w-0">
          <div className="text-[0.8rem] font-medium text-muted-foreground">Önerilen satış fiyatı · KDV dahil</div>
          <div className="mt-1 text-[2.1rem] leading-tight font-semibold tracking-tight tabular">{formatMoney(result.gross)}</div>
          <div className="mt-1 text-sm text-muted-foreground tabular">
            KDV hariç <span className="font-medium text-foreground">{formatMoney(result.net)}</span> · KDV (%{formatNumber(inputs.vatRate)}){' '}
            {formatMoney(result.vat)}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Hedef: {inputs.mode === 'margin' ? 'kâr marjı' : 'maliyet üzerine ekleme'} %{formatNumber(inputs.targetPercent)}
            {inputs.rounding !== 'none' && ` · ${inputs.roundingBase === 'gross' ? 'KDV dahil' : 'KDV hariç'} fiyat yukarı yuvarlandı`}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-2.5 self-start">
          <Stat label="Birim kâr" value={<ProfitText value={result.profit}>{formatMoney(result.profit)}</ProfitText>} />
          <Stat label="Gerçekleşen marj" value={<ProfitText value={result.margin}>{formatPercent(result.margin, 2)}</ProfitText>} />
          <Stat label="Gerçekleşen markup" value={<ProfitText value={result.markup}>{formatPercent(result.markup, 2)}</ProfitText>} />
          <Stat label="Toplam birim maliyet" value={<span className="tabular">{formatMoney(result.totalCost)}</span>} />
        </dl>
      </div>
      <div className="border-t bg-surface/50 px-5 py-3 text-xs text-muted-foreground">
        <span className="tabular">
          Maliyet {formatMoney(inputs.cost)}
          {inputs.extraCost > 0 && ` + ek gider ${formatMoney(inputs.extraCost)}`}
          {result.commission > 0 && ` + komisyon ${formatMoney(result.commission)}`} = {formatMoney(result.totalCost)}
        </span>
        {result.profit < 0 && <span className="ml-2 font-medium text-danger">Bu fiyat zarar ettirir.</span>}
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border bg-surface/50 px-3 py-2.5">
      <dt className="truncate text-[11px] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 truncate text-base font-semibold">{value}</dd>
    </div>
  )
}

/** Önerilen fiyatın mevcut fiyata göre farkı (%). */
function diffPercent(suggestedNet: number, currentNet: number): number | null {
  if (currentNet === 0) return null
  return Math.round(((suggestedNet - currentNet) / currentNet) * 1000) / 10
}

function diffText(diff: number | null | undefined) {
  if (diff === null || diff === undefined) return '—'
  if (diff === 0) return 'aynı'
  return diff > 0 ? `öneri %${formatNumber(diff, 1)} yüksek` : `öneri %${formatNumber(-diff, 1)} düşük`
}

function ComparisonCard({ variant, result, inputs, canEdit }: { variant: VariantLookup; result: PriceBreakdown; inputs: PriceInputs; canEdit: boolean }) {
  const retail = breakdownForGross(variant.retailPrice, inputs)
  const wholesale = breakdownForNet(variant.wholesalePrice, inputs)
  const rows: { key: string; label: string; data: PriceBreakdown; highlight?: boolean; diff?: number | null }[] = [
    { key: 'suggested', label: 'Önerilen', data: result, highlight: true },
    { key: 'retail', label: 'Mevcut perakende', data: retail, diff: diffPercent(result.net, retail.net) },
    { key: 'wholesale', label: 'Mevcut toptan', data: wholesale, diff: diffPercent(result.net, wholesale.net) },
  ]
  return (
    <SectionCard
      title="Mevcut fiyatlarla karşılaştırma"
      description="Mevcut fiyatların kârlılığı da aynı komisyon ve ek gider varsayımıyla hesaplanır."
      actions={
        <Button asChild variant="outline" size="sm">
          <Link to={canEdit ? `/products/${variant.productId}/edit` : `/products/${variant.productId}`}>
            <SquarePen /> <span className="hidden sm:inline">{canEdit ? 'Ürün kartında düzenle' : 'Ürün kartı'}</span>
          </Link>
        </Button>
      }
      flush
    >
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[600px] text-sm">
          <thead className="bg-surface/70 text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="h-9 px-4 text-left font-medium">Fiyat</th>
              <th className="px-3 text-right font-medium">KDV hariç</th>
              <th className="px-3 text-right font-medium">KDV dahil</th>
              <th className="px-3 text-right font-medium">Birim kâr</th>
              <th className="px-3 text-right font-medium">Marj</th>
              <th className="px-3 text-right font-medium">Markup</th>
              <th className="px-4 text-right font-medium">Karşılaştırma</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className={cn('border-b last:border-0', r.highlight && 'bg-gold-soft/40')}>
                <td className="px-4 py-2.5 font-medium whitespace-nowrap">{r.label}</td>
                <td className="px-3 text-right tabular">{formatMoney(r.data.net)}</td>
                <td className="px-3 text-right tabular">{formatMoney(r.data.gross)}</td>
                <td className="px-3 text-right"><ProfitText value={r.data.profit}>{formatMoney(r.data.profit)}</ProfitText></td>
                <td className="px-3 text-right"><ProfitText value={r.data.margin}>{formatPercent(r.data.margin, 1)}</ProfitText></td>
                <td className="px-3 text-right"><ProfitText value={r.data.markup}>{formatPercent(r.data.markup, 1)}</ProfitText></td>
                <td className="px-4 text-right text-xs whitespace-nowrap text-muted-foreground tabular">{r.highlight ? '—' : diffText(r.diff)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t px-4 py-2.5 text-xs text-muted-foreground">
        Önerilen fiyatı uygulamak isterseniz ürün kartından kendiniz değiştirin; bu ekran fiyat kaydetmez.
      </p>
    </SectionCard>
  )
}

function ScenarioCard({ inputs }: { inputs: PriceInputs }) {
  const rows = SCENARIO_MARGINS.map((m) => ({ margin: m, data: suggestPrice({ ...inputs, mode: 'margin', targetPercent: m }) }))
  const activeMargin = inputs.mode === 'margin' ? inputs.targetPercent : null
  return (
    <SectionCard title="Marj senaryoları" description="Aynı maliyet, KDV, ek gider ve yuvarlamayla farklı marj hedefleri." flush>
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[540px] text-sm">
          <thead className="bg-surface/70 text-xs text-muted-foreground">
            <tr className="border-b">
              <th className="h-9 px-4 text-left font-medium">Hedef marj</th>
              <th className="px-3 text-right font-medium">KDV hariç</th>
              <th className="px-3 text-right font-medium">KDV dahil</th>
              <th className="px-3 text-right font-medium">Birim kâr</th>
              <th className="px-3 text-right font-medium">Gerçekleşen marj</th>
              <th className="px-4 text-right font-medium">Markup</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ margin, data }) => (
              <tr key={margin} className={cn('border-b last:border-0', activeMargin === margin && 'bg-gold-soft/40')}>
                <td className="px-4 py-2.5 font-medium tabular">%{margin}</td>
                {data ? (
                  <>
                    <td className="px-3 text-right tabular">{formatMoney(data.net)}</td>
                    <td className="px-3 text-right font-medium tabular">{formatMoney(data.gross)}</td>
                    <td className="px-3 text-right"><ProfitText value={data.profit}>{formatMoney(data.profit)}</ProfitText></td>
                    <td className="px-3 text-right tabular">{formatPercent(data.margin, 1)}</td>
                    <td className="px-4 text-right tabular">{formatPercent(data.markup, 1)}</td>
                  </>
                ) : (
                  <td colSpan={5} className="px-4 text-right text-xs text-muted-foreground">Bu komisyonla ulaşılamaz</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}

interface TierScenarioCardProps {
  inputs: PriceInputs
  suggestedNet: number
  wholesaleNet: number | null
  base: 'suggested' | 'wholesale'
  onBaseChange: (base: 'suggested' | 'wholesale') => void
  tiers: TierScenario[]
  onTiersChange: (tiers: TierScenario[]) => void
  canManagePricing: boolean
}

function TierScenarioCard({ inputs, suggestedNet, wholesaleNet, base, onBaseChange, tiers, onTiersChange, canManagePricing }: TierScenarioCardProps) {
  const baseNet = base === 'wholesale' && wholesaleNet !== null ? wholesaleNet : suggestedNet
  const update = (index: number, patch: Partial<TierScenario>) => onTiersChange(tiers.map((t, i) => (i === index ? { ...t, ...patch } : t)))
  const rows = tiers.map((t) => {
    const data = breakdownForNet(money(baseNet * (1 - (t.discount ?? 0) / 100)), inputs)
    return { tier: t, data, total: t.minQuantity ? money(data.profit * t.minQuantity) : null }
  })
  const anyNegative = rows.some((r) => r.data.profit < 0)
  const quantities = tiers.map((t) => t.minQuantity).filter((q): q is number => q !== null)
  const duplicate = new Set(quantities).size !== quantities.length

  return (
    <SectionCard
      title="Toptan kademe senaryosu"
      description="Adet eşiklerine göre indirimli KDV hariç fiyatlarda kârlılık. Yalnızca senaryodur; hiçbir fiyat listesine kaydedilmez."
      actions={
        canManagePricing ? (
          <Button asChild variant="ghost" size="sm">
            <Link to="/settings/price-lists">
              <Tags /> <span className="hidden sm:inline">Fiyat listeleri</span>
            </Link>
          </Button>
        ) : undefined
      }
      flush
    >
      <div className="flex flex-col gap-2 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-xs text-muted-foreground">
          Taban fiyat (KDV hariç): <span className="font-medium text-foreground tabular">{formatMoney(baseNet)}</span>
        </span>
        {wholesaleNet !== null && (
          <div className="sm:w-72">
            <Segmented
              value={base}
              onChange={(v) => onBaseChange(v as 'suggested' | 'wholesale')}
              options={[
                { value: 'suggested', label: 'Önerilen fiyat' },
                { value: 'wholesale', label: 'Mevcut toptan' },
              ]}
            />
          </div>
        )}
      </div>

      <ul className="divide-y">
        {rows.map(({ tier, data, total }, index) => (
          <li
            key={index}
            className={cn(
              'grid grid-cols-2 gap-x-3 gap-y-2 px-4 py-3 sm:grid-cols-[7.5rem_7rem_1fr_auto] sm:items-end',
              data.profit < 0 && 'bg-danger-soft/50',
            )}
          >
            <Field label={index === 0 ? 'Min. adet' : undefined} className="space-y-1">
              <NumberInput
                value={tier.minQuantity}
                onChange={(v) => update(index, { minQuantity: v === null ? null : Math.max(1, Math.round(v)) })}
                decimals={0}
                min={1}
                suffix="adet+"
              />
            </Field>
            <Field label={index === 0 ? 'İndirim' : undefined} className="space-y-1">
              <NumberInput value={tier.discount} onChange={(v) => update(index, { discount: v })} suffix="%" />
            </Field>
            <div className="col-span-2 grid grid-cols-3 gap-2 text-xs sm:col-span-1 sm:pb-1.5">
              <div className="min-w-0">
                <div className="truncate text-muted-foreground">Birim fiyat</div>
                <div className="font-medium tabular">{formatMoney(data.net)}</div>
              </div>
              <div className="min-w-0">
                <div className="truncate text-muted-foreground">Marj</div>
                <div className={cn('font-medium tabular', data.profit < 0 && 'text-danger')}>
                  {data.profit < 0 && <AlertTriangle className="mr-0.5 inline size-3 align-[-2px]" />}
                  {formatPercent(data.margin, 1)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="truncate text-muted-foreground">Eşikte toplam kâr</div>
                <div className={cn('font-medium tabular', total !== null && total < 0 && 'text-danger')}>{formatMoney(total)}</div>
              </div>
            </div>
            <div className="col-span-2 flex justify-end sm:col-span-1 sm:pb-0.5">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Kademeyi kaldır"
                disabled={tiers.length <= 1}
                onClick={() => onTiersChange(tiers.filter((_, i) => i !== index))}
              >
                <Minus />
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
        <div className="text-xs">
          {duplicate ? (
            <span className="text-warning">Aynı adet eşiği birden fazla kez girilmiş.</span>
          ) : anyNegative ? (
            <span className="font-medium text-danger">Kırmızı kademeler maliyetin altında kalıyor.</span>
          ) : (
            <span className="text-muted-foreground">Tüm kademeler kârlı. Eksi indirim fiyatı artırır.</span>
          )}
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => onTiersChange(DEFAULT_TIERS)}>
            <RotateCcw /> Varsayılan
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={tiers.length >= 8}
            onClick={() => {
              const last = tiers.at(-1)
              onTiersChange([...tiers, { minQuantity: (last?.minQuantity ?? 1) * 2, discount: Math.min(99, (last?.discount ?? 0) + 5) }])
            }}
          >
            <Plus /> Kademe ekle
          </Button>
        </div>
      </div>
    </SectionCard>
  )
}
