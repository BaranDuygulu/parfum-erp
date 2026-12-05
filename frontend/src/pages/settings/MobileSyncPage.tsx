import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2, Cloud, Download, Globe, KeyRound, Loader2, LogOut, RefreshCw, ShieldCheck, Smartphone, Unplug, Wifi, XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { KpiCard, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Field } from '@/components/forms/fields'
import { QrImage } from '@/components/mobile/QrImage'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { buildConnectionQr } from '@/lib/connection'
import { formatDateTime, formatRelative } from '@/lib/format'
import { P } from '@/lib/permissions'
import { formatFingerprint } from '@/lib/platform'
import { mobileAdminApi, mobileApi } from '@/services'
import type { ConnectionStatus, MobileSyncStatus } from '@/types'

const kindLabels: Record<string, string> = {
  sale: 'Aracı satışı', 'sale-cancel': 'Aracı satış iptali', collection: 'Aracı tahsilatı', customer: 'Aracı müşterisi', 'pos-sale': 'POS satışı (telefon)',
}
const statusLabels: Record<MobileSyncStatus, string> = { Success: 'Başarılı', Duplicate: 'Mükerrer (tekrar gönderim)', Rejected: 'Reddedildi' }
const tunnelLabels: Record<string, string> = {
  connected: 'Bağlı', starting: 'Bağlanıyor', error: 'Hata', off: 'Kapalı', 'not-configured': 'Yapılandırılmadı',
}

function StatusBadge({ status }: { status: MobileSyncStatus }) {
  return <Badge variant={status === 'Rejected' ? 'destructive' : status === 'Duplicate' ? 'secondary' : 'outline'}>{statusLabels[status]}</Badge>
}

const isOnline = (lastSeen: string) => Date.now() - new Date(lastSeen).getTime() < 5 * 60_000

