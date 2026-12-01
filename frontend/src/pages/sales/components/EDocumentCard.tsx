import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, FileText, Loader2, RefreshCw, Send, XCircle } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { SectionCard } from '@/components/data/layout-blocks'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime } from '@/lib/format'
import type { Tone } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { eDocumentsApi, keys } from '@/services'
import type { EDocumentStatus } from '@/types'

const tone: Record<EDocumentStatus, Tone> = {
  Draft: 'neutral', Sent: 'info', Accepted: 'success', Rejected: 'danger', Failed: 'danger', Cancelled: 'muted',
}
const typeLabel = { EInvoice: 'e-Fatura', EArchive: 'e-Arşiv fatura' } as const

/**
 * Satışın resmî e-belgesi. Entegratör yapılandırılmadıysa yalnız taslak (ETTN) hazırlanır; "kesildi" gibi gösterilmez ve satışa
 * fatura numarası yazılmaz. Resmî numara yalnız entegratör kabulünden sonra görünür.
 */
export function EDocumentCard({ saleId }: { saleId: number }) {
  const { can } = useAuth()
  const manage = can(P.EDocumentsManage)
  const qc = useQueryClient()
  const [cancelReason, setCancelReason] = useState<string | null>(null)
  const info = useQuery({ queryKey: ['edocument', saleId], queryFn: () => eDocumentsApi.forSale(saleId) })
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['edocument', saleId] })
    void qc.invalidateQueries({ queryKey: [keys.sales] })
  }
  const prepare = useMutation({ mutationFn: (type?: 'EInvoice' | 'EArchive') => eDocumentsApi.prepare(saleId, type), onSuccess: done })
  const send = useMutation({
    mutationFn: (id: number) => eDocumentsApi.send(id),
    onSuccess: (d) => {
      toast[d.status === 'Accepted' || d.status === 'Sent' ? 'success' : 'error'](`e-Belge: ${d.statusLabel}`)
      done()
    },
  })
  const refresh = useMutation({ mutationFn: (id: number) => eDocumentsApi.refresh(id), onSuccess: done })
  const cancel = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => eDocumentsApi.cancel(id, reason),
    onSuccess: () => {
      setCancelReason(null)
      done()
    },
  })
  const error = prepare.error ?? send.error ?? refresh.error ?? cancel.error

  if (info.isLoading || !info.data) return null
  const { provider, document: doc, missingInfo, suggestedType, canPrepare } = info.data
  const pending = prepare.isPending || send.isPending || refresh.isPending || cancel.isPending

  return (
    <SectionCard title="e-Fatura / e-Arşiv" description={provider.isConfigured ? provider.name : undefined}>
      <div className="space-y-3 text-sm">
        {!provider.isConfigured && (
          <p className="flex gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-xs">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" />
            <span>Entegratör yapılandırılmadı. Program yalnız taslak hazırlar; resmî fatura kesilmez, GİB'e hiçbir şey gönderilmez.</span>
          </p>
        )}

        {doc ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="size-4 text-muted-foreground" />
              <span className="font-medium">{typeLabel[doc.documentType]}</span>
              <StatusBadge tone={tone[doc.status]}>{doc.statusLabel}</StatusBadge>
            </div>
            {doc.documentNo && <div>Fatura no: <span className="font-medium tabular">{doc.documentNo}</span></div>}
            <div className="text-xs break-all text-muted-foreground">ETTN {doc.ettn}</div>
            <div className="text-xs text-muted-foreground">
              Alıcı: {doc.receiverName}{doc.receiverTaxNumber ? ` · ${doc.receiverTaxNumber}` : ''} · Deneme {doc.attempts}
              {doc.lastAttemptAt ? ` · Son deneme ${formatDateTime(doc.lastAttemptAt)}` : ''}
            </div>
            {doc.lastError && <p className="text-xs text-danger">{doc.lastError}</p>}
          </div>
        ) : (
          <p className="text-muted-foreground">Bu satış için e-belge hazırlanmadı. Önerilen tür: {typeLabel[suggestedType]}.</p>
        )}

        {missingInfo.length > 0 && (
          <div className="rounded-lg border px-3 py-2 text-xs">
            <div className="mb-1 font-medium">Gönderim için eksik bilgiler</div>
            <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
              {missingInfo.map((m) => <li key={m}>{m}</li>)}
            </ul>
          </div>
        )}

        {manage && (
          <div className="flex flex-wrap gap-2">
            {!doc && canPrepare && (
              <>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => prepare.mutate('EArchive')}>
                  {prepare.isPending && <Loader2 className="animate-spin" />} e-Arşiv taslağı
                </Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => prepare.mutate('EInvoice')}>e-Fatura taslağı</Button>
              </>
            )}
            {doc && (doc.status === 'Draft' || doc.status === 'Failed') && (
              <Button size="sm" disabled={pending || !provider.isConfigured || missingInfo.length > 0} onClick={() => send.mutate(doc.id)}
                title={!provider.isConfigured ? 'Entegratör yapılandırılmadı' : undefined}>
                {send.isPending ? <Loader2 className="animate-spin" /> : <Send />} Gönder
              </Button>
            )}
            {doc?.status === 'Sent' && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => refresh.mutate(doc.id)}><RefreshCw /> Durumu sorgula</Button>
            )}
            {doc && (doc.status === 'Draft' || doc.status === 'Failed' || doc.status === 'Rejected') && cancelReason === null && (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setCancelReason('')}><XCircle /> Taslağı iptal et</Button>
            )}
          </div>
        )}

        {doc && cancelReason !== null && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (cancelReason.trim()) cancel.mutate({ id: doc.id, reason: cancelReason.trim() })
            }}
          >
            <Input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="İptal gerekçesi" maxLength={300} autoFocus />
            <Button size="sm" type="submit" variant="destructive" disabled={!cancelReason.trim() || pending}>İptal et</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setCancelReason(null)}>Vazgeç</Button>
          </form>
        )}

        {error != null && <p className="text-xs text-danger">{errorMessage(error)}</p>}
      </div>
    </SectionCard>
  )
}