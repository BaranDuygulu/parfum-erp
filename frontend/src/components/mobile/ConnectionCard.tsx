import { Globe, Loader2, RefreshCw, Settings2, Wifi, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { checkConnection, connectionConfig, useConnection } from '@/lib/connection'
import { formatDateTime } from '@/lib/format'
import { isNativeApp } from '@/lib/platform'

/** Android uygulamasında sunucu bağlantı durumu (yerel ağ / uzak / çevrimdışı) ve yeniden deneme. */
export function ConnectionCard({ lastSyncAt, pending }: { lastSyncAt?: string | null; pending?: number }) {
  const state = useConnection()
  const [busy, setBusy] = useState(false)
  if (!isNativeApp()) return null
  const cfg = connectionConfig()
  const label =
    state.mode === 'lan' ? 'Mağaza ağı (Wi-Fi)' : state.mode === 'remote' ? 'İnternet (uzak erişim)' : state.mode === 'checking' ? 'Bağlanıyor…' : state.mode === 'unconfigured' ? 'Ayarlanmadı' : 'Bağlantı yok'
  const Icon = state.mode === 'lan' ? Wifi : state.mode === 'remote' ? Globe : WifiOff
  const ok = state.mode === 'lan' || state.mode === 'remote'

  return (
    <div className="rounded-xl border bg-card p-4 shadow-soft">
      <div className="flex items-center gap-3">
        <Icon className={ok ? 'size-5 text-success' : 'size-5 text-danger'} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{label}</div>
          <div className="truncate text-xs text-muted-foreground">{state.baseUrl ?? cfg.remoteUrl ?? cfg.lanUrls[0] ?? '—'}</div>
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={async () => { setBusy(true); try { await checkConnection() } finally { setBusy(false) } }}>
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Dene
        </Button>
      </div>
      {state.message && !ok && <p className="mt-2 text-xs text-danger">{state.message}</p>}
      <dl className="mt-3 space-y-1 text-xs">
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Son eşitleme</dt><dd>{lastSyncAt ? formatDateTime(lastSyncAt) : '—'}</dd></div>
        {pending !== undefined && <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Gönderilmeyi bekleyen</dt><dd>{pending}</dd></div>}
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Yerel ağ adresi</dt><dd className="truncate">{cfg.lanUrls.join(', ') || '—'}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Uzak adres</dt><dd className="truncate">{cfg.remoteUrl ?? '—'}</dd></div>
      </dl>
      <Button asChild variant="ghost" size="sm" className="mt-2 w-full"><Link to="/baglanti"><Settings2 /> Bağlantı ayarları</Link></Button>
    </div>
  )
}
