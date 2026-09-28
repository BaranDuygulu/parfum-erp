import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Lightbulb, Loader2, ShoppingCart } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { SupplierPicker } from '@/components/forms/EntityPicker'
import { useConfirm } from '@/components/forms/confirm'
import { NumberInput } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useMediaQuery } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney, formatNumber, formatQuantity } from '@/lib/format'
import { materialTypeLabels, unitLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, purchasingApi } from '@/services'
import type { PurchaseOrderDetail, PurchaseSuggestion } from '@/types'
import { useVatSettings } from './purchasing-utils'

interface RowState { selected: boolean; quantity: number | null; supplierId: number | null; supplierName: string | null }
interface Row { s: PurchaseSuggestion; state: RowState }

/**
 * Satın alma önerileri: minimum stoğun altındaki ya da tahmini stok süresi kısa malzemeler.
 * Kullanıcı satırları seçer, miktar/tedarikçiyi düzeltir; tedarikçi başına bir TASLAK sipariş oluşturulur. Hiçbir sipariş otomatik verilmez.
 */
export function SuggestionsPanel({ onCreated }: { onCreated: (orders: PurchaseOrderDetail[]) => void }) {
  const { can } = useAuth()
  const canManage = can(P.PurchasingManage)
  // Alış fiyatları satın alma belgesinin parçasıdır: satın alma yetkilisi görür (ürün maliyeti/kâr ayrı yetkidir).
  const showCost = can(P.CostsView, P.PurchasingView)
  const confirm = useConfirm()
  const vat = useVatSettings()
  const wide = useMediaQuery('(min-width: 1024px)')
  const [overrides, setOverrides] = useState<Record<number, RowState>>({})
  const [creating, setCreating] = useState(false)

  const query = useQuery({ queryKey: [keys.purchasing, 'suggestions'], queryFn: purchasingApi.suggestions })

  const rows: Row[] = useMemo(
    () =>
      (query.data ?? []).map((s) => ({
        s,
        state: overrides[s.materialId] ?? { selected: false, quantity: s.suggestedQuantity, supplierId: s.supplierId, supplierName: s.supplierName },
      })),
    [query.data, overrides],
  )

  const update = (row: Row, change: Partial<RowState>) => setOverrides((o) => ({ ...o, [row.s.materialId]: { ...row.state, ...change } }))
  const selected = rows.filter((r) => r.state.selected)
  const allSelected = rows.length > 0 && selected.length === rows.length
  const missingSupplier = selected.filter((r) => !r.state.supplierId)
  const missingQuantity = selected.filter((r) => !r.state.quantity || r.state.quantity <= 0)
  const missingPrice = selected.filter((r) => r.s.lastPrice === null)
  // Tedarikçi başına bir taslak sipariş.
  const groups = new Map<number, { supplierName: string; rows: Row[] }>()
  for (const r of selected) {
    if (!r.state.supplierId) continue
    const g = groups.get(r.state.supplierId) ?? { supplierName: r.state.supplierName ?? 'Tedarikçi', rows: [] }
    g.rows.push(r)
    groups.set(r.state.supplierId, g)
  }
  const estimated = selected.reduce((sum, r) => sum + (r.state.quantity ?? 0) * (r.s.lastPrice ?? 0), 0)

  const toggleAll = (value: boolean) =>
    setOverrides(Object.fromEntries(rows.map((r) => [r.s.materialId, { ...r.state, selected: value }])))

  const create = async () => {
    if (missingSupplier.length || missingQuantity.length || groups.size === 0) return
    const ok = await confirm({
      title: `${groups.size} taslak sipariş oluşturulsun mu?`,
      description: (
        <span className="block space-y-2">
          <span className="block">
            Seçilen {selected.length} kalem tedarikçiye göre gruplanır ve her tedarikçi için bir <b>taslak</b> sipariş açılır. Siparişler tedarikçiye
            verilmez; kontrol edip her birini ayrıca “Siparişi ver” ile onaylarsınız.
          </span>
          <span className="block">
            {[...groups.values()].map((g) => `${g.supplierName} (${g.rows.length} kalem)`).join(' · ')}
          </span>
        </span>
      ),
      confirmText: 'Taslakları oluştur',
    })
    if (!ok) return

    setCreating(true)
    const created: PurchaseOrderDetail[] = []
    const failed: string[] = []
    for (const [supplierId, g] of groups) {
      try {
        const order = await purchasingApi.create({
          supplierId,
          warehouseId: null,
          expectedDate: null,
          notes: 'Satın alma önerilerinden oluşturuldu.',
          placeOrder: false,
          lines: g.rows.map((r) => ({ materialId: r.s.materialId, quantity: r.state.quantity!, unitPrice: r.s.lastPrice ?? 0, vatRate: vat.defaultRate })),
        })
        created.push(order)
        setOverrides((o) => {
          const next = { ...o }
          g.rows.forEach((r) => { next[r.s.materialId] = { ...r.state, selected: false } })
          return next
        })
      } catch (e) {
        failed.push(`${g.supplierName}: ${errorMessage(e)}`)
      }
    }
    setCreating(false)
    if (created.length) {
      toast.success(`${created.length} taslak sipariş oluşturuldu.`, { description: created.map((o) => o.orderNo).join(', ') })
      await invalidateBusinessData()
    }
    if (failed.length) toast.error(`${failed.length} sipariş oluşturulamadı.`, { description: failed.join('\n') })
    if (created.length) onCreated(created)
  }

  if (query.isError) {
    return (
      <div className="rounded-xl border bg-card shadow-soft">
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <Alert className="border-gold/30 bg-gold-soft/40">
        <Lightbulb className="text-gold" />
        <AlertTitle>Öneriler geçmiş tüketime dayalı TAHMİNDİR; miktarı değiştirebilirsiniz.</AlertTitle>
        <AlertDescription>
          Minimum stoğun altına düşen ya da tahmini stok süresi kritik eşiğin altında kalan malzemeler listelenir. Verilmiş siparişlerdeki (yoldaki)
          miktarlar hesaba katılmıştır. Hiçbir sipariş otomatik verilmez; seçtiklerinizden taslak sipariş oluşturulur.
        </AlertDescription>
      </Alert>

      {query.isLoading ? (
        <div className="rounded-xl border bg-card shadow-soft"><TableSkeleton columns={6} /></div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border bg-card shadow-soft">
          <EmptyState
            icon={CheckCircle2}
            title="Şu an satın alma önerisi yok."
            description="Tüm malzemeler minimum stoğun üzerinde ve tahmini stok süreleri yeterli görünüyor."
          />
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border bg-card shadow-soft">
            {canManage && (
              <label className="flex cursor-pointer items-center gap-3 border-b bg-surface/70 px-4 py-2.5 text-sm">
                <Checkbox checked={allSelected ? true : selected.length ? 'indeterminate' : false} onCheckedChange={(v) => toggleAll(v === true)} />
                <span className="font-medium">{selected.length ? `${selected.length} / ${rows.length} kalem seçildi` : `${rows.length} öneri · tümünü seç`}</span>
              </label>
            )}
            {wide ? <SuggestionTable rows={rows} canManage={canManage} showCost={showCost} onChange={update} /> : (
              <ul className="divide-y">
                {rows.map((r) => (
                  <li key={r.s.materialId}><SuggestionCard row={r} canManage={canManage} showCost={showCost} onChange={update} /></li>
                ))}
              </ul>
            )}
          </div>

          {canManage && selected.length > 0 && (
            <div className="sticky bottom-20 z-10 rounded-xl border bg-card p-3 shadow-lift md:bottom-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <div className="font-medium">
                    {selected.length} kalem · {groups.size} tedarikçi
                    {showCost && <span className="text-muted-foreground"> · tahmini {formatMoney(estimated)} (KDV hariç)</span>}
                  </div>
                  {missingSupplier.length > 0 ? (
                    <p className="text-xs text-danger">{missingSupplier.length} kalemde tedarikçi seçilmedi: {missingSupplier.map((r) => r.s.name).join(', ')}</p>
                  ) : missingQuantity.length > 0 ? (
                    <p className="text-xs text-danger">{missingQuantity.length} kalemde miktar sıfır ya da boş.</p>
                  ) : missingPrice.length > 0 ? (
                    <p className="text-xs text-warning">
                      {missingPrice.length} kalemin son alış fiyatı yok; taslağa 0 ₺ ile eklenir, siparişi vermeden önce fiyatı girin.
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">Fiyatlar malzemenin son alış fiyatıdır; taslakta kontrol edebilirsiniz.</p>
                  )}
                </div>
                <Button onClick={() => void create()} disabled={creating || missingSupplier.length > 0 || missingQuantity.length > 0 || groups.size === 0}>
                  {creating ? <Loader2 className="animate-spin" /> : <ShoppingCart />}
                  Seçilenler için sipariş oluştur
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}

interface RowProps { canManage: boolean; showCost: boolean; onChange: (row: Row, change: Partial<RowState>) => void }

function SuggestionTable({ rows, canManage, showCost, onChange }: RowProps & { rows: Row[] }) {
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full text-sm">
        <thead className="bg-surface/70">
          <tr className="border-b text-left text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {canManage && <th className="w-10 px-4 py-2.5" />}
            <th className="px-4 py-2.5">Malzeme</th>
            <th className="px-4 py-2.5 text-right">Stok / kritik</th>
            <th className="px-4 py-2.5 text-right">Ort. tüketim</th>
            <th className="px-4 py-2.5 text-right">Tahmini yeterlilik</th>
            <th className="px-4 py-2.5">Önerilen miktar</th>
            <th className="px-4 py-2.5">Tedarikçi</th>
            {showCost && <th className="px-4 py-2.5 text-right">Son fiyat</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const unit = unitLabels[r.s.unit]
            return (
              <tr key={r.s.materialId} className={cn('border-b align-top last:border-0', r.state.selected && 'bg-gold-soft/25')}>
                {canManage && (
                  <td className="px-4 py-3">
                    <Checkbox checked={r.state.selected} onCheckedChange={(v) => onChange(r, { selected: v === true })} aria-label={`${r.s.name} seç`} />
                  </td>
                )}
                <td className="max-w-80 px-4 py-3">
                  <Link to={`/materials/${r.s.materialId}`} className="font-medium hover:underline">{r.s.name}</Link>
                  <div className="text-xs text-muted-foreground">{r.s.code} · {materialTypeLabels[r.s.type]}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{r.s.reason}</div>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap tabular">
                  <div className={cn(r.s.stock < r.s.minStock && 'font-medium text-danger')}>{formatQuantity(r.s.stock, unit)}</div>
                  <div className="text-xs text-muted-foreground">kritik {formatQuantity(r.s.minStock, unit)}</div>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap tabular">
                  {r.s.averageDailyUsage !== null ? <>{formatQuantity(r.s.averageDailyUsage, unit)}<span className="text-muted-foreground">/gün</span></> : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap"><CoverBadge days={r.s.daysOfCover} /></td>
                <td className="w-44 px-4 py-3">
                  {canManage ? (
                    <NumberInput value={r.state.quantity} onChange={(v) => onChange(r, { quantity: v })} decimals={3} min={0} suffix={unit} />
                  ) : (
                    <span className="tabular">{formatQuantity(r.s.suggestedQuantity, unit)}</span>
                  )}
                  <div className="mt-1 text-[11px] text-muted-foreground">Öneri: {formatQuantity(r.s.suggestedQuantity, unit)}</div>
                </td>
                <td className="w-56 px-4 py-3">
                  {canManage ? (
                    <SupplierPicker
                      value={r.state.supplierId}
                      selectedLabel={r.state.supplierName}
                      invalid={r.state.selected && !r.state.supplierId}
                      placeholder="Tedarikçi seçin"
                      onChange={(s) => onChange(r, { supplierId: s?.id ?? null, supplierName: s?.companyName ?? null })}
                    />
                  ) : r.s.supplierId ? (
                    <Link to={`/suppliers/${r.s.supplierId}`} className="hover:underline">{r.s.supplierName}</Link>
                  ) : (
                    <span className="text-muted-foreground">Tanımlı değil</span>
                  )}
                </td>
                {showCost && <td className="px-4 py-3 text-right whitespace-nowrap tabular">{formatMoney(r.s.lastPrice)}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function SuggestionCard({ row: r, canManage, showCost, onChange }: RowProps & { row: Row }) {
  const unit = unitLabels[r.s.unit]
  return (
    <div className={cn('space-y-3 px-4 py-3.5', r.state.selected && 'bg-gold-soft/25')}>
      <div className="flex items-start gap-3">
        {canManage && (
          <Checkbox className="mt-1" checked={r.state.selected} onCheckedChange={(v) => onChange(r, { selected: v === true })} aria-label={`${r.s.name} seç`} />
        )}
        <div className="min-w-0 flex-1">
          <Link to={`/materials/${r.s.materialId}`} className="font-medium hover:underline">{r.s.name}</Link>
          <div className="text-xs text-muted-foreground">{r.s.code} · {materialTypeLabels[r.s.type]}</div>
          <div className="mt-1 text-xs text-muted-foreground">{r.s.reason}</div>
        </div>
        <CoverBadge days={r.s.daysOfCover} />
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-4">
        <div><dt className="text-muted-foreground">Stok</dt><dd className={cn('tabular', r.s.stock < r.s.minStock && 'font-medium text-danger')}>{formatQuantity(r.s.stock, unit)}</dd></div>
        <div><dt className="text-muted-foreground">Kritik</dt><dd className="tabular">{formatQuantity(r.s.minStock, unit)}</dd></div>
        <div>
          <dt className="text-muted-foreground">Ort. tüketim</dt>
          <dd className="tabular">{r.s.averageDailyUsage !== null ? `${formatQuantity(r.s.averageDailyUsage, unit)}/gün` : '—'}</dd>
        </div>
        {showCost && <div><dt className="text-muted-foreground">Son fiyat</dt><dd className="tabular">{formatMoney(r.s.lastPrice)}</dd></div>}
      </dl>
      {canManage ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-1 text-xs text-muted-foreground">Miktar (öneri {formatQuantity(r.s.suggestedQuantity, unit)})</div>
            <NumberInput value={r.state.quantity} onChange={(v) => onChange(r, { quantity: v })} decimals={3} min={0} suffix={unit} />
          </div>
          <div className="min-w-0">
            <div className="mb-1 text-xs text-muted-foreground">Tedarikçi</div>
            <SupplierPicker
              value={r.state.supplierId}
              selectedLabel={r.state.supplierName}
              invalid={r.state.selected && !r.state.supplierId}
              onChange={(s) => onChange(r, { supplierId: s?.id ?? null, supplierName: s?.companyName ?? null })}
            />
          </div>
        </div>
      ) : (
        <div className="text-xs text-muted-foreground">
          Önerilen: <span className="font-medium text-foreground tabular">{formatQuantity(r.s.suggestedQuantity, unit)}</span>
          {r.s.supplierName && <> · {r.s.supplierName}</>}
        </div>
      )}
    </div>
  )
}

function CoverBadge({ days }: { days: number | null }) {
  if (days === null) return <span className="text-xs text-muted-foreground" title="Son dönemde tüketim yok">Tüketim yok</span>
  const tone = days < 7 ? 'danger' : days < 14 ? 'warning' : 'neutral'
  return (
    <StatusBadge tone={tone} dot={false} className="tabular">
      yaklaşık {formatNumber(days, 0)} gün
    </StatusBadge>
  )
}
