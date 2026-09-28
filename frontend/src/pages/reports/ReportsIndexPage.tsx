import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, FileSearch, Lock } from 'lucide-react'
import { createElement, useMemo } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { CardsSkeleton, EmptyState, ErrorState } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { P } from '@/lib/permissions'
import { keys, reportsApi } from '@/services'
import type { ReportDefinition } from '@/types'
import { filterLabels, groupIcon } from './report-meta'

const normalize = (text: string) => text.toLocaleLowerCase('tr-TR')

/** Rapor kataloğu: backend'in rapor tanımları gruplara göre kartlar hâlinde. */
export default function ReportsIndexPage() {
  usePageTitle('Raporlar')
  const { can } = useAuth()
  const list = useListParams()
  const reports = useQuery({ queryKey: [keys.reports, 'definitions'], queryFn: reportsApi.list, staleTime: 10 * 60_000 })

  // Backend finansal raporları zaten süzer; ekranda da yetkiye göre (görüntüleme / finansal) ayrıca süzülür.
  const visible = useMemo(
    () => (reports.data ?? []).filter((r) => (r.requiresFinancial ? can(P.ReportsFinancial) : can(P.ReportsView))),
    [reports.data, can],
  )
  const term = normalize(list.search.trim())
  const filtered = term
    ? visible.filter((r) => normalize(`${r.title} ${r.description} ${r.group}`).includes(term))
    : visible
  const groups = useMemo(() => {
    const map = new Map<string, ReportDefinition[]>()
    for (const r of filtered) map.set(r.group, [...(map.get(r.group) ?? []), r])
    return [...map.entries()]
  }, [filtered])

  return (
    <div>
      <PageHeader
        title="Raporlar"
        description="Satış, kâr, stok, üretim ve cari raporları. Her rapor ekranda görüntülenir, Excel/PDF olarak indirilebilir ve yazdırılabilir."
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Rapor ara…" />
        {!can(P.ReportsFinancial) && (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3.5" /> Kâr, cari ve finans raporları için finansal rapor yetkisi gerekir.
          </span>
        )}
      </FilterBar>

      {reports.isLoading ? (
        <CardsSkeleton count={8} className="lg:grid-cols-3 xl:grid-cols-3" />
      ) : reports.isError ? (
        <div className="rounded-xl border bg-card shadow-soft">
          <ErrorState message={errorMessage(reports.error)} onRetry={() => void reports.refetch()} />
        </div>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border bg-card shadow-soft">
          <EmptyState
            icon={FileSearch}
            title={term ? 'Aramaya uyan rapor bulunamadı.' : 'Görüntüleyebileceğiniz rapor bulunmuyor.'}
            description={term ? 'Farklı bir kelimeyle arayın.' : 'Rapor görme yetkisi için yöneticinize başvurun.'}
            action={term ? <Button variant="outline" size="sm" onClick={() => list.setSearch('')}>Aramayı temizle</Button> : undefined}
          />
        </div>
      ) : (
        <div className="space-y-8">
          {groups.map(([group, items]) => (
              <section key={group} aria-labelledby={`group-${group}`}>
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-surface text-muted-foreground ring-1 ring-border">
                    <GroupIcon group={group} className="size-3.5" />
                  </span>
                  <h2 id={`group-${group}`} className="text-sm font-semibold tracking-tight">{group}</h2>
                  <span className="text-xs text-muted-foreground tabular">{items.length}</span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {items.map((r) => (
                    <ReportCard key={r.key} report={r} />
                  ))}
                </div>
              </section>
          ))}
        </div>
      )}
    </div>
  )
}

function GroupIcon({ group, className }: { group: string; className?: string }) {
  return createElement(groupIcon(group), { className })
}

function ReportCard({ report }: { report: ReportDefinition }) {
  const filters = report.filters.map((f) => filterLabels[f] ?? f)
  return (
    <Link
      to={`/reports/${report.key}`}
      className="group relative flex min-h-36 flex-col rounded-xl border bg-card p-4 shadow-soft transition-all hover:-translate-y-px hover:border-foreground/15 hover:shadow-lift focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface text-muted-foreground transition-colors group-hover:bg-gold-soft group-hover:text-gold">
          <GroupIcon group={report.group} className="size-4" />
        </span>
        <div className="flex items-center gap-1.5">
          {report.requiresFinancial && (
            <StatusBadge tone="gold" dot={false}>
              Finansal
            </StatusBadge>
          )}
          <ArrowUpRight className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
      </div>
      <h3 className="mt-3 font-semibold tracking-tight">{report.title}</h3>
      <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{report.description}</p>
      <p className="mt-auto pt-3 text-xs text-muted-foreground">
        {filters.length ? `Filtreler: ${filters.join(' · ')}` : 'Güncel durum — filtre gerekmez'}
      </p>
    </Link>
  )
}
