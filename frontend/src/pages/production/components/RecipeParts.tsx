import { GitCompareArrows } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { SERIES } from '@/components/charts/chart-kit'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { SectionCard } from '@/components/data/layout-blocks'
import { EmptyState } from '@/components/data/states'
import { SelectField } from '@/components/forms/fields'
import { formatMoney, formatNumber, formatPercent, formatQuantity, formatSignedPercent } from '@/lib/format'
import { materialKindLabels, materialTypeLabels, unitLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import type { MaterialKind, MaterialType, RecipeCostLine, RecipeDetail, RecipeVersion } from '@/types'
import { SummaryRow } from './shared'

type KindResolver = (materialId: number, type: MaterialType) => MaterialKind | null

function KindCell({ kind, type }: { kind: MaterialKind | null; type: MaterialType }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <StatusBadge tone={kind === 'Raw' ? 'info' : kind === 'Packaging' ? 'neutral' : 'muted'} dot={false}>
        {kind ? materialKindLabels[kind] : 'Diğer'}
      </StatusBadge>
      <span className="text-xs text-muted-foreground">{materialTypeLabels[type]}</span>
    </span>
  )
}

// ---------------- Versiyon kalemleri ----------------

export function VersionItemsTable({ version, showCost, kindOf }: { version: RecipeVersion; showCost: boolean; kindOf: KindResolver }) {
  const columns: DataColumn<RecipeCostLine>[] = [
    {
      key: 'material',
      header: 'Malzeme',
      mobile: 'title',
      cell: (l) => (
        <div className="min-w-0">
          <Link to={`/materials/${l.materialId}`} className="font-medium hover:underline">{l.materialName}</Link>
          <div className="truncate text-xs text-muted-foreground">
            {l.materialCode}
            {l.note && ` · ${l.note}`}
          </div>
        </div>
      ),
    },
    { key: 'kind', header: 'Tür', mobile: 'subtitle', hideBelow: 'md', cell: (l) => <KindCell kind={kindOf(l.materialId, l.materialType)} type={l.materialType} /> },
    {
      key: 'quantity',
      header: '1 adet için',
      align: 'right',
      mobile: showCost ? 'meta' : 'value',
      label: 'Miktar',
      cell: (l) => (
        <span className="whitespace-nowrap tabular">
          <span className="font-medium">{formatQuantity(l.quantity, unitLabels[l.unit])}</span>
          {l.unit !== l.materialUnit && (
            <span className="block text-[11px] text-muted-foreground">= {formatQuantity(l.quantityInMaterialUnit, unitLabels[l.materialUnit])}</span>
          )}
        </span>
      ),
    },
    ...(showCost
      ? [
          {
            key: 'unitCost',
            header: 'Birim maliyet',
            align: 'right' as const,
            hideBelow: 'xl' as const,
            mobile: 'hidden' as const,
            cell: (l: RecipeCostLine) => (
              <span className="whitespace-nowrap text-muted-foreground tabular">
                {formatMoney(l.unitCost)} <span className="text-xs">/ {unitLabels[l.materialUnit]}</span>
              </span>
            ),
          },
          {
            key: 'lineCost',
            header: 'Satır maliyeti',
            align: 'right' as const,
            mobile: 'value' as const,
            cell: (l: RecipeCostLine) => <span className="font-medium whitespace-nowrap tabular">{formatMoney(l.lineCost)}</span>,
          },
          {
            key: 'share',
            header: 'Pay',
            align: 'right' as const,
            hideBelow: 'lg' as const,
            label: 'Maliyet payı',
            cell: (l: RecipeCostLine) => (
              <div className="ml-auto flex w-24 flex-col items-end gap-1">
                <span className="text-xs tabular">{formatPercent(l.sharePercent)}</span>
                <span className="h-1 w-full overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full" style={{ width: `${Math.min(100, l.sharePercent ?? 0)}%`, background: SERIES.blue }} />
                </span>
              </div>
            ),
          },
        ]
      : []),
  ]

  return (
    <DataTable
      className="rounded-none border-0 shadow-none"
      columns={columns}
      data={version.cost.lines}
      getRowId={(l) => l.materialId}
      empty={{ title: 'Bu versiyonda malzeme yok.' }}
    />
  )
}

