import { BarcodeFormat } from '@zxing/library'
import { ArrowLeft, CheckCircle2, Loader2, QrCode, Save, ShieldCheck, Wifi } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Field } from '@/components/forms/fields'
import { BarcodeScanner } from '@/components/mobile/BarcodeScanner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePageTitle } from '@/hooks'
import { useAuth } from '@/lib/auth'
import { AltayliNet, connectionConfig, parseConnectionQr, sanitize, saveConnection, useConnection, type ConnectionConfig } from '@/lib/connection'
import { formatFingerprint, isNativeApp, normalizeFingerprint, normalizeServerUrl } from '@/lib/platform'

const QR_FORMATS = [BarcodeFormat.QR_CODE]

/**
 * Android uygulaması: sunucu bağlantısı. En kolayı masaüstündeki "Mobil ve senkronizasyon" ekranında görünen QR kodu okutmak.
 * Elle girişte yerel ağ adresinin sertifikası okunur ve parmak izi gösterilir; kullanıcı masaüstündeki parmak iziyle aynı olduğunu
 * onaylar (sahte bir cihaza bağlanmayı önler).
 */
export default function ConnectionSetupPage() {
  usePageTitle('Sunucu bağlantısı')
  const navigate = useNavigate()
  const { status } = useAuth()
  const state = useConnection()
  const current = connectionConfig()
  const [scan, setScan] = useState(false)
  const [remote, setRemote] = useState(current.remoteUrl ?? '')
  const [lan, setLan] = useState(current.lanUrls.join(', '))
  const [fingerprint, setFingerprint] = useState(current.fingerprint ?? '')
  const [probe, setProbe] = useState<{ fingerprint: string | null; error?: string } | null>(null)
  const [busy, setBusy] = useState(false)

  if (!isNativeApp()) {
    return (
      <div className="mx-auto max-w-md space-y-4 p-6">
        <h1 className="text-xl font-semibold">Sunucu bağlantısı</h1>
        <p className="text-sm text-muted-foreground">Bu ayar yalnız Android uygulamasında kullanılır. Tarayıcıda program zaten bu adresteki sunucuya bağlıdır.</p>
        <Button asChild variant="outline"><Link to="/">Ana sayfa</Link></Button>
      </div>
    )
  }

  const finish = async (cfg: ConnectionConfig) => {
    setBusy(true)
    try {
      const result = await saveConnection(cfg)
      if (result.mode === 'lan' || result.mode === 'remote') {
        toast.success(result.mode === 'lan' ? 'Mağaza ağı üzerinden bağlandı.' : 'İnternet üzerinden bağlandı.')
        navigate(status === 'authenticated' ? '/' : '/login', { replace: true })
      } else {
        toast.error(result.message ?? 'Sunucuya ulaşılamadı. Ayar kaydedildi; bağlantı gelince otomatik denenecek.', { duration: 8000 })
      }
    } finally {
      setBusy(false)
    }
  }

  const onQr = (text: string) => {
    const cfg = parseConnectionQr(text)
    if (!cfg) {
      toast.error('Bu QR kod Altaylı Parfüme bağlantı kodu değil.')
      return
    }
    setScan(false)
    setRemote(cfg.remoteUrl ?? '')
    setLan(cfg.lanUrls.join(', '))
    setFingerprint(cfg.fingerprint ?? '')
    void finish(cfg)
  }

  const lanUrls = lan.split(/[,\s]+/).map((u) => (u && !/:\d+$/.test(u.replace(/^https?:\/\//, '')) ? `${u}:5443` : u)).map((u) => normalizeServerUrl(u)).filter((u): u is string => !!u)

  const readCertificate = async () => {
    if (!lanUrls[0]) return
    setBusy(true)
    try {
      const r = await AltayliNet.probe({ url: lanUrls[0] })
      setProbe(r)
    } catch (e) {
      setProbe({ fingerprint: null, error: e instanceof Error ? e.message : 'Sertifika okunamadı.' })
    } finally {
      setBusy(false)
    }
  }

  const manual = sanitize({ remoteUrl: remote || null, lanUrls, fingerprint: normalizeFingerprint(fingerprint) })
  const canSave = manual.lanUrls.length > 0 || !!manual.remoteUrl

  return (
    <div className="mx-auto min-h-svh max-w-md space-y-5 px-5 py-6">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" aria-label="Geri" onClick={() => navigate(-1)}><ArrowLeft /></Button>
        <h1 className="text-xl font-semibold">Sunucu bağlantısı</h1>
      </div>

      {(state.mode === 'lan' || state.mode === 'remote') && (
        <Alert><CheckCircle2 /><AlertTitle>Bağlı</AlertTitle><AlertDescription>{state.mode === 'lan' ? 'Mağaza ağı' : 'İnternet'} · {state.baseUrl}</AlertDescription></Alert>
      )}

      <div className="space-y-2 rounded-xl border bg-card p-4 shadow-soft">
        <div className="text-sm font-semibold">1. Kolay yol: QR kodu okutun</div>
        <p className="text-xs text-muted-foreground">
          Ana bilgisayarda programı açın: <b>Ayarlar › Mobil ve senkronizasyon</b> ekranındaki "Uygulama bağlantı kodu"nu okutun.
        </p>
        <Button size="lg" className="h-12 w-full" onClick={() => setScan(true)} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <QrCode />} QR kodu okut
        </Button>
      </div>
      <BarcodeScanner open={scan} onOpenChange={setScan} onDetected={onQr} formats={QR_FORMATS} allowManual={false} title="Bağlantı kodunu okutun"
        description="Masaüstündeki Mobil ve senkronizasyon ekranında görünen QR kodu çerçeveye getirin." />

      <div className="space-y-3 rounded-xl border bg-card p-4 shadow-soft">
        <div className="text-sm font-semibold">2. Elle giriş</div>
        <Field label="Uzak erişim adresi (internet)" hint="Ör. https://erp.alanadiniz.com — Cloudflare ile yapılandırıldıysa.">
          <Input value={remote} onChange={(e) => setRemote(e.target.value)} placeholder="https://…" autoCapitalize="none" autoCorrect="off" inputMode="url" />
        </Field>
        <Field label="Mağaza ağı adresi (Wi-Fi)" hint="Ör. 192.168.1.20 — masaüstü ekranında yazar. Port yazılmazsa 5443 kullanılır.">
          <div className="flex gap-2">
            <Input value={lan} onChange={(e) => { setLan(e.target.value); setProbe(null) }} placeholder="192.168.1.20" autoCapitalize="none" autoCorrect="off" inputMode="url" />
            <Button variant="outline" onClick={() => void readCertificate()} disabled={!lanUrls[0] || busy}><Wifi /> Oku</Button>
          </div>
        </Field>
        {probe && (
          probe.fingerprint ? (
            <Alert>
              <ShieldCheck />
              <AlertTitle>Sertifika parmak izi</AlertTitle>
              <AlertDescription>
                <p className="font-mono text-xs break-all">{formatFingerprint(probe.fingerprint)}</p>
                <p className="mt-1 text-xs">Masaüstündeki parmak iziyle <b>aynıysa</b> onaylayın. Farklıysa onaylamayın.</p>
                <Button size="sm" className="mt-2" onClick={() => setFingerprint(probe.fingerprint!)}>Aynı, onaylıyorum</Button>
              </AlertDescription>
            </Alert>
          ) : (
            <Alert variant="destructive"><AlertDescription>Sertifika okunamadı: {probe.error ?? 'adrese ulaşılamadı'}. Telefonun mağaza Wi-Fi'ına bağlı olduğundan emin olun.</AlertDescription></Alert>
          )
        )}
        <Field label="Parmak izi (yerel ağ için zorunlu)">
          <Input value={fingerprint} onChange={(e) => setFingerprint(e.target.value)} placeholder="AB12 CD34 …" className="font-mono text-xs" autoCapitalize="characters" />
        </Field>
        {lanUrls.length > 0 && !manual.fingerprint && <p className="text-xs text-warning">Yerel ağ adresi, parmak izi onaylanmadan kaydedilmez.</p>}
        <Button className="w-full" onClick={() => void finish(manual)} disabled={!canSave || busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Save />} Kaydet ve bağlan
        </Button>
      </div>
    </div>
  )
}
