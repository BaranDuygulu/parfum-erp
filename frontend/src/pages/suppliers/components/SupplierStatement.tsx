import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Printer, RotateCcw, ScrollText } from 'lucide-react'
import { MiniStat, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { DatePicker } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { useIsMobile } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import { accountTransactionTypeLabels } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { keys, settingsApi, suppliersApi } from '@/services'
import type { StatementLine, SupplierDetail } from '@/types'
import { BalanceAmount } from './BalanceAmount'

export interface StatementRange { from: string | null; to: string | null }

function useStatement(supplierId: number, range: StatementRange) {
  return useQuery({
    queryKey: [keys.suppliers, supplierId, 'statement', range.from, range.to],
    queryFn: () => suppliersApi.statement(supplierId, range.from ?? undefined, range.to ?? undefined),
    enabled: !(range.from && range.to && range.from > range.to),
    placeholderData: keepPreviousData,
  })
}

/** Borç/alacak dilindeki karşılık: tedarikçi carisinde alış ALACAK (borcumuz artar), ödeme BORÇ (borcumuz azalır). */
const MEANING = 'Alışlar “Alacak”, ödemeler “Borç” sütununa yazılır. Bakiye pozitifse tedarikçiye borcumuz vardır.'

/** Tedarikçi ekstresi: tarih aralığı, açılış bakiyesi, hareketler ve yürüyen bakiye. */
export function SupplierStatementTab({ supplier, range, onRangeChange, onOpenReceipt }: {
  supplier: SupplierDetail
  range: StatementRange
  onRangeChange: (range: StatementRange) => void
  onOpenReceipt: (receiptId: number) => void
}) {
  const isMobile = useIsMobile()
  const query = useStatement(supplier.id, range)
  const data = query.data
  const invalidRange = !!(range.from && range.to && range.from > range.to)

  return (
    <SectionCard
      title="Cari ekstre"
      description={data ? `${formatDate(data.from)} – ${formatDate(data.to)} · ${MEANING}` : MEANING}
      flush
      actions={
        <Button size="sm" variant="outline" onClick={() => window.print()} disabled={!data}>
          <Printer /> Yazdır
        </Button>
      }
    >
      <div className="flex flex-col gap-2 border-b px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
          <DatePicker value={range.from} onChange={(from) => onRangeChange({ ...range, from })} placeholder={data ? `Başlangıç: ${formatDate(data.from)}` : 'Başlangıç'} className="sm:w-48" />
          <DatePicker value={range.to} onChange={(to) => onRangeChange({ ...range, to })} placeholder={data ? `Bitiş: ${formatDate(data.to)}` : 'Bitiş'} className="sm:w-48" />
        </div>
        {(range.from || range.to) && (
          <Button variant="ghost" size="sm" onClick={() => onRangeChange({ from: null, to: null })}>
            <RotateCcw /> Son 3 ay
          </Button>
        )}
        {invalidRange && <span className="text-xs text-danger">Başlangıç tarihi bitişten sonra olamaz.</span>}
      </div>

      {invalidRange ? (
        <EmptyState compact icon={ScrollText} title="Tarih aralığını düzeltin." description="Başlangıç tarihi bitiş tarihinden önce olmalı." />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : !data ? (
        <TableSkeleton columns={6} />
      ) : (
        <>
          <div className="grid gap-3 border-b p-4 sm:grid-cols-2 xl:grid-cols-4">
            <MiniStat label="Açılış bakiyesi" value={<BalanceAmount value={data.openingBalance} withCaption className="items-start" />} />
            <MiniStat label="Alışlar (alacak)" value={formatMoney(data.totalCredit)} />
            <MiniStat label="Ödemeler (borç)" value={formatMoney(data.totalDebit)} />
            <MiniStat label="Kapanış bakiyesi" value={<BalanceAmount value={data.closingBalance} withCaption className="items-start" />} />
          </div>

          {data.lines.length === 0 ? (
            <EmptyState compact icon={ScrollText} title="Bu tarih aralığında hareket yok." description="Tarih aralığını genişletmeyi deneyin." />
          ) : isMobile ? (
            <ul className="divide-y">
              <li className="flex justify-between px-4 py-2.5 text-sm text-muted-foreground">
                <span>Açılış bakiyesi</span>
                <BalanceAmount value={data.openingBalance} />
              </li>
              {data.lines.map((l) => (
                <li key={l.id} className={cn('px-4 py-3', l.sourceType === 'PurchaseReceipt' && l.sourceId && 'cursor-pointer active:bg-muted/70')} onClick={() => openLine(l, onOpenReceipt)}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium">{accountTransactionTypeLabels[l.type]} <span className="text-xs font-normal text-muted-foreground tabular">{l.documentNo}</span></div>
                      <div className="truncate text-xs text-muted-foreground">{formatDate(l.date)} · {l.description}</div>
                    </div>
                    <div className="shrink-0 text-right tabular">
                      <div className={cn('font-medium', l.credit > 0 ? 'text-danger' : 'text-success')}>
                        {l.credit > 0 ? `+${formatMoney(l.credit)}` : `−${formatMoney(l.debit)}`}
                      </div>
                      <div className="text-xs text-muted-foreground">Bakiye {formatMoney(l.balance)}</div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-x-auto scrollbar-thin">
              <StatementTable lines={data.lines} opening={data.openingBalance} from={data.from} totals={{ debit: data.totalDebit, credit: data.totalCredit, closing: data.closingBalance }} onOpenReceipt={onOpenReceipt} />
            </div>
          )}
        </>
      )}
    </SectionCard>
  )
}

function openLine(l: StatementLine, onOpenReceipt: (id: number) => void) {
  if (l.sourceType === 'PurchaseReceipt' && l.sourceId) onOpenReceipt(l.sourceId)
}

function StatementTable({ lines, opening, from, totals, onOpenReceipt, print }: {
  lines: StatementLine[]
  opening: number
  from: string
  totals: { debit: number; credit: number; closing: number }
  onOpenReceipt?: (id: number) => void
  print?: boolean
}) {
  const cell = print ? 'px-1.5 py-1' : 'px-4 py-2.5'
  const head = print ? 'border-y border-black/40 text-[10px]' : 'border-b bg-surface/70 text-xs text-muted-foreground'
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className={cn('text-left font-medium tracking-wide uppercase', head)}>
          <th className={cell}>Tarih</th>
          <th className={cell}>İşlem</th>
          <th className={cell}>Belge no</th>
          <th className={cell}>Açıklama</th>
          <th className={cell}>Vade</th>
          <th className={cn(cell, 'text-right')}>Borç</th>
          <th className={cn(cell, 'text-right')}>Alacak</th>
          <th className={cn(cell, 'text-right')}>Bakiye</th>
        </tr>
      </thead>
      <tbody>
        <tr className={cn(print ? 'border-b border-black/15' : 'border-b text-muted-foreground')}>
          <td className={cn(cell, 'tabular')}>{formatDate(from)}</td>
          <td className={cell} colSpan={6}>Açılış bakiyesi</td>
          <td className={cn(cell, 'text-right tabular')}>{formatMoney(opening)}</td>
        </tr>
        {lines.map((l) => {
          const clickable = !print && l.sourceType === 'PurchaseReceipt' && !!l.sourceId
          return (
            <tr
              key={l.id}
              className={cn(print ? 'border-b border-black/15' : 'border-b transition-colors hover:bg-muted/50', clickable && 'cursor-pointer')}
              onClick={clickable && onOpenReceipt ? () => openLine(l, onOpenReceipt) : undefined}
            >
              <td className={cn(cell, 'whitespace-nowrap tabular')}>{formatDate(l.date)}</td>
              <td className={cn(cell, 'whitespace-nowrap')}>{accountTransactionTypeLabels[l.type]}</td>
              <td className={cn(cell, 'whitespace-nowrap tabular')}>{l.documentNo ?? '—'}</td>
              <td className={cn(cell, 'max-w-80')}><span className={cn(!print && 'line-clamp-2')}>{l.description}</span></td>
              <td className={cn(cell, 'whitespace-nowrap tabular')}>{formatDate(l.dueDate)}</td>
              <td className={cn(cell, 'text-right whitespace-nowrap tabular')}>{l.debit ? formatMoney(l.debit) : ''}</td>
              <td className={cn(cell, 'text-right whitespace-nowrap tabular')}>{l.credit ? formatMoney(l.credit) : ''}</td>
              <td className={cn(cell, 'text-right font-medium whitespace-nowrap tabular')}>{formatMoney(l.balance)}</td>
            </tr>
          )
        })}
      </tbody>
      <tfoot>
        <tr className={cn('font-semibold', print ? 'border-t border-black/40' : 'border-t bg-surface/70')}>
          <td className={cell} colSpan={5}>Dönem toplamı · kapanış bakiyesi</td>
          <td className={cn(cell, 'text-right whitespace-nowrap tabular')}>{formatMoney(totals.debit)}</td>
          <td className={cn(cell, 'text-right whitespace-nowrap tabular')}>{formatMoney(totals.credit)}</td>
          <td className={cn(cell, 'text-right whitespace-nowrap tabular')}>{formatMoney(totals.closing)}</td>
        </tr>
      </tfoot>
    </table>
  )
}

/**
 * Ekstrenin yazdırma görünümü. Ekranda görünmez; kâğıtta koyu tema renkleri kullanılamayacağı için sabit siyah/gri tonlar kullanır.
 */
export function SupplierStatementPrint({ supplier, range }: { supplier: SupplierDetail; range: StatementRange }) {
  const query = useStatement(supplier.id, range)
  const settings = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  const data = query.data
  const company = settings.data
  if (!data) return null
  const closing = data.closingBalance
  return (
    <div className="hidden bg-white text-[12px] leading-snug text-black print:block">
      <div className="flex items-start justify-between gap-6 border-b border-black/30 pb-3">
        <div>
          <div className="text-[15px] font-semibold">{company?.companyLegalName || company?.companyName}</div>
          {company?.companyAddress && <div>{company.companyAddress}</div>}
          <div>{[company?.companyPhone && `Tel: ${company.companyPhone}`, company?.companyTaxNumber && `V.No: ${company.companyTaxNumber}`].filter(Boolean).join(' · ')}</div>
        </div>
        <div className="text-right">
          <div className="text-[16px] font-bold tracking-wide">CARİ HESAP EKSTRESİ</div>
          <div>{formatDate(data.from)} – {formatDate(data.to)}</div>
        </div>
      </div>
      <div className="mt-3 rounded border border-black/30 p-2.5">
        <div className="font-semibold">{supplier.companyName} <span className="font-normal text-black/60">({supplier.code})</span></div>
        {(supplier.address || supplier.city) && <div>{[supplier.address, supplier.city].filter(Boolean).join(', ')}</div>}
        {(supplier.taxOffice || supplier.taxNumber) && <div>{[supplier.taxOffice && `V.D.: ${supplier.taxOffice}`, supplier.taxNumber && `V.No: ${supplier.taxNumber}`].filter(Boolean).join(' · ')}</div>}
      </div>
      <div className="mt-4">
        <StatementTable lines={data.lines} opening={data.openingBalance} from={data.from} totals={{ debit: data.totalDebit, credit: data.totalCredit, closing }} print />
      </div>
      <p className="mt-3">
        {formatDate(data.to)} itibarıyla bakiye: <b>{formatMoney(Math.abs(closing))}</b>{' '}
        {closing > 0 ? '(tedarikçiye borcumuz)' : closing < 0 ? '(tedarikçiden alacağımız)' : '(hesap kapalı)'}. {MEANING}
      </p>
      <div className="mt-3 text-[10px] text-black/50">Basım: {formatDateTime(new Date())}</div>
    </div>
  )
}
