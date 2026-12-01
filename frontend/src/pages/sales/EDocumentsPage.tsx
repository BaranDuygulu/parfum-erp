import { useQuery } from '@tanstack/react-query'
import { FileText } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { formatDateTime, formatMoney } from '@/lib/format'
import type { Tone } from '@/lib/labels'
import { eDocumentsApi } from '@/services'
import type { EDocumentStatus } from '@/types'

const tone: Record<EDocumentStatus, Tone> = {
  Draft: 'neutral', Sent: 'info', Accepted: 'success', Rejected: 'danger', Failed: 'danger', Cancelled: 'muted',
}
const options = [
  { value: 'all', label: 'Tümü' },
  { value: 'Draft', label: 'Taslak' },
  { value: 'Failed', label: 'Gönderim hatası' },
  { value: 'Sent', label: 'Gönderildi' },
  { value: 'Accepted', label: 'Kabul edildi' },
  { value: 'Rejected', label: 'Reddedildi' },
  { value: 'Cancelled', label: 'İptal' },
]

/** /sales/edocuments — e-Fatura / e-Arşiv belgelerinin durum listesi. Belge hazırlama / gönderme satış detayından yapılır. */
export default function EDocumentsPage() {
  usePageTitle('e-Belgeler')
  const [status, setStatus] = useState('all')
  const provider = useQuery({ queryKey: ['edocument-provider'], queryFn: eDocumentsApi.provider })
  const list = useQuery({ queryKey: ['edocuments', status], queryFn: () => eDocumentsApi.list(status === 'all' ? undefined : status) })

  return (
    <div className="space-y-4">
      <PageHeader title="e-Fatura / e-Arşiv" description="Satışlara bağlı resmî e-belgelerin durumu. Belge, satış detayındaki e-Fatura bölümünden hazırlanır." />
      {provider.data && !provider.data.isConfigured && (
        <Alert>
          <FileText />
          <AlertTitle>Entegratör yapılandırılmadı</AlertTitle>
          <AlertDescription>{provider.data.description}</AlertDescription>
        </Alert>
      )}
      <SectionCard
        title="Belgeler"
        flush
        actions={<div className="w-48"><SelectField value={status} onChange={(v) => setStatus(v ?? 'all')} options={options} /></div>}
      >
        {list.isLoading ? <TableSkeleton rows={5} columns={5} /> : list.isError ? (
          <ErrorState message={errorMessage(list.error)} onRetry={() => void list.refetch()} />
        ) : (list.data ?? []).length === 0 ? (
          <EmptyState icon={FileText} title="Belge yok" description="Seçili durumda e-belge bulunmuyor." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Hazırlandı</th>
                  <th className="px-4 py-2 font-medium">Satış / alıcı</th>
                  <th className="px-4 py-2 font-medium">Tür / durum</th>
                  <th className="px-4 py-2 font-medium">Fatura no</th>
                  <th className="px-4 py-2 text-right font-medium">Tutar</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {list.data!.map((d) => (
                  <tr key={d.id} className="align-top">
                    <td className="px-4 py-2.5 whitespace-nowrap tabular">{formatDateTime(d.createdAt)}</td>
                    <td className="px-4 py-2.5">
                      <Link className="font-medium hover:underline" to={`/sales/${d.saleId}`}>{d.saleNo}</Link>
                      <div className="text-xs text-muted-foreground">{d.receiverName}</div>
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="mb-1 text-xs">{d.documentType === 'EInvoice' ? 'e-Fatura' : 'e-Arşiv'}</div>
                      <StatusBadge tone={tone[d.status]}>{d.statusLabel}</StatusBadge>
                      {d.lastError && <div className="mt-1 max-w-xs text-xs text-danger">{d.lastError}</div>}
                    </td>
                    <td className="px-4 py-2.5 tabular">{d.documentNo ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right font-medium tabular">{formatMoney(d.grandTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  )
}
