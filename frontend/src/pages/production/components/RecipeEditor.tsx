import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Info, Loader2, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { MaterialPicker } from '@/components/forms/EntityPicker'
import { NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { useDebounce } from '@/hooks'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber, formatPercent, formatQuantity, formatSignedPercent } from '@/lib/format'
import { materialKindLabels, materialTypeLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, recipesApi } from '@/services'
import type { MaterialKind, RecipeCostLine, RecipeItemInput } from '@/types'
import { defaultRecipeUnit, dimensionOf, emptyLine, kindOfType, recipeUnitOptions, toItemInputs, type EditorLine } from '../lib'

interface RecipeEditorProps {
  lines: EditorLine[]
  onChange: (lines: EditorLine[]) => void
  /** Satır key'i → hata mesajı. */
  errors: Record<string, string>
  /** Karşılaştırma için temel versiyonun birim maliyeti (yeni versiyon düzenlenirken). */
  baseUnitCost?: number | null
  baseLabel?: string
  disabled?: boolean
}

/**
 * Reçete kalemleri editörü: malzeme + 1 adet ürün için miktar + birim. Maliyet her değişiklikte sunucuda (kaydetmeden)
 * hesaplanır; sonuç kaydedince yeniden hesaplanır.
 */
export function RecipeEditor({ lines, onChange, errors, baseUnitCost, baseLabel, disabled }: RecipeEditorProps) {
  const { can } = useAuth()
  const showCost = can(P.CostsView)

  const items = toItemInputs(lines)
  const itemsKey = JSON.stringify(items)
  const debouncedKey = useDebounce(itemsKey, 300)
  const preview = useQuery({
    queryKey: [keys.recipes, 'cost-preview', debouncedKey],
    queryFn: () => recipesApi.costPreview(JSON.parse(debouncedKey) as RecipeItemInput[], 1),
    enabled: items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })
  const calculating = items.length > 0 && (itemsKey !== debouncedKey || preview.isFetching)
  const byMaterial = new Map<number, RecipeCostLine>()
  if (items.length > 0) preview.data?.lines.forEach((l) => byMaterial.set(l.materialId, l))

  const update = (key: string, patch: Partial<EditorLine>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)))
  const remove = (key: string) => onChange(lines.filter((l) => l.key !== key))

  const kindOf = (l: EditorLine): MaterialKind | null => l.materialKind ?? (l.materialType ? kindOfType(l.materialType) : null)
  const totals = { Raw: 0, Packaging: 0, Other: 0 }
  for (const l of lines) {
    const cost = l.materialId ? byMaterial.get(l.materialId)?.lineCost : null
    if (cost == null) continue
    const kind = kindOf(l)
    totals[kind ?? 'Other'] += cost
  }
  const unitCost = items.length > 0 ? preview.data?.unitCost ?? null : 0
  const diff = baseUnitCost && unitCost !== null ? ((unitCost - baseUnitCost) / baseUnitCost) * 100 : null

  const cols = showCost
    ? 'md:grid-cols-[minmax(0,1fr)_8.5rem_6.5rem_7.5rem_2.25rem]'
    : 'md:grid-cols-[minmax(0,1fr)_8.5rem_6.5rem_2.25rem]'

  return (
    <div className="space-y-4">
      <div>
        <div className={cn('hidden gap-2 border-b pb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase md:grid', cols)}>
          <span>Malzeme</span>
          <span className="text-right">1 adet için</span>
          <span>Birim</span>
          {showCost && <span className="text-right">Satır maliyeti</span>}
          <span />
        </div>

        {lines.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground md:mt-3">
            Henüz malzeme yok. Esans, alkol, sabitleyici ve ambalaj kalemlerini ekleyin.
          </div>
        ) : (
          <ul className="space-y-2 md:space-y-0">
            {lines.map((line) => {
              const cost = line.materialId ? byMaterial.get(line.materialId) : undefined
              const error = errors[line.key]
              const unitOptions = recipeUnitOptions(line.materialUnit)
              const crossDimension = !!line.materialUnit && dimensionOf(line.unit) !== dimensionOf(line.materialUnit)
              const unconvertible = !!cost && crossDimension && cost.quantity > 0 && cost.quantityInMaterialUnit === 0
              const showConversion = !!cost && !!line.materialUnit && line.unit !== line.materialUnit && cost.quantityInMaterialUnit > 0
              const kind = kindOf(line)
              return (
                <li key={line.key} className="rounded-lg border p-3 md:rounded-none md:border-0 md:border-b md:px-0 md:py-2.5">
                  <div className={cn('grid grid-cols-[minmax(0,1fr)_6.5rem_2.25rem] items-start gap-2', cols)}>
                    <div className="col-span-3 min-w-0 md:col-span-1">
                      <MaterialPicker
                        value={line.materialId}
                        selectedLabel={line.materialName}
                        invalid={!!error}
                        disabled={disabled}
                        onChange={(m) => {
                          if (!m) return
                          if (lines.some((o) => o.key !== line.key && o.materialId === m.id)) {
                            toast.error(`${m.name} reçetede zaten var; miktarını o satırda değiştirin.`)
                            return
                          }
                          const keepUnit = !!line.materialUnit && dimensionOf(line.materialUnit) === dimensionOf(m.unit)
                          update(line.key, {
                            materialId: m.id, materialName: m.name, materialCode: m.code, materialType: m.type, materialKind: m.kind,
                            materialUnit: m.unit, unit: keepUnit ? line.unit : defaultRecipeUnit(m.unit),
                          })
                        }}
                      />
                      <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                        {line.materialType && (
                          <span>
                            {kind ? materialKindLabels[kind] : 'Diğer'} · {materialTypeLabels[line.materialType]}
                            {line.materialCode && ` · ${line.materialCode}`}
                          </span>
                        )}
                        {showConversion && (
                          <span className="tabular">= {formatQuantity(cost!.quantityInMaterialUnit, unitLabels[cost!.materialUnit])} stok biriminde</span>
                        )}
                        {showCost && cost?.unitCost != null && (
                          <span className="tabular">{formatMoney(cost.unitCost)} / {unitLabels[cost.materialUnit]}</span>
                        )}
                      </div>
                      {unconvertible && (
                        <p className="mt-1 flex items-start gap-1 text-xs text-warning">
                          <AlertTriangle className="mt-px size-3.5 shrink-0" />
                          <span>
                            {unitLabels[line.unit]} → {unitLabels[line.materialUnit!]} çevrilemiyor.{' '}
                            <Link to={`/materials/${line.materialId}`} className="underline">Malzeme kartına yoğunluk (g/ml) girin</Link> ya da
                            birimi {unitLabels[line.materialUnit!]} seçin.
                          </span>
                        </p>
                      )}
                      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
                    </div>
                    <NumberInput
                      value={line.quantity}
                      decimals={4}
                      min={0}
                      placeholder="0"
                      invalid={!!error && (!line.quantity || line.quantity <= 0)}
                      disabled={disabled || !line.materialId}
                      onChange={(v) => update(line.key, { quantity: v })}
                    />
                    <SelectField
                      value={line.unit}
                      disabled={disabled || !line.materialId || unitOptions.length === 1}
                      onChange={(v) => v && update(line.key, { unit: v })}
                      options={unitOptions.map((u) => ({ value: u, label: unitLabels[u] }))}
                    />
                    {showCost && (
                      <div className="order-last col-span-3 flex items-baseline justify-between gap-2 text-sm md:order-none md:col-span-1 md:block md:pt-2 md:text-right">
                        <span className="text-xs text-muted-foreground md:hidden">Satır maliyeti</span>
                        <span className="tabular">
                          <span className="font-medium">{cost ? formatMoney(cost.lineCost) : '—'}</span>
                          {cost?.sharePercent != null && <span className="ml-1.5 text-xs text-muted-foreground md:ml-0 md:block">{formatPercent(cost.sharePercent)}</span>}
                        </span>
                      </div>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={disabled}
                      onClick={() => remove(line.key)}
                      aria-label="Satırı sil"
                      title="Satırı sil"
                      className="text-muted-foreground hover:text-danger"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <Button type="button" variant="outline" size="sm" className="mt-3" disabled={disabled} onClick={() => onChange([...lines, emptyLine()])}>
          <Plus /> Malzeme ekle
        </Button>
      </div>

      <div className="rounded-xl border bg-surface/60 p-4">
        {showCost ? (
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <CostBit label="Hammadde" value={totals.Raw} />
              <CostBit label="Ambalaj" value={totals.Packaging} />
              {totals.Other > 0 && <CostBit label="Diğer" value={totals.Other} />}
            </div>
            <div className="sm:text-right">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground sm:justify-end">
                {calculating && <Loader2 className="size-3 animate-spin" />}
                Birim maliyet (1 adet)
              </div>
              <div className="text-2xl font-semibold tabular">{unitCost === null ? '—' : formatMoney(unitCost)}</div>
              {baseUnitCost != null && diff !== null && (
                <div className="text-xs text-muted-foreground tabular">
                  {baseLabel ?? 'Önceki'}: {formatMoney(baseUnitCost)}
                  {Math.abs(diff) >= 0.05 && (
                    <span className={cn('ml-1.5 font-medium', diff > 0 ? 'text-danger' : 'text-success')}>{formatSignedPercent(diff, 1)}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="text-sm text-muted-foreground">{formatNumber(lines.length)} kalem</div>
        )}
        {preview.isError && items.length > 0 && <p className="mt-2 text-xs text-danger">Maliyet hesaplanamadı; kaydederken sunucu yeniden kontrol eder.</p>}
        <p className="mt-3 flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info className="mt-px size-3.5 shrink-0" />
          <span>
            Miktarlar 1 adet ürün içindir. Maliyetler malzemelerin güncel ağırlıklı ortalama maliyetinden otomatik hesaplanır (her mal kabulde
            güncellenir); ml ↔ g çevrimi malzemenin yoğunluğuyla yapılır.
          </span>
        </p>
      </div>
    </div>
  )
}

function CostBit({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium tabular">{formatMoney(value)}</div>
    </div>
  )
}