// ---------------- Maliyet özeti ----------------

export function RecipeCostSummary({ recipe, version, kindOf }: { recipe: RecipeDetail; version: RecipeVersion; kindOf: KindResolver }) {
  const totals = { Raw: 0, Packaging: 0, Other: 0 }
  for (const l of version.cost.lines) totals[kindOf(l.materialId, l.materialType) ?? 'Other'] += l.lineCost ?? 0
  const unitCost = version.cost.unitCost
  const sum = totals.Raw + totals.Packaging + totals.Other
  const segments = [
    { key: 'Raw', label: 'Hammadde', value: totals.Raw, color: SERIES.blue },
    { key: 'Packaging', label: 'Ambalaj', value: totals.Packaging, color: SERIES.aqua },
    ...(totals.Other > 0 ? [{ key: 'Other', label: 'Diğer', value: totals.Other, color: SERIES.gold }] : []),
  ]
  const netRetail = recipe.retailPrice / (1 + recipe.vatRate / 100)
  const margin = unitCost !== null && netRetail > 0 ? ((netRetail - unitCost) / netRetail) * 100 : null

  return (
    <SectionCard title="Maliyet özeti" description={`Versiyon ${version.versionNo} · güncel malzeme maliyetleriyle`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted-foreground">Birim maliyet</span>
        <span className="text-2xl font-semibold tabular">{formatMoney(unitCost)}</span>
      </div>
      {sum > 0 && (
        <>
          <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label="Hammadde ve ambalaj maliyet payı">
            {segments.map((s) => (
              <span key={s.key} className="h-full" style={{ width: `${(s.value / sum) * 100}%`, background: s.color }} />
            ))}
          </div>
          <div className="mt-3 space-y-1.5">
            {segments.map((s) => (
              <SummaryRow
                key={s.key}
                label={
                  <span className="inline-flex items-center gap-2">
                    <span className="size-2.5 rounded-sm" style={{ background: s.color }} />
                    {s.label}
                  </span>
                }
                value={
                  <>
                    {formatMoney(s.value)}
                    <span className="ml-1.5 text-xs text-muted-foreground">{formatPercent((s.value / sum) * 100, 0)}</span>
                  </>
                }
              />
            ))}
          </div>
        </>
      )}

      <div className="mt-4 overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-surface/70 text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-1.5 text-left font-medium">Üretim adedi</th>
              <th className="px-3 py-1.5 text-right font-medium">Tahmini toplam</th>
            </tr>
          </thead>
          <tbody>
            {[1, 100, 1000].map((n) => (
              <tr key={n} className="border-t">
                <td className="px-3 py-1.5 tabular">{formatNumber(n)} adet</td>
                <td className="px-3 py-1.5 text-right font-medium tabular">{unitCost === null ? '—' : formatMoney(unitCost * n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 space-y-1.5 border-t pt-3">
        <SummaryRow label="Perakende fiyat (KDV dahil)" value={formatMoney(recipe.retailPrice)} />
        <SummaryRow label="Toptan fiyat" value={formatMoney(recipe.wholesalePrice)} />
        {margin !== null && (
          <SummaryRow
            label="Perakende brüt marj"
            value={<span className={cn('font-medium', margin < 30 ? 'text-warning' : 'text-success')}>{formatPercent(margin)}</span>}
          />
        )}
        <p className="pt-1 text-[11px] text-muted-foreground">Marj, KDV hariç perakende fiyata göre reçete maliyetiyle hesaplanır (yaklaşık).</p>
      </div>
    </SectionCard>
  )
}

// ---------------- Versiyon karşılaştırma ----------------

interface DiffRow {
  materialId: number
  name: string
  code: string
  a: RecipeCostLine | undefined
  b: RecipeCostLine | undefined
  status: 'added' | 'removed' | 'changed' | 'same'
}

export function VersionCompare({ recipe, selectedId, showCost }: { recipe: RecipeDetail; selectedId: number; showCost: boolean }) {
  const versions = recipe.versions // en yeni önce
  const [pair, setPair] = useState<{ a: number | null; b: number | null }>({ a: null, b: null })

  if (versions.length < 2) {
    return (
      <SectionCard title="Versiyon karşılaştırma" actions={<GitCompareArrows className="size-4 text-muted-foreground" />}>
        <EmptyState compact icon={GitCompareArrows} title="Karşılaştırma için en az iki versiyon gerekir." description="Formülü değiştirmek için yeni versiyon ekleyin; iki versiyonun kalem ve maliyet farkları burada görünür." />
      </SectionCard>
    )
  }

  const selectedIndex = Math.max(0, versions.findIndex((v) => v.id === selectedId))
  const defaultB = versions[selectedIndex === versions.length - 1 ? selectedIndex - 1 : selectedIndex]
  const defaultA = versions[selectedIndex === versions.length - 1 ? selectedIndex : selectedIndex + 1]
  const a = versions.find((v) => v.id === pair.a) ?? defaultA
  const b = versions.find((v) => v.id === pair.b) ?? defaultB

  const ids = [...new Set([...a.cost.lines.map((l) => l.materialId), ...b.cost.lines.map((l) => l.materialId)])]
  const rows: DiffRow[] = ids.map((id) => {
    const la = a.cost.lines.find((l) => l.materialId === id)
    const lb = b.cost.lines.find((l) => l.materialId === id)
    const ref = (la ?? lb)!
    const same = !!la && !!lb && la.quantityInMaterialUnit === lb.quantityInMaterialUnit && la.quantity === lb.quantity && la.unit === lb.unit
    return { materialId: id, name: ref.materialName, code: ref.materialCode, a: la, b: lb, status: !la ? 'added' : !lb ? 'removed' : same ? 'same' : 'changed' }
  })
  const order = { changed: 0, added: 1, removed: 2, same: 3 }
  rows.sort((x, y) => order[x.status] - order[y.status])
  const changes = rows.filter((r) => r.status !== 'same').length
  const costA = a.cost.unitCost
  const costB = b.cost.unitCost
  const costDiff = costA !== null && costB !== null ? costB - costA : null

  const qtyCell = (row: DiffRow, which: 'a' | 'b') => {
    const line = row[which]
    if (!line) return <span className="text-muted-foreground">—</span>
    const sameUnit = !!row.a && !!row.b && row.a.unit === row.b.unit
    const unit = sameUnit || !(row.a && row.b) ? line.unit : line.materialUnit
    const value = unit === line.unit ? line.quantity : line.quantityInMaterialUnit
    return <span className="whitespace-nowrap tabular">{formatQuantity(value, unitLabels[unit])}</span>
  }

  const columns: DataColumn<DiffRow>[] = [
    {
      key: 'material',
      header: 'Malzeme',
      mobile: 'title',
      cell: (r) => (
        <div className={cn('min-w-0', r.status === 'same' && 'text-muted-foreground')}>
          <div className="truncate font-medium">{r.name}</div>
          <div className="text-xs text-muted-foreground">{r.code}</div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Değişiklik',
      mobile: 'value',
      cell: (r) =>
        r.status === 'added' ? (
          <StatusBadge tone="success">Eklendi</StatusBadge>
        ) : r.status === 'removed' ? (
          <StatusBadge tone="danger">Çıkarıldı</StatusBadge>
        ) : r.status === 'changed' ? (
          <StatusBadge tone="warning">Miktar değişti</StatusBadge>
        ) : (
          <span className="text-xs text-muted-foreground">Aynı</span>
        ),
    },
    { key: 'a', header: `v${a.versionNo}`, align: 'right', label: `v${a.versionNo} miktar`, cell: (r) => qtyCell(r, 'a') },
    { key: 'b', header: `v${b.versionNo}`, align: 'right', label: `v${b.versionNo} miktar`, cell: (r) => qtyCell(r, 'b') },
    {
      key: 'delta',
      header: 'Fark',
      align: 'right',
      hideBelow: 'md',
      cell: (r) => {
        if (r.status === 'same') return <span className="text-muted-foreground">—</span>
        const ref = r.a ?? r.b!
        const useRecipeUnit = !!r.a && !!r.b && r.a.unit === r.b.unit
        const unit = useRecipeUnit || !(r.a && r.b) ? ref.unit : ref.materialUnit
        const qa = r.a ? (unit === r.a.unit ? r.a.quantity : r.a.quantityInMaterialUnit) : 0
        const qb = r.b ? (unit === r.b.unit ? r.b.quantity : r.b.quantityInMaterialUnit) : 0
        const d = qb - qa
        return (
          <span className={cn('whitespace-nowrap tabular', d > 0 ? 'text-danger' : 'text-success')}>
            {d > 0 ? '+' : '−'}
            {formatQuantity(Math.abs(d), unitLabels[unit])}
          </span>
        )
      },
    },
    ...(showCost
      ? [
          {
            key: 'cost',
            header: 'Maliyet farkı',
            align: 'right' as const,
            hideBelow: 'lg' as const,
            label: 'Maliyet farkı',
            cell: (r: DiffRow) => {
              const d = (r.b?.lineCost ?? 0) - (r.a?.lineCost ?? 0)
              if (r.status === 'same' || Math.abs(d) < 0.005) return <span className="text-muted-foreground">—</span>
              return (
                <span className={cn('whitespace-nowrap tabular', d > 0 ? 'text-danger' : 'text-success')}>
                  {d > 0 ? '+' : '−'}
                  {formatMoney(Math.abs(d))}
                </span>
              )
            },
          },
        ]
      : []),
  ]

  const options = versions.map((v) => ({ value: String(v.id), label: `v${v.versionNo}${v.isActive ? ' (aktif)' : ''}` }))

  return (
    <SectionCard
      title="Versiyon karşılaştırma"
      description={changes === 0 ? 'Seçilen iki versiyonun kalemleri aynı.' : `${changes} kalemde fark var. Maliyetler iki versiyon için de güncel malzeme maliyetiyle hesaplanır.`}
      flush
    >
      <div className="flex flex-col gap-3 border-b px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <SelectField className="w-32" size="sm" value={String(a.id)} onChange={(v) => v && setPair({ a: Number(v), b: b.id })} options={options} />
          <span className="text-muted-foreground">→</span>
          <SelectField className="w-32" size="sm" value={String(b.id)} onChange={(v) => v && setPair({ a: a.id, b: Number(v) })} options={options} />
        </div>
        {showCost && costDiff !== null && (
          <div className="text-sm tabular sm:text-right">
            <span className="text-muted-foreground">Birim maliyet </span>
            {formatMoney(costA)} → <span className="font-semibold">{formatMoney(costB)}</span>
            {Math.abs(costDiff) >= 0.005 && costA ? (
              <span className={cn('ml-1.5 font-medium', costDiff > 0 ? 'text-danger' : 'text-success')}>
                {formatSignedPercent((costDiff / costA) * 100, 1)}
              </span>
            ) : null}
          </div>
        )}
      </div>
      {a.id === b.id ? (
        <EmptyState compact title="Aynı versiyon seçildi." description="Karşılaştırmak için iki farklı versiyon seçin." />
      ) : (
        <DataTable
          className="rounded-none border-0 shadow-none"
          columns={columns}
          data={rows}
          getRowId={(r) => r.materialId}
          rowClassName={(r) => (r.status === 'same' ? 'opacity-70' : undefined)}
        />
      )}
    </SectionCard>
  )
}

