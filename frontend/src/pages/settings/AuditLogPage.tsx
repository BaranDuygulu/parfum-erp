import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { endOfMonth, startOfMonth, startOfWeek, startOfYear, subDays, subMonths } from 'date-fns'
import { ArrowRight, History, X } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { LabelBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { DateRangeFilter, type DateFilterValue } from '@/components/data/DateRangeFilter'
import { DetailList, FilterBar, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatRelative, toIsoDate } from '@/lib/format'
import { auditActionLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, usersApi } from '@/services'
import type { AuditAction, AuditLog, AuditQuery, DatePreset } from '@/types'
import { entityTypeLabel, entityTypeLabels, formatAuditValue, parseAuditJson, propertyLabel } from './settings-shared'

const PRESETS: DatePreset[] = ['Today', 'Yesterday', 'ThisWeek', 'ThisMonth', 'LastMonth', 'Last30Days']

/** Hazır dönemi tarih aralığına çevirir (backend DateRange.Resolve ile aynı; hafta pazartesi başlar). */
function resolvePreset(preset: DatePreset): { from: string; to: string } | null {
  const today = new Date()
  switch (preset) {
    case 'Today':
      return { from: toIsoDate(today), to: toIsoDate(today) }
    case 'Yesterday': {
      const y = subDays(today, 1)
      return { from: toIsoDate(y), to: toIsoDate(y) }
    }
    case 'ThisWeek':
      return { from: toIsoDate(startOfWeek(today, { weekStartsOn: 1 })), to: toIsoDate(today) }
    case 'LastWeek': {
      const monday = startOfWeek(today, { weekStartsOn: 1 })
      return { from: toIsoDate(subDays(monday, 7)), to: toIsoDate(subDays(monday, 1)) }
    }
    case 'ThisMonth':
      return { from: toIsoDate(startOfMonth(today)), to: toIsoDate(today) }
    case 'LastMonth': {
      const last = subMonths(today, 1)
      return { from: toIsoDate(startOfMonth(last)), to: toIsoDate(endOfMonth(last)) }
    }
    case 'Last30Days':
      return { from: toIsoDate(subDays(today, 29)), to: toIsoDate(today) }
    case 'ThisYear':
      return { from: toIsoDate(startOfYear(today)), to: toIsoDate(today) }
    default:
      return null
  }
}

const actionOrder: AuditAction[] = ['Create', 'Update', 'Delete', 'Business', 'Login', 'LoginFailed', 'Logout', 'PasswordChange']

/** Denetim kaydı: kim, ne zaman, neyi değiştirdi. Satır → alan bazında değişiklikler. */
export default function AuditLogPage() {
  usePageTitle('Denetim kaydı')
  const { can } = useAuth()
  const list = useListParams({ pageSize: 50 })
  const userId = list.getNumber('userId')
  const action = list.get('action') as AuditAction | undefined
  const entityType = list.get('entityType')
  const preset = list.get('preset') as DatePreset | undefined
  const customFrom = list.get('from')
  const customTo = list.get('to')
  const range = preset && preset !== 'Custom' ? resolvePreset(preset) : customFrom && customTo ? { from: customFrom, to: customTo } : null
  const [selected, setSelected] = useState<AuditLog | null>(null)
  const [, setParams] = useSearchParams()

  /** Tarih filtresini tek URL güncellemesiyle değiştirir (hazır dönem ya da özel aralık); sayfa 1'e döner. */
  const setDate = (nextPreset: DatePreset | null, from?: string, to?: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const key of ['preset', 'from', 'to', 'page']) next.delete(key)
        if (nextPreset) next.set('preset', nextPreset)
        else if (from && to) {
          next.set('from', from)
          next.set('to', to)
        }
        return next
      },
      { replace: true },
    )

  const query: AuditQuery = { page: list.page, pageSize: list.pageSize, search: list.search || undefined, userId, action, entityType, from: range?.from, to: range?.to }
  const logs = useQuery({ queryKey: [keys.audit, query], queryFn: () => usersApi.audit(query), placeholderData: keepPreviousData })
  const canUsers = can(P.UsersManage)
  const users = useQuery({ queryKey: [keys.users], queryFn: usersApi.list, enabled: canUsers, staleTime: 60_000 })

  const dateValue: DateFilterValue = preset && preset !== 'Custom' ? { preset } : { preset: 'Custom', from: customFrom, to: customTo }
  const filtered = !!(list.search || userId || action || entityType || range)

  const columns: DataColumn<AuditLog>[] = [
    {
      key: 'date',
      header: 'Tarih',
      mobile: 'meta',
      label: 'Tarih',
      cell: (a) => (
        <div className="whitespace-nowrap">
          <div className="text-sm tabular">{formatDateTime(a.createdAt)}</div>
          <div className="text-xs text-muted-foreground">{formatRelative(a.createdAt)}</div>
        </div>
      ),
    },
    {
      key: 'user',
      header: 'Kullanıcı',
      label: 'Kullanıcı',
      cell: (a) => <span className={cn('text-sm', !a.userName && 'text-muted-foreground')}>{a.userName ?? 'Sistem'}</span>,
    },
    {
      key: 'action',
      header: 'İşlem',
      mobile: 'value',
      cell: (a) => <LabelBadge value={a.action} map={auditActionLabels} />,
    },
    {
      key: 'entity',
      header: 'Kayıt',
      label: 'Kayıt',
      hideBelow: 'lg',
      cell: (a) => (
        <span className="text-sm whitespace-nowrap">
          {entityTypeLabel(a.entityType)}
          {a.entityId && <span className="text-muted-foreground tabular"> #{a.entityId}</span>}
        </span>
      ),
    },
    {
      key: 'description',
      header: 'Açıklama',
      mobile: 'title',
      cell: (a) => <p className="line-clamp-2 max-w-xl text-sm">{a.description}</p>,
    },
    {
      key: 'ip',
      header: 'IP',
      hideBelow: 'xl',
      mobile: 'hidden',
      cell: (a) => <span className="font-mono text-xs text-muted-foreground">{a.ipAddress ?? '—'}</span>,
    },
  ]

  return (
    <div>
      <PageHeader
        title="Denetim kaydı"
        description="Kim, ne zaman, neyi değiştirdi. Kayıtlar değiştirilemez; ayrıntı için satıra tıklayın."
      />

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Açıklama veya kullanıcı…" />
        {canUsers && (
          <SelectField
            className="sm:w-48"
            value={userId ? String(userId) : null}
            onChange={(v) => list.setFilter('userId', v)}
            emptyLabel="Tüm kullanıcılar"
            options={(users.data ?? []).map((u) => ({ value: String(u.id), label: u.fullName }))}
          />
        )}
        <SelectField
          className="sm:w-44"
          value={action ?? null}
          onChange={(v) => list.setFilter('action', v)}
          emptyLabel="Tüm işlemler"
          options={actionOrder.map((a) => ({ value: a, label: auditActionLabels[a][0] }))}
        />
        <SelectField
          className="sm:w-48"
          value={entityType ?? null}
          onChange={(v) => list.setFilter('entityType', v)}
          emptyLabel="Tüm kayıt türleri"
          options={Object.entries(entityTypeLabels)
            .sort((a, b) => a[1].localeCompare(b[1], 'tr'))
            .map(([value, label]) => ({ value, label }))}
        />
      </FilterBar>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <DateRangeFilter
          value={dateValue}
          presets={PRESETS}
          onChange={(v) => (v.preset === 'Custom' ? setDate(null, v.from, v.to) : setDate(v.preset))}
        />
        {range && (
          <Button variant="ghost" size="sm" onClick={() => setDate(null)}>
            <X /> Tüm zamanlar
          </Button>
        )}
      </div>

      <DataTable
        columns={columns}
        data={logs.data?.items}
        getRowId={(a) => a.id}
        loading={logs.isLoading || logs.isFetching}
        error={logs.error}
        onRetry={() => void logs.refetch()}
        onRowClick={setSelected}
        pagination={{
          page: list.page,
          pageSize: list.pageSize,
          total: logs.data?.totalCount ?? 0,
          onPageChange: list.setPage,
          onPageSizeChange: list.setPageSize,
        }}
        empty={{
          icon: History,
          title: filtered ? 'Filtreye uyan kayıt yok.' : 'Henüz denetim kaydı yok.',
          description: filtered ? 'Tarih aralığını genişletin ya da filtreleri temizleyin.' : undefined,
        }}
      />

      <AuditSheet log={selected} onOpenChange={(open) => !open && setSelected(null)} />
    </div>
  )
}

