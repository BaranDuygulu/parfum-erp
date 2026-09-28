import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FileText, Printer } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { MiniStat, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime, formatMoney, toIsoDate } from '@/lib/format'
import { accountTransactionTypeLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { customersApi, keys, settingsApi } from '@/services'
import type { CustomerDetail, Statement, StatementLine } from '@/types'
import { balanceLabel } from '../../finance/components/balance'
import { BalanceAmount } from '../../finance/components/BalanceAmount'
import { periodRange, type PeriodKey } from '../../finance/components/period'
import { PeriodFilter } from '../../finance/components/PeriodFilter'

const statementPeriods: PeriodKey[] = ['ThisMonth', 'LastMonth', 'Last3Months', 'Last12Months', 'ThisYear', 'all', 'Custom']
const ALL_TIME_FROM = '2000-01-01'

/** Muhasebe gösterimi: müşteride artı bakiye borç (B), eksi bakiye alacak (A). */
function signed(balance: number) {
  if (Math.abs(balance) < 0.005) return formatMoney(0)
  return `${formatMoney(Math.abs(balance))} (${balance > 0 ? 'B' : 'A'})`
}

/** Cari ekstre: dönem başı devir + hareketler + yürüyen bakiye. Yazdırılabilir. */
export function StatementTab({ customer, onPaymentClick }: { customer: CustomerDetail; onPaymentClick?: (paymentId: number) => void }) {
  const { can } = useAuth()
  const [period, setPeriod] = useState<{ key: PeriodKey; from?: string; to?: string }>({ key: 'Last3Months' })
  const range = period.key === 'all' ? { from: ALL_TIME_FROM, to: toIsoDate(new Date()) } : periodRange(period.key, period.from, period.to)
  const statement = useQuery({
    queryKey: [keys.customers, customer.id, 'statement', range.from, range.to],
    queryFn: () => customersApi.statement(customer.id, range.from, range.to),
    placeholderData: keepPreviousData,
  })
  const data = statement.data
  const canSeeSales = can(P.SalesView, P.PosUse)

  const docCell = (l: StatementLine) => {
    if (!l.documentNo) return <span className="text-muted-foreground">—</span>
    if (l.sourceType === 'Sale' && l.sourceId && canSeeSales) {
      return <Link to={`/sales/${l.sourceId}`} className="whitespace-nowrap hover:underline">{l.documentNo}</Link>
    }
    if (l.sourceType === 'Payment' && l.sourceId && onPaymentClick) {
      return <button type="button" className="whitespace-nowrap hover:underline" onClick={() => onPaymentClick(l.sourceId!)}>{l.documentNo}</button>
    }
    return <span className="whitespace-nowrap">{l.documentNo}</span>
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PeriodFilter
          period={period.key}
          customFrom={period.from}
          customTo={period.to}
          options={statementPeriods}
          onChange={(key, from, to) => setPeriod({ key, from, to })}
        />
        <Button variant="outline" disabled={!data} onClick={printStatement}>
          <Printer /> Yazdır
        </Button>
      </div>

      {statement.isError && !data ? (
        <SectionCard>
          <ErrorState message={errorMessage(statement.error)} onRetry={() => void statement.refetch()} />
        </SectionCard>
      ) : !data ? (
        <SectionCard flush>
          <TableSkeleton rows={6} columns={6} />
        </SectionCard>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <MiniStat label={`Devir (${formatDate(data.from)})`} value={<BalanceAmount type="Customer" balance={data.openingBalance} className="items-start" />} />
            <MiniStat label="Dönem borç (satış)" value={formatMoney(data.totalDebit)} />
            <MiniStat label="Dönem alacak (tahsilat, iade)" value={formatMoney(data.totalCredit)} />
            <MiniStat
              label={`Kapanış (${formatDate(data.to)})`}
              value={<BalanceAmount type="Customer" balance={data.closingBalance} className="items-start" />}
              tone={data.closingBalance > 0 ? 'gold' : 'default'}
            />
          </div>

          <SectionCard
            title="Hesap ekstresi"
            description={`${formatDate(data.from)} – ${formatDate(data.to)} · ${data.lines.length} hareket · Borç: müşteriye yazılan (satış), Alacak: müşteriden düşülen (tahsilat, iade)`}
            flush
          >
            {data.lines.length === 0 && Math.abs(data.openingBalance) < 0.005 ? (
              <EmptyState compact icon={FileText} title="Bu dönemde hareket yok." description="Farklı bir dönem seçmeyi deneyin." />
            ) : (
              <>
                {/* Masaüstü tablo */}
                <div className="hidden overflow-x-auto md:block scrollbar-thin">
                  <table className="w-full text-sm">
                    <thead className="bg-surface/70">
                      <tr className="border-b text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        <th className="h-10 px-4 text-left">Tarih</th>
                        <th className="h-10 px-4 text-left">Belge</th>
                        <th className="h-10 px-4 text-left">İşlem</th>
                        <th className="hidden h-10 px-4 text-left lg:table-cell">Açıklama</th>
                        <th className="hidden h-10 px-4 text-left xl:table-cell">Vade</th>
                        <th className="h-10 px-4 text-right">Borç</th>
                        <th className="h-10 px-4 text-right">Alacak</th>
                        <th className="h-10 px-4 text-right">Bakiye</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b bg-muted/30">
                        <td className="px-4 py-2.5 whitespace-nowrap tabular">{formatDate(data.from)}</td>
                        <td className="px-4 py-2.5 text-muted-foreground">—</td>
                        <td className="px-4 py-2.5 font-medium" colSpan={1}>Devir</td>
                        <td className="hidden px-4 py-2.5 text-muted-foreground lg:table-cell">Dönem başı bakiye</td>
                        <td className="hidden px-4 py-2.5 xl:table-cell" />
                        <td className="px-4 py-2.5" />
                        <td className="px-4 py-2.5" />
                        <td className="px-4 py-2.5 text-right"><BalanceAmount type="Customer" balance={data.openingBalance} /></td>
                      </tr>
                      {data.lines.map((l) => (
                        <tr key={l.id} className="border-b last:border-0 hover:bg-muted/40">
                          <td className="px-4 py-2.5 whitespace-nowrap tabular">{formatDateTime(l.date)}</td>
                          <td className="px-4 py-2.5">{docCell(l)}</td>
                          <td className="px-4 py-2.5 whitespace-nowrap">{accountTransactionTypeLabels[l.type]}</td>
                          <td className="hidden max-w-80 truncate px-4 py-2.5 text-muted-foreground lg:table-cell" title={l.description}>{l.description}</td>
                          <td className="hidden px-4 py-2.5 whitespace-nowrap text-muted-foreground tabular xl:table-cell">{l.dueDate ? formatDate(l.dueDate) : '—'}</td>
                          <td className="px-4 py-2.5 text-right tabular">{l.debit > 0 ? formatMoney(l.debit) : <span className="text-muted-foreground">—</span>}</td>
                          <td className="px-4 py-2.5 text-right tabular">{l.credit > 0 ? formatMoney(l.credit) : <span className="text-muted-foreground">—</span>}</td>
                          <td className="px-4 py-2.5 text-right"><BalanceAmount type="Customer" balance={l.balance} /></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t bg-surface/70 font-medium">
                      <tr>
                        <td className="px-4 py-3" colSpan={3}>Dönem toplamı</td>
                        <td className="hidden px-4 py-3 lg:table-cell" />
                        <td className="hidden px-4 py-3 xl:table-cell" />
                        <td className="px-4 py-3 text-right tabular">{formatMoney(data.totalDebit)}</td>
                        <td className="px-4 py-3 text-right tabular">{formatMoney(data.totalCredit)}</td>
                        <td className="px-4 py-3 text-right"><BalanceAmount type="Customer" balance={data.closingBalance} /></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Mobil kartlar */}
                <ul className="divide-y md:hidden">
                  <li className="flex items-center justify-between gap-3 bg-muted/30 px-4 py-3 text-sm">
                    <span>
                      <span className="block font-medium">Devir</span>
                      <span className="text-xs text-muted-foreground">{formatDate(data.from)} · dönem başı bakiye</span>
                    </span>
                    <BalanceAmount type="Customer" balance={data.openingBalance} />
                  </li>
                  {data.lines.map((l) => (
                    <li key={l.id} className="px-4 py-3 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-medium">{accountTransactionTypeLabels[l.type]} · {docCell(l)}</div>
                          <div className="text-xs text-muted-foreground">{formatDateTime(l.date)}{l.dueDate && ` · vade ${formatDate(l.dueDate)}`}</div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-medium tabular">
                            {l.debit > 0 ? `Borç ${formatMoney(l.debit)}` : `Alacak ${formatMoney(l.credit)}`}
                          </div>
                          <BalanceAmount type="Customer" balance={l.balance} className="text-xs" />
                        </div>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{l.description}</p>
                    </li>
                  ))}
                  <li className="flex items-center justify-between gap-3 bg-surface/70 px-4 py-3 text-sm font-medium">
                    <span>Kapanış</span>
                    <BalanceAmount type="Customer" balance={data.closingBalance} />
                  </li>
                </ul>
              </>
            )}
          </SectionCard>
          <p className="text-xs text-muted-foreground">
            Kapanış bakiyesi: <span className="font-medium text-foreground">{balanceLabel('Customer', data.closingBalance)}</span>. Ekstre sunucudaki
            cari kayıtlardan hesaplanır; yürüyen bakiye tarih sırasıyla yeniden hesaplanır.
          </p>
          <StatementPrint statement={data} customer={customer} />
        </>
      )}
    </div>
  )
}

// ---------------- Yazdırma ----------------

const PRINT_CSS = `
.perp-print-area { display: none; }
@media print {
  body.perp-printing > *:not(.perp-print-area) { display: none !important; }
  body.perp-printing .perp-print-area { display: block; }
  @page { size: A4; margin: 14mm; }
}
`

function printStatement() {
  document.body.classList.add('perp-printing')
  const cleanup = () => {
    document.body.classList.remove('perp-printing')
    window.removeEventListener('afterprint', cleanup)
  }
  window.addEventListener('afterprint', cleanup)
  requestAnimationFrame(() => {
    window.print()
    setTimeout(cleanup, 1000)
  })
}

/** Yalnızca yazdırırken görünen A4 ekstre (body altına portal ile basılır; ekranda gizlidir). */
function StatementPrint({ statement: s, customer: c }: { statement: Statement; customer: CustomerDetail }) {
  const { data: settings } = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  return createPortal(
    <div className="perp-print-area bg-white text-[11px] leading-snug text-black">
      <style>{PRINT_CSS}</style>
      <div className="flex items-start justify-between gap-6 border-b border-black/40 pb-3">
        <div>
          <div className="text-base font-bold">{settings?.companyLegalName || settings?.companyName || ''}</div>
          {settings?.companyAddress && <div>{settings.companyAddress}</div>}
          {(settings?.companyTaxOffice || settings?.companyTaxNumber) && (
            <div>{settings?.companyTaxOffice} {settings?.companyTaxNumber && `VKN: ${settings.companyTaxNumber}`}</div>
          )}
        </div>
        <div className="text-right">
          <div className="text-base font-bold">CARİ HESAP EKSTRESİ</div>
          <div>{formatDate(s.from)} – {formatDate(s.to)}</div>
          <div>Düzenlenme: {formatDateTime(new Date())}</div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <div>
          <div className="font-bold">{c.displayName}</div>
          <div>Müşteri kodu: {c.code}</div>
          {c.address && <div>{c.address}{c.district ? `, ${c.district}` : ''}{c.city ? ` / ${c.city}` : ''}</div>}
          {(c.taxOffice || c.taxNumber) && <div>{c.taxOffice} {c.taxNumber && `VKN/TCKN: ${c.taxNumber}`}</div>}
        </div>
        <div className="text-right">
          <div>Devir bakiyesi: <b>{signed(s.openingBalance)}</b></div>
          <div>Dönem borç toplamı: <b>{formatMoney(s.totalDebit)}</b></div>
          <div>Dönem alacak toplamı: <b>{formatMoney(s.totalCredit)}</b></div>
          <div>Kapanış bakiyesi: <b>{signed(s.closingBalance)}</b></div>
        </div>
      </div>
      <table className="mt-4 w-full border-collapse">
        <thead>
          <tr className="border-y border-black/60 text-left">
            <th className="py-1 pr-2">Tarih</th>
            <th className="py-1 pr-2">Belge no</th>
            <th className="py-1 pr-2">İşlem</th>
            <th className="py-1 pr-2">Açıklama</th>
            <th className="py-1 pr-2">Vade</th>
            <th className="py-1 pr-2 text-right">Borç</th>
            <th className="py-1 pr-2 text-right">Alacak</th>
            <th className="py-1 text-right">Bakiye</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-black/20">
            <td className="py-1 pr-2">{formatDate(s.from)}</td>
            <td className="py-1 pr-2" />
            <td className="py-1 pr-2">Devir</td>
            <td className="py-1 pr-2">Dönem başı bakiye</td>
            <td className="py-1 pr-2" />
            <td className="py-1 pr-2" />
            <td className="py-1 pr-2" />
            <td className="py-1 text-right whitespace-nowrap">{signed(s.openingBalance)}</td>
          </tr>
          {s.lines.map((l) => (
            <tr key={l.id} className="border-b border-black/20 align-top" style={{ breakInside: 'avoid' }}>
              <td className="py-1 pr-2 whitespace-nowrap">{formatDate(l.date)}</td>
              <td className="py-1 pr-2 whitespace-nowrap">{l.documentNo ?? ''}</td>
              <td className="py-1 pr-2 whitespace-nowrap">{accountTransactionTypeLabels[l.type]}</td>
              <td className="py-1 pr-2">{l.description}</td>
              <td className="py-1 pr-2 whitespace-nowrap">{l.dueDate ? formatDate(l.dueDate) : ''}</td>
              <td className="py-1 pr-2 text-right whitespace-nowrap">{l.debit > 0 ? formatMoney(l.debit) : ''}</td>
              <td className="py-1 pr-2 text-right whitespace-nowrap">{l.credit > 0 ? formatMoney(l.credit) : ''}</td>
              <td className="py-1 text-right whitespace-nowrap">{signed(l.balance)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-black/60 font-bold">
            <td className="py-1 pr-2" colSpan={5}>Dönem toplamı</td>
            <td className="py-1 pr-2 text-right whitespace-nowrap">{formatMoney(s.totalDebit)}</td>
            <td className="py-1 pr-2 text-right whitespace-nowrap">{formatMoney(s.totalCredit)}</td>
            <td className="py-1 text-right whitespace-nowrap">{signed(s.closingBalance)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="mt-3">
        (B): borç bakiyesi — müşteri bize borçlu. (A): alacak bakiyesi — müşterinin avansı / alacağı var. Mutabakat için lütfen kapanış
        bakiyesini kendi kayıtlarınızla karşılaştırın.
      </p>
    </div>,
    document.body,
  )
}