/** Yönetici: Android uygulaması ve senkronizasyon yönetimi, yerel ağ ve uzak erişim (Cloudflare Tunnel). */
export default function MobileSyncPage() {
  usePageTitle('Mobil ve senkronizasyon')
  const qc = useQueryClient()
  const confirm = useConfirm()
  const { can } = useAuth()
  const [eventFilter, setEventFilter] = useState<MobileSyncStatus | 'all'>('all')
  const overview = useQuery({ queryKey: ['mobile-admin', 'overview'], queryFn: mobileAdminApi.overview, refetchInterval: 30_000 })
  const connection = useQuery({ queryKey: ['mobile-admin', 'connection'], queryFn: mobileAdminApi.connection, refetchInterval: 15_000 })
  const info = useQuery({ queryKey: ['mobile', 'info'], queryFn: mobileApi.info })
  const events = useQuery({
    queryKey: ['mobile-admin', 'events', eventFilter],
    queryFn: () => mobileAdminApi.events({ status: eventFilter === 'all' ? undefined : eventFilter, take: 200 }),
  })
  const refresh = () => void qc.invalidateQueries({ queryKey: ['mobile-admin'] })

  const revoke = useMutation({
    mutationFn: mobileAdminApi.revokeSession,
    onSuccess: () => { toast.success('Oturum kapatıldı. Telefon bir sonraki istekte giriş ekranına döner.'); refresh() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const access = useMutation({
    mutationFn: (v: { id: number; enabled: boolean }) => mobileAdminApi.setMobileAccess(v.id, v.enabled),
    onSuccess: (_, v) => { toast.success(v.enabled ? 'Mobil erişim açıldı.' : 'Mobil erişim kapatıldı; açık telefon oturumları sonlandırıldı.'); refresh() },
    onError: (e) => toast.error(errorMessage(e)),
  })
  const handled = useMutation({
    mutationFn: mobileAdminApi.handleResetRequest,
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  })

  if (overview.isLoading) return <PageSkeleton />
  if (overview.isError || !overview.data) return <ErrorState message={errorMessage(overview.error)} onRetry={() => void overview.refetch()} />
  const o = overview.data
  const androidSessions = o.sessions.filter((s) => s.client === 'android')

  return (
    <div className="space-y-5">
      <PageHeader
        title="Mobil ve Senkronizasyon"
        description="Android uygulaması, bağlı telefonlar, gönderilen kayıtlar ve bağlantı ayarları."
        actions={<Button variant="outline" onClick={refresh}><RefreshCw /> Yenile</Button>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="Açık telefon oturumu" value={o.activeMobileSessions} icon={Smartphone} hint={`${o.onlineLast5Minutes} tanesi son 5 dakikada çevrimiçi`} />
        <KpiCard label="Telefonda bekleyen kayıt" value={o.pendingOperations} icon={RefreshCw} hint="Telefon bağlanınca gönderilir" />
        <KpiCard label="Hatalı kayıt" value={o.failedOperations} icon={XCircle} hint="Telefonda düzeltilmeyi bekliyor" />
        <KpiCard label="Bugün mobil satış" value={o.mobileSalesToday} icon={CheckCircle2} hint={`7 gün: ${o.successLast7Days} başarılı · ${o.duplicateLast7Days} mükerrer · ${o.rejectedLast7Days} red`} />
      </div>

      <Tabs defaultValue="connect">
        <TabsList className="flex-wrap">
          <TabsTrigger value="connect">Bağlantı ve uygulama</TabsTrigger>
          <TabsTrigger value="devices">Telefonlar ({androidSessions.length})</TabsTrigger>
          <TabsTrigger value="users">Mobil erişim</TabsTrigger>
          <TabsTrigger value="events">Senkronizasyon kayıtları</TabsTrigger>
          <TabsTrigger value="requests">Şifre talepleri {o.resetRequests.length > 0 && <Badge className="ml-1">{o.resetRequests.length}</Badge>}</TabsTrigger>
        </TabsList>

        <TabsContent value="connect" className="space-y-5">
          {connection.data ? <ConnectionSection status={connection.data} canConfigure={can(P.SettingsManage)} apkUrl={info.data?.apk ? info.data.apk.url : null}
            apkVersion={info.data?.apk?.versionName ?? null} apkSha={info.data?.apk?.sha256 ?? null} /> : connection.isError
            ? <ErrorState message={errorMessage(connection.error)} onRetry={() => void connection.refetch()} /> : <PageSkeleton />}
        </TabsContent>

        <TabsContent value="devices">
          <SectionCard title="Bağlı telefonlar" description="Kaybolan ya da el değiştiren telefonun oturumunu buradan kapatın; telefon yeniden giriş yapmadan veri göremez." flush>
            {androidSessions.length === 0 ? <EmptyState compact title="Henüz telefon bağlanmadı" description="Android uygulamasıyla giriş yapılınca burada görünür." /> : (
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Kullanıcı</TableHead><TableHead>Cihaz</TableHead><TableHead>Son görülme</TableHead><TableHead>Son eşitleme</TableHead>
                  <TableHead className="text-right">Bekleyen / hatalı</TableHead><TableHead>Durum</TableHead><TableHead />
                </TableRow></TableHeader>
                <TableBody>
                  {androidSessions.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell><div className="font-medium">{s.userName}</div><div className="text-xs text-muted-foreground">{s.roles.join(', ')}</div></TableCell>
                      <TableCell><div>{s.deviceName ?? 'Android'}</div><div className="text-xs text-muted-foreground">{s.appVersion ? `Uygulama ${s.appVersion}` : ''}{s.lastIp ? ` · ${s.lastIp}` : ''}</div></TableCell>
                      <TableCell title={formatDateTime(s.lastSeenAt)}>{formatRelative(s.lastSeenAt)}</TableCell>
                      <TableCell>{s.lastSyncAt ? formatRelative(s.lastSyncAt) : '—'}</TableCell>
                      <TableCell className="text-right tabular">{s.pendingOperations} / <span className={s.failedOperations ? 'text-danger' : ''}>{s.failedOperations}</span></TableCell>
                      <TableCell>
                        {!s.active ? <Badge variant="secondary">Kapalı{s.revokedReason ? ` · ${s.revokedReason}` : ''}</Badge>
                          : isOnline(s.lastSeenAt) ? <Badge className="bg-success text-white">Çevrimiçi</Badge> : <Badge variant="outline">Açık</Badge>}
                      </TableCell>
                      <TableCell className="text-right">
                        {s.active && (
                          <Button size="sm" variant="outline" disabled={revoke.isPending} onClick={async () => {
                            if (await confirm({ title: 'Telefon oturumu kapatılsın mı?', description: `${s.userName} · ${s.deviceName ?? 'Android'}. Telefonda gönderilmemiş kayıt varsa, kullanıcı tekrar giriş yapınca gönderilir.`, confirmText: 'Oturumu kapat', destructive: true })) revoke.mutate(s.id)
                          }}><LogOut /> Oturumu kapat</Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="users">
          <SectionCard title="Kullanıcıların mobil erişimi" description="Kapatılan kullanıcı Android uygulamasıyla giriş yapamaz (masaüstü / tarayıcı erişimi etkilenmez). Rol ve yetkiler Kullanıcılar ekranından yönetilir." flush>
            <Table>
              <TableHeader><TableRow><TableHead>Kullanıcı</TableHead><TableHead>Rol</TableHead><TableHead>Son mobil giriş</TableHead><TableHead className="text-right">Açık oturum</TableHead><TableHead className="text-right">Mobil erişim</TableHead></TableRow></TableHeader>
              <TableBody>
                {o.users.map((u) => (
                  <TableRow key={u.id} className={u.isActive ? '' : 'opacity-60'}>
                    <TableCell><div className="font-medium">{u.fullName}</div><div className="text-xs text-muted-foreground">{u.email}{!u.isActive && ' · pasif'}</div></TableCell>
                    <TableCell>{u.roles.join(', ')}</TableCell>
                    <TableCell>{u.lastMobileSeenAt ? formatRelative(u.lastMobileSeenAt) : '—'}</TableCell>
                    <TableCell className="text-right tabular">{u.activeMobileSessions}</TableCell>
                    <TableCell className="text-right">
                      <Switch checked={u.mobileAccessEnabled} disabled={access.isPending} aria-label={`${u.fullName} mobil erişim`}
                        onCheckedChange={(enabled) => access.mutate({ id: u.id, enabled })} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </SectionCard>
        </TabsContent>

        <TabsContent value="events">
          <SectionCard
            title="Senkronizasyon kayıtları"
            description="Telefonlardan gelen kayıtlar. Mükerrer: aynı kayıt bağlantı kopması nedeniyle tekrar gönderildi, ikinci kez işlenmedi."
            actions={
              <div className="flex flex-wrap gap-1">
                {(['all', 'Success', 'Duplicate', 'Rejected'] as const).map((f) => (
                  <Button key={f} size="sm" variant={eventFilter === f ? 'default' : 'outline'} onClick={() => setEventFilter(f)}>{f === 'all' ? 'Tümü' : statusLabels[f]}</Button>
                ))}
              </div>
            }
            flush
          >
            {events.isLoading ? <div className="p-4 text-sm text-muted-foreground">Yükleniyor…</div> : (events.data ?? []).length === 0 ? <EmptyState compact title="Kayıt yok" /> : (
              <Table>
                <TableHeader><TableRow><TableHead>Zaman</TableHead><TableHead>Kullanıcı</TableHead><TableHead>İşlem</TableHead><TableHead>Belge</TableHead><TableHead>Sonuç</TableHead><TableHead>Açıklama</TableHead></TableRow></TableHeader>
                <TableBody>
                  {events.data!.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(e.createdAt)}</TableCell>
                      <TableCell>{e.userName}<div className="text-xs text-muted-foreground">{e.client === 'android' ? 'Android' : 'Tarayıcı'}</div></TableCell>
                      <TableCell>{kindLabels[e.kind] ?? e.kind}</TableCell>
                      <TableCell>{e.documentNo ?? '—'}</TableCell>
                      <TableCell><StatusBadge status={e.status} /></TableCell>
                      <TableCell className="max-w-xs truncate text-xs text-muted-foreground" title={e.message ?? undefined}>{e.message ?? ''}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SectionCard>
        </TabsContent>

        <TabsContent value="requests">
          <SectionCard title="Şifremi unuttum talepleri" description="Kullanıcılar giriş ekranından talep bırakır. Kullanıcılar ekranından geçici şifre verip talebi kapatın." flush>
            {o.resetRequests.length === 0 ? <EmptyState compact title="Bekleyen talep yok" /> : (
              <Table>
                <TableHeader><TableRow><TableHead>Zaman</TableHead><TableHead>E-posta</TableHead><TableHead>Kullanıcı</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {o.resetRequests.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{formatDateTime(r.createdAt)}</TableCell>
                      <TableCell>{r.email}</TableCell>
                      <TableCell>{r.userName ?? <span className="text-muted-foreground">Kayıtlı kullanıcı değil</span>}</TableCell>
                      <TableCell className="text-right"><Button size="sm" variant="outline" onClick={() => handled.mutate(r.id)}><KeyRound /> İşlendi</Button></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SectionCard>
        </TabsContent>
      </Tabs>
    </div>
  )
}

export type ConnectionPart = 'qr' | 'apk' | 'lan' | 'remote'

/** Bağlantı kartları (Mobil ve senkronizasyon ekranı ve ilk kurulum sihirbazı ortak kullanır). */
export function ConnectionSection({ status, canConfigure, apkUrl, apkVersion, apkSha, parts = ['qr', 'apk', 'lan', 'remote'] }: {
  status: ConnectionStatus; canConfigure: boolean; apkUrl: string | null; apkVersion: string | null; apkSha: string | null; parts?: ConnectionPart[]
}) {
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [token, setToken] = useState('')
  const [publicUrl, setPublicUrl] = useState(status.publicUrl ?? '')
  const set = (s: ConnectionStatus) => qc.setQueryData(['mobile-admin', 'connection'], s)
  const lan = useMutation({ mutationFn: mobileAdminApi.setLan, onSuccess: (s) => { set(s); toast.success('Yerel ağ ayarı kaydedildi.') }, onError: (e) => toast.error(errorMessage(e)) })
  const cloudflare = useMutation({
    mutationFn: () => mobileAdminApi.configureCloudflare({ tunnelToken: token.trim(), publicUrl: publicUrl.trim() }),
    onSuccess: (s) => { set(s); setToken(''); toast.success('Uzak erişim kaydedildi; tünel başlatılıyor.') },
    onError: (e) => toast.error(errorMessage(e), { duration: 10000 }),
  })
  const disable = useMutation({ mutationFn: mobileAdminApi.disableRemote, onSuccess: (s) => { set(s); toast.success('Uzak erişim kapatıldı.') }, onError: (e) => toast.error(errorMessage(e)) })
  const check = useMutation({ mutationFn: mobileAdminApi.checkRemote })

  const lanUrls = status.lanEnabled ? status.lanUrls : []
  const qr = buildConnectionQr({ remoteUrl: status.publicUrl, lanUrls, fingerprint: status.lanFingerprint })
  const hasTarget = !!status.publicUrl || (lanUrls.length > 0 && !!status.lanFingerprint)
  // APK indirme: telefon tarayıcısı için uzak adres tercih edilir (yerel ağ sertifikası tarayıcıda uyarı verir).
  const apkLink = apkUrl ? (status.publicUrl ? `${status.publicUrl}${apkUrl}` : lanUrls[0] ? `${lanUrls[0]}${apkUrl}` : null) : null

  return (
    <div className={parts.length > 1 ? 'grid gap-5 xl:grid-cols-2' : 'grid gap-5'}>
      {parts.includes('qr') && <SectionCard title="Uygulama bağlantı kodu" description="Telefonda Altaylı Parfüme uygulamasını açın → QR kodu okut. Kod yalnız adres ve sertifika parmak izi içerir; şifre içermez.">
        {hasTarget ? (
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            <QrImage value={qr} size={220} className="rounded-lg border bg-white p-2" />
            <dl className="min-w-0 flex-1 space-y-2 text-sm">
              <div><dt className="text-xs text-muted-foreground">Mağaza ağı (Wi-Fi)</dt><dd className="break-all">{lanUrls.join(', ') || 'Kapalı'}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Uzak adres (internet)</dt><dd className="break-all">{status.publicUrl ?? 'Yapılandırılmadı'}</dd></div>
              {status.lanFingerprint && <div><dt className="text-xs text-muted-foreground">Sertifika parmak izi (telefonda elle girişte karşılaştırın)</dt><dd className="font-mono text-[11px] break-all">{formatFingerprint(status.lanFingerprint)}</dd></div>}
            </dl>
          </div>
        ) : (
          <Alert><AlertDescription>Bağlantı adresi yok: yerel ağı açın ya da uzak erişimi yapılandırın.</AlertDescription></Alert>
        )}
      </SectionCard>}

      {parts.includes('apk') && <SectionCard title="Android uygulamasını indir" description="Telefonun kamerasıyla okutun ya da bağlantıyı telefona gönderin. Kurulumda 'bilinmeyen kaynaklardan yükleme' izni istenir.">
        {apkLink ? (
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            <QrImage value={apkLink} size={180} className="rounded-lg border bg-white p-2" />
            <div className="min-w-0 flex-1 space-y-2 text-sm">
              <div>Sürüm <b>{apkVersion}</b></div>
              <div className="break-all text-xs text-muted-foreground">{apkLink}</div>
              {apkSha && <div className="font-mono text-[10px] break-all text-muted-foreground">SHA-256 {apkSha}</div>}
              {!status.publicUrl && <p className="text-xs text-warning">Yerel ağ adresinde telefon tarayıcısı "bağlantı gizli değil" uyarısı verebilir (sertifika bu bilgisayarındır). "Gelişmiş › devam et" ile indirebilirsiniz.</p>}
              <Button asChild size="sm" variant="outline"><a href={apkUrl!} download><Download /> Bu bilgisayara indir</a></Button>
            </div>
          </div>
        ) : apkUrl ? (
          <Alert><AlertDescription>İndirme bağlantısı için yerel ağı açın ya da uzak erişimi yapılandırın. <a className="underline" href={apkUrl} download>Bu bilgisayara indir</a></AlertDescription></Alert>
        ) : (
          <Alert variant="destructive"><AlertDescription>Bu kurulumda Android uygulaması (APK) bulunmuyor.</AlertDescription></Alert>
        )}
      </SectionCard>}

      {parts.includes('lan') && <SectionCard title="Mağaza ağı (Wi-Fi)" description="Telefon mağazanın Wi-Fi'ındayken doğrudan bu bilgisayara bağlanır (internet gerekmez). Bağlantı şifrelidir (https).">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm"><Wifi className="size-4" /> Yerel ağdan erişim</div>
            <Switch checked={status.lanEnabled} disabled={!status.canConfigure || !canConfigure || lan.isPending} onCheckedChange={(v) => lan.mutate(v)} />
          </div>
          {status.lanEnabled && lanUrls.length === 0 && <p className="text-xs text-warning">Bu bilgisayarın yerel ağ adresi bulunamadı (Wi-Fi / kablo bağlı mı?).</p>}
          {status.restartRequired && <p className="text-xs text-warning">Ayar sunucu yeniden başlayınca uygulanır.</p>}
          <p className="text-xs text-muted-foreground">Windows Güvenlik Duvarı'nda yalnız "özel / etki alanı" ağları için 5443 numaralı bağlantı noktası açılır. Veritabanı bağlantı noktası dışarı açılmaz.</p>
        </div>
      </SectionCard>}

      {parts.includes('remote') && <SectionCard title="Uzak erişim (Cloudflare Tunnel)" description="Mağaza dışındayken internet üzerinden https ile erişim. Modem ayarı / port açma gerekmez; bu bilgisayar Cloudflare'a dışarıya doğru bağlanır.">
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm">
            <Cloud className="size-4" /> Durum:
            <Badge variant={status.tunnelState === 'connected' ? 'default' : status.tunnelState === 'error' ? 'destructive' : 'secondary'}>{tunnelLabels[status.tunnelState] ?? status.tunnelState}</Badge>
            {status.publicUrl && <span className="truncate text-muted-foreground">{status.publicUrl}</span>}
          </div>
          {status.tunnelMessage && <p className="text-xs text-muted-foreground">{status.tunnelMessage}</p>}
          {status.publicUrl && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={check.isPending} onClick={() => check.mutate()}>
                {check.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} HTTPS kontrolü
              </Button>
              {status.canConfigure && canConfigure && (
                <Button size="sm" variant="outline" disabled={disable.isPending} onClick={async () => {
                  if (await confirm({ title: 'Uzak erişim kapatılsın mı?', description: 'Mağaza dışındaki telefonlar bağlanamaz. Yerel ağ çalışmaya devam eder.', confirmText: 'Kapat', destructive: true })) disable.mutate()
                }}><Unplug /> Kapat</Button>
              )}
            </div>
          )}
          {check.data && (
            <Alert variant={check.data.ok ? 'default' : 'destructive'}>
              {check.data.ok ? <CheckCircle2 /> : <XCircle />}
              <AlertTitle>{check.data.ok ? 'HTTPS çalışıyor' : 'HTTPS kontrolü başarısız'}</AlertTitle>
              <AlertDescription>{check.data.message} {check.data.elapsedMs > 0 && `(${check.data.elapsedMs} ms)`}</AlertDescription>
            </Alert>
          )}
          {!status.canConfigure ? (
            <p className="text-xs text-muted-foreground">Bu sunucu kurulumunda uzak erişim sunucu ayarlarından (ters vekil / tünel) yapılandırılır.</p>
          ) : canConfigure ? (
            <form className="space-y-3 border-t pt-3" onSubmit={(e) => { e.preventDefault(); cloudflare.mutate() }}>
              <Field label="Genel adres" hint="Cloudflare'da tünele bağladığınız alan adı, ör. https://erp.alanadiniz.com">
                <Input value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} placeholder="https://erp.alanadiniz.com" autoComplete="off" />
              </Field>
              <Field label="Tünel anahtarı (token)" hint="Cloudflare Zero Trust › Networks › Tunnels › tüneliniz › Install connector ekranındaki uzun anahtar (eyJ… ile başlar). Bu bilgisayarda şifreli saklanır, ekranda gösterilmez.">
                <Input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder={status.remoteConfigured ? '•••••• (kayıtlı — değiştirmek için yenisini yapıştırın)' : 'eyJ…'} autoComplete="off" />
              </Field>
              <Button type="submit" disabled={!token.trim() || !publicUrl.trim() || cloudflare.isPending}>
                {cloudflare.isPending ? <Loader2 className="animate-spin" /> : <Globe />} Kaydet ve bağlan
              </Button>
              <p className="text-xs text-muted-foreground">Cloudflare'da tünelin "Public hostname" hedefi: <code>http://localhost:5095</code> (programın yerel adresi; Ayarlar'daki bağlantı noktası farklıysa onu yazın).</p>
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">Uzak erişimi yalnız "Sistem ayarları" yetkisi olan kullanıcı değiştirebilir.</p>
          )}
        </div>
      </SectionCard>}
    </div>
  )
}
