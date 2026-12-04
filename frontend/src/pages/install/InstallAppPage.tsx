import { CheckCircle2, Download, Info, LogIn, MoreVertical, PlusSquare, Share, ShieldAlert, Smartphone } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import {
  canPromptInstall, isAndroid, isInstalled, isIos, isLocalAddress, isMobile, isSecureAddress, promptInstall, subscribeInstall,
} from '@/lib/pwa-install'
import { cn } from '@/lib/utils'

type Platform = 'android' | 'ios'

/**
 * /telefona-yukle — programı telefona "uygulama" olarak ekleme (oturum gerekmez). APK ya da mağaza yoktur: Chrome / Safari programın
 * kendi adresini ana ekrana tam ekran bir uygulama olarak ekler. Telefona yükleme için adres güvenli (https) olmalıdır (uzak erişim tüneli).
 */
export default function InstallAppPage() {
  usePageTitle('Telefona yükle')
  const state = useSyncExternalStore(subscribeInstall, () => `${canPromptInstall()}|${isInstalled()}`)
  const [canPrompt, installed] = state.split('|').map((v) => v === 'true')
  const [platform, setPlatform] = useState<Platform>(isIos() ? 'ios' : 'android')
  const [result, setResult] = useState<'accepted' | 'dismissed' | null>(null)
  const secure = isSecureAddress()
  const local = isLocalAddress()

  return (
    <div className="min-h-svh bg-background">
      <div className="mx-auto flex max-w-lg flex-col gap-5 px-4 py-6 sm:py-10">
        <div className="flex items-center gap-3">
          <img src="/brand/altayli-amblem.png" alt="" className="size-12 rounded-xl" />
          <div className="leading-tight">
            <div className="font-brand text-xl font-semibold tracking-[0.12em] text-brand-gradient uppercase">Altaylı Parfüme</div>
            <div className="text-xs text-muted-foreground">Telefona yükle</div>
          </div>
        </div>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Programı telefona yükleyin</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Ana ekranda bir simge olur ve uygulama gibi tam ekran açılır. Uygulama mağazası ya da dosya indirme gerekmez; telefon ayarlarında
            “bilinmeyen kaynak” izni istenmez.
          </p>
        </div>

        {/* Duruma göre tek, belirgin bir bilgi / düğme */}
        {installed ? (
          <Alert className="border-success/30 bg-success-soft/40">
            <CheckCircle2 className="text-success" />
            <AlertTitle>{result === 'accepted' ? 'Yüklendi' : 'Bu telefonda yüklü'}</AlertTitle>
            <AlertDescription>Ana ekrandaki <b>Altaylı</b> simgesiyle açabilirsiniz.</AlertDescription>
          </Alert>
        ) : local ? (
          <Alert>
            <Info />
            <AlertTitle>Bu sayfayı telefonda açın</AlertTitle>
            <AlertDescription>
              Şu an bu bilgisayarın kendi adresindesiniz (127.0.0.1); telefon bu adrese bağlanamaz. Telefonda, dükkân bilgisayarının güvenli
              (https) uzak erişim adresini açın — adres + <code className="rounded bg-muted px-1">/telefona-yukle</code>. Bağlantıyı yönetici
              Satış › Aracılı Satış › <b>Telefona yükleme bağlantısı</b> ile paylaşabilir.
            </AlertDescription>
          </Alert>
        ) : !secure ? (
          <Alert className="border-warning/40 bg-warning-soft/40">
            <ShieldAlert className="text-warning" />
            <AlertTitle>Güvenli olmayan adres (http)</AlertTitle>
            <AlertDescription>
              Telefona uygulama olarak yükleme yalnız <b>https</b> ile başlayan güvenli adreste çalışır. Yöneticinizden güvenli bağlantıyı isteyin.
            </AlertDescription>
          </Alert>
        ) : canPrompt ? (
          <Button
            size="lg"
            className="h-14 text-base"
            onClick={async () => setResult((await promptInstall()) ? 'accepted' : 'dismissed')}
          >
            <Download className="size-5" /> Telefona yükle
          </Button>
        ) : (
          <Alert>
            <Smartphone />
            <AlertTitle>Aşağıdaki adımlarla yükleyin</AlertTitle>
            <AlertDescription>
              {isIos() ? 'iPhone / iPad’de yükleme Safari’nin Paylaş menüsünden yapılır.' : isAndroid() ? 'Chrome’un menüsünden yükleyebilirsiniz.' : 'Bu sayfayı telefonunuzda açın.'}
            </AlertDescription>
          </Alert>
        )}
        {result === 'dismissed' && !installed && (
          <p className="-mt-2 text-sm text-muted-foreground">Yükleme iptal edildi. İsterseniz düğmeye yeniden basın ya da aşağıdaki adımları izleyin.</p>
        )}

        {/* Elle yükleme adımları */}
        {!installed && (
          <section className="rounded-2xl border bg-card p-4 sm:p-5">
            <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Telefon türü">
              {(['android', 'ios'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  role="tab"
                  aria-selected={platform === p}
                  onClick={() => setPlatform(p)}
                  className={cn('h-10 rounded-md text-sm font-medium', platform === p ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground')}
                >
                  {p === 'android' ? 'Android (Chrome)' : 'iPhone (Safari)'}
                </button>
              ))}
            </div>

            {platform === 'android' ? (
              <ol className="space-y-3 text-sm">
                <Step n={1}>Bu sayfayı <b>Chrome</b> ile açın.</Step>
                <Step n={2}>Sağ üstteki <MoreVertical className="inline size-4 align-text-bottom" /> <b>menü</b> düğmesine dokunun.</Step>
                <Step n={3}><b>Uygulamayı yükle</b> ya da <b>Ana ekrana ekle</b>yi seçin.</Step>
                <Step n={4}>Açılan pencerede <b>Yükle</b>ye dokunun. Ana ekranda <b>Altaylı</b> simgesi oluşur.</Step>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm">
                <Step n={1}>Bu sayfayı <b>Safari</b> ile açın (en kolay yol; eski iOS sürümlerinde yalnız Safari ile eklenebilir).</Step>
                <Step n={2}>Alttaki <Share className="inline size-4 align-text-bottom" /> <b>Paylaş</b> düğmesine dokunun.</Step>
                <Step n={3}>Listeyi kaydırıp <PlusSquare className="inline size-4 align-text-bottom" /> <b>Ana Ekrana Ekle</b>yi seçin.</Step>
                <Step n={4}>Sağ üstteki <b>Ekle</b>ye dokunun. Ana ekranda <b>Altaylı</b> simgesi oluşur.</Step>
              </ol>
            )}
          </section>
        )}

        <section className="space-y-2 text-sm text-muted-foreground">
          <h2 className="text-base font-semibold text-foreground">Yükledikten sonra</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>Simgeye dokununca giriş ekranı açılır; size verilen kullanıcı adı ve şifreyle girin. İlk girişte kendi şifrenizi belirlersiniz.</li>
            <li>Program dükkân bilgisayarında çalışır; telefonun internete bağlı olması gerekir.</li>
            <li>Telefonunuzu kaybederseniz hemen yöneticinize haber verin; hesabınız kapatılır.</li>
          </ul>
        </section>

        {isMobile() || installed ? (
          <Button asChild variant="outline" size="lg" className="h-12">
            <Link to="/portal"><LogIn /> Giriş ekranına git</Link>
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gold-soft text-xs font-semibold text-gold">{n}</span>
      <span className="pt-0.5 leading-relaxed">{children}</span>
    </li>
  )
}
