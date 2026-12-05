import { CheckCircle2, CircleDashed, Loader2, RefreshCw, XCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { P } from '@/lib/permissions'
import { ConnectionSection } from '@/pages/settings/MobileSyncPage'
import { useMobileSetupData } from './mobile-setup-data'

type CheckState = 'ok' | 'fail' | 'pending' | 'info'

export function CheckRow({ state, title, detail }: { state: CheckState; title: string; detail?: ReactNode }) {
  return (
    <li className="flex items-start gap-3 rounded-lg border px-3 py-2.5 text-sm">
      {state === 'ok' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
        : state === 'fail' ? <XCircle className="mt-0.5 size-4 shrink-0 text-danger" />
          : state === 'pending' ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
            : <CircleDashed className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
      <div className="min-w-0">
        <div className="font-medium">{title}</div>
        {detail && <div className="text-xs break-words text-muted-foreground">{detail}</div>}
      </div>
    </li>
  )
}

/** Sihirbaz: sunucu / API ve yerel ağ (Wi-Fi) kontrolü — gerçek isteklerle. */
export function ServerStepBody() {
  const { can } = useAuth()
  const { h, info, connection } = useMobileSetupData()
  const c = connection.data
  return (
    <div className="space-y-4">
      <ul className="space-y-2">
        <CheckRow state={h.isLoading ? 'pending' : h.data?.ok ? 'ok' : 'fail'} title="Sunucu ve veritabanı"
          detail={h.data ? (h.data.ok ? `Sunucu yanıt veriyor, veritabanı bağlı (${h.data.ms} ms).` : 'Sunucu ya da veritabanı yanıt vermiyor.') : undefined} />
        <CheckRow state={info.isLoading ? 'pending' : info.data ? 'ok' : 'fail'} title="Mobil uygulama API'si"
          detail={info.data ? `Sunucu sürümü ${info.data.serverVersion}.` : info.isError ? 'Mobil API yanıt vermedi.' : undefined} />
        <CheckRow state={connection.isLoading ? 'pending' : c?.lanEnabled && c.lanUrls.length > 0 && c.lanFingerprint ? 'ok' : c?.lanEnabled ? 'fail' : 'info'}
          title="Mağaza ağı (Wi-Fi) erişimi"
          detail={c ? (c.lanEnabled ? (c.lanUrls.length ? `Telefonlar ${c.lanUrls.join(', ')} adresinden bağlanır (https, sertifika parmak iziyle doğrulanır).` : 'Yerel ağ açık ama bu bilgisayarın ağ adresi bulunamadı. Wi-Fi / kablo bağlantısını kontrol edin.') : 'Yerel ağdan erişim kapalı.') : undefined} />
        <CheckRow state={info.data?.apk ? 'ok' : info.isLoading ? 'pending' : 'fail'} title="Android uygulama dosyası (APK)"
          detail={info.data?.apk ? `Sürüm ${info.data.apk.versionName} indirilmeye hazır.` : info.data ? 'Bu kurulumda APK bulunmuyor.' : undefined} />
      </ul>
      {c && <ConnectionSection status={c} canConfigure={can(P.SettingsManage)} apkUrl={null} apkVersion={null} apkSha={null} parts={['lan']} />}
      <Button type="button" variant="outline" size="sm" onClick={() => { void h.refetch(); void info.refetch(); void connection.refetch() }}><RefreshCw /> Yeniden kontrol et</Button>
    </div>
  )
}

/** Sihirbaz: uzak erişim (Cloudflare Tunnel) + HTTPS kontrolü. Hesap / alan adı bilgisi uydurulmaz; kullanıcı girer ya da atlar. */
export function RemoteStepBody() {
  const { can } = useAuth()
  const { connection } = useMobileSetupData()
  if (!connection.data) return connection.isLoading ? <Loader2 className="animate-spin text-muted-foreground" /> : <p className="text-sm text-danger">Bağlantı bilgisi alınamadı.</p>
  return <ConnectionSection status={connection.data} canConfigure={can(P.SettingsManage)} apkUrl={null} apkVersion={null} apkSha={null} parts={['remote']} />
}

/** Sihirbaz: telefon bağlantı bilgisi (QR) ve APK indirme. */
export function MobileStepBody() {
  const { can } = useAuth()
  const { info, connection } = useMobileSetupData()
  if (!connection.data) return connection.isLoading ? <Loader2 className="animate-spin text-muted-foreground" /> : <p className="text-sm text-danger">Bağlantı bilgisi alınamadı.</p>
  return (
    <ConnectionSection status={connection.data} canConfigure={can(P.SettingsManage)} apkUrl={info.data?.apk?.url ?? null}
      apkVersion={info.data?.apk?.versionName ?? null} apkSha={info.data?.apk?.sha256 ?? null} parts={['apk', 'qr']} />
  )
}