// ---------------- Ayrıntı ----------------

function AuditSheet({ log, onOpenChange }: { log: AuditLog | null; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={!!log} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
        {log && <AuditDetail log={log} />}
      </SheetContent>
    </Sheet>
  )
}

function AuditDetail({ log }: { log: AuditLog }) {
  const oldValues = parseAuditJson(log.oldValues)
  const newValues = parseAuditJson(log.newValues)
  const rawOld = log.oldValues && !oldValues ? log.oldValues : null
  const rawNew = log.newValues && !newValues ? log.newValues : null
  const fieldKeys = [...new Set([...Object.keys(oldValues ?? {}), ...Object.keys(newValues ?? {})])]
  const isChange = !!oldValues && !!newValues
  return (
    <>
      <SheetHeader className="border-b px-5 py-4 pr-12">
        <div className="flex flex-wrap items-center gap-2">
          <LabelBadge value={log.action} map={auditActionLabels} />
          <span className="text-xs text-muted-foreground">#{log.id}</span>
        </div>
        <SheetTitle className="mt-1.5 text-base leading-snug">{log.description}</SheetTitle>
        <SheetDescription>{formatDateTime(log.createdAt)} · {formatRelative(log.createdAt)}</SheetDescription>
      </SheetHeader>

      <div className="space-y-5 px-5 py-5">
        <DetailList
          items={[
            { label: 'Kullanıcı', value: log.userName ?? 'Sistem' },
            { label: 'İşlem', value: auditActionLabels[log.action]?.[0] ?? log.action },
            { label: 'Kayıt türü', value: entityTypeLabel(log.entityType) },
            { label: 'Kayıt no', value: log.entityId ?? '—' },
            { label: 'IP adresi', value: <span className="font-mono text-xs">{log.ipAddress ?? '—'}</span> },
            { label: 'Zaman', value: formatDateTime(log.createdAt) },
          ]}
        />

        <div>
          <h3 className="mb-2 text-sm font-semibold">{isChange ? 'Değişen alanlar' : newValues ? 'Kaydedilen değerler' : 'Alan bilgisi'}</h3>
          {fieldKeys.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border scrollbar-thin">
              <table className="w-full text-sm">
                <thead className="bg-surface/70 text-xs text-muted-foreground">
                  <tr className="border-b">
                    <th className="h-9 px-3 text-left font-medium">Alan</th>
                    {isChange ? (
                      <>
                        <th className="px-3 text-left font-medium">Eski</th>
                        <th className="w-6 px-0" aria-hidden />
                        <th className="px-3 text-left font-medium">Yeni</th>
                      </>
                    ) : (
                      <th className="px-3 text-left font-medium">{oldValues ? 'Önceki değer' : 'Değer'}</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {fieldKeys.map((k) => (
                    <tr key={k} className="border-b align-top last:border-0">
                      <td className="px-3 py-2 text-xs font-medium whitespace-nowrap text-muted-foreground">{propertyLabel(k)}</td>
                      {isChange ? (
                        <>
                          <td className="px-3 py-2 break-words text-muted-foreground line-through decoration-muted-foreground/40">{formatAuditValue(oldValues[k])}</td>
                          <td className="px-0 py-2 text-muted-foreground"><ArrowRight className="size-3.5" /></td>
                          <td className="px-3 py-2 font-medium break-words">{formatAuditValue(newValues[k])}</td>
                        </>
                      ) : (
                        <td className="px-3 py-2 break-words">{formatAuditValue((newValues ?? oldValues)?.[k])}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : !rawOld && !rawNew ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">Bu kayıtta alan bazında değişiklik bilgisi yok.</p>
          ) : null}
          {(rawOld || rawNew) && (
            <div className="mt-3 space-y-3">
              {rawOld && <RawBlock title="Eski değer (ham)" text={rawOld} />}
              {rawNew && <RawBlock title="Yeni değer (ham)" text={rawNew} />}
            </div>
          )}
        </div>
      </div>
    </>
  )
}

function RawBlock({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <div className="mb-1 text-xs text-muted-foreground">{title}</div>
      <pre className="max-h-64 overflow-auto rounded-lg border bg-surface p-3 font-mono text-xs break-words whitespace-pre-wrap">{text}</pre>
    </div>
  )
}
