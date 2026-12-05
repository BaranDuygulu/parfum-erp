import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building2, Check, CheckCircle2, Cloud, DatabaseBackup, Eye, EyeOff, FolderPlus, Loader2, Phone, Printer, Server, ShieldCheck, Smartphone, Trash2, UserCog, Warehouse,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { FullScreenLoader } from '@/app/guards'
import { Field } from '@/components/forms/fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { isDesktopApp } from '@/lib/desktop-bridge'
import { listPrinters } from '@/lib/label-printing'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { backupsApi, keys, labelsApi, setupApi } from '@/services'
import type { SetupCompany, SetupStatus } from '@/types'
import { useMobileSetupData } from './mobile-setup-data'
import { CheckRow, MobileStepBody, RemoteStepBody, ServerStepBody } from './MobileSetupSteps'

const steps = [
  { title: 'Şirket bilgileri', icon: Building2 },
  { title: 'Yönetici hesabı', icon: UserCog },
  { title: 'İletişim bilgileri', icon: Phone },
  { title: 'Merkez Depo', icon: Warehouse },
  { title: 'Yazıcı', icon: Printer },
  { title: 'Yedekleme klasörü', icon: DatabaseBackup },
  { title: 'Sunucu ve Wi-Fi', icon: Server },
  { title: 'Uzak erişim', icon: Cloud },
  { title: 'Mobil uygulama', icon: Smartphone },
  { title: 'Özet ve tamamla', icon: CheckCircle2 },
] as const

const TOKEN_KEY = 'perp.setupToken'
const emptyCompany: SetupCompany = {
  companyName: '', companyLegalName: null, companyTaxNumber: null, companyTaxOffice: null, companyAddress: null, companyPhone: null,
  companyEmail: null, posReceiptFooter: null,
}

/** Masaüstü uygulaması temiz kurulumdan sonraki ilk açılışta /setup#kurulum=<anahtar> adresini açar; anahtar oturum boyunca saklanır. */
function readSetupToken(): string | null {
  const match = /kurulum=([^&]+)/.exec(window.location.hash)
  try {
    if (match) {
      sessionStorage.setItem(TOKEN_KEY, decodeURIComponent(match[1]))
      window.history.replaceState(null, '', window.location.pathname)
    }
    return sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return match ? decodeURIComponent(match[1]) : null
  }
}

/**
 * /setup — ilk kurulum sihirbazı (10 adım: işletme, yönetici, iletişim, depo, yazıcı, yedek, sunucu/Wi-Fi, uzak erişim, mobil uygulama, özet). Temiz kurulumun ilk açılışında oturum yoktur: şirket bilgileri ve yönetici hesabı
 * (kurulum anahtarıyla, tek seferlik) burada oluşturulur; sonraki adımlar yeni yöneticinin oturumuyla kaydedilir.
 * Firma alanları boş bırakılabilir; program örnek ya da uydurma bilgi doldurmaz. Her ayar sonradan Ayarlar'dan değiştirilebilir.
 */
export default function SetupWizardPage() {
  usePageTitle('İlk kurulum')
  const { status: authStatus, can } = useAuth()
  const [token] = useState(readSetupToken)
  const firstRun = useQuery({ queryKey: ['first-run'], queryFn: setupApi.firstRun, enabled: authStatus === 'anonymous', retry: false })

  if (authStatus === 'loading' || (authStatus === 'anonymous' && firstRun.isLoading)) return <FullScreenLoader label="Kurulum hazırlanıyor…" />
  if (authStatus === 'anonymous') {
    // Anahtarsız ya da yönetici zaten oluşturulmuşsa normal giriş ekranı.
    if (!token || !firstRun.data?.available) return <Navigate to="/login" replace />
    return <Wizard firstRunToken={token} />
  }
  if (!can(P.SettingsManage)) return <Navigate to="/" replace />
  return <Wizard firstRunToken={null} />
}

function Wizard({ firstRunToken }: { firstRunToken: string | null }) {
  const { status: authStatus } = useAuth()
  const anonymous = authStatus !== 'authenticated'
  const [step, setStep] = useState(0)
  const [company, setCompany] = useState<SetupCompany>(emptyCompany)
  // Yönetici formu adımlar arasında geri/ileri gidilince kaybolmasın (yalnız bellekte; hiçbir yere yazılmaz).
  const [adminForm, setAdminForm] = useState<AdminForm>(emptyAdmin)
  const status = useQuery({ queryKey: ['setup'], queryFn: setupApi.status, enabled: !anonymous })
  // Masaüstü her açılışta anahtarla /setup açabilir: kurulum bittiyse doğrudan programa geçilir.
  if (!anonymous && status.data?.completed && firstRunToken === null && readSetupToken()) {
    try { sessionStorage.removeItem(TOKEN_KEY) } catch { /* yok */ }
    return <Navigate to="/" replace />
  }

  const data = status.data
  const ready = anonymous || !!data
  const go = (i: number) => setStep(i)

  return (
    <div className="min-h-svh bg-background">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
        <div className="flex items-center gap-3">
          <img src="/brand/altayli-amblem.png" alt="" className="size-12 rounded-xl" />
          <div>
            <h1 className="font-brand text-2xl font-semibold tracking-wide text-brand-gradient">Altaylı Parfüme · İlk kurulum</h1>
            <p className="text-sm text-muted-foreground">Yeni ve boş bir işletme kaydı hazırlanıyor. Her ayarı sonradan Ayarlar bölümünden değiştirebilirsiniz.</p>
          </div>
        </div>

        <ol className="grid grid-cols-4 gap-2 sm:grid-cols-5">
          {steps.map((s, i) => {
            const locked = anonymous ? i > 1 : false
            return (
              <li key={s.title}>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => go(i)}
                  className={cn(
                    'flex w-full flex-col items-center gap-1.5 rounded-lg border px-1.5 py-2.5 text-[11px] font-medium disabled:opacity-40',
                    i === step ? 'border-gold/50 bg-gold-soft text-gold' : i < step ? 'text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {i < step ? <Check className="size-4 text-success" /> : <s.icon className="size-4" />}
                  <span className="text-center leading-tight">{i + 1}. {s.title}</span>
                </button>
              </li>
            )
          })}
        </ol>

        <div className="rounded-2xl border bg-card p-5 sm:p-6">
          {!ready ? (
            <div className="flex justify-center py-10"><Loader2 className="animate-spin text-muted-foreground" /></div>
          ) : step === 0 ? (
            <CompanyStep anonymous={anonymous} status={data} draft={company} onDraft={setCompany} onNext={() => go(1)} />
          ) : step === 1 ? (
            <AdminStep token={firstRunToken} status={data} company={company} form={adminForm} onForm={setAdminForm} onBack={() => go(0)} onNext={() => go(2)} />
          ) : step === 2 && data ? (
            <ContactStep status={data} onBack={() => go(1)} onNext={() => go(3)} />
          ) : step === 3 && data ? (
            <WarehouseStep status={data} onBack={() => go(2)} onNext={() => go(4)} />
          ) : step === 4 ? (
            <PrinterStep onBack={() => go(3)} onNext={() => go(5)} />
          ) : step === 5 ? (
            <BackupStep onBack={() => go(4)} onNext={() => go(6)} />
          ) : step === 6 ? (
            <InfoStep title="7. Sunucu ve mağaza ağı (Wi-Fi)" description="Programın sunucusu, veritabanı ve telefonların mağaza Wi-Fi'ından bağlanacağı adres kontrol edilir." onBack={() => go(5)} onNext={() => go(7)}><ServerStepBody /></InfoStep>
          ) : step === 7 ? (
            <InfoStep title="8. Uzak erişim (isteğe bağlı)" description="Mağaza dışından telefonla erişim için Cloudflare Tunnel. Cloudflare hesabınız ve alan adınız yoksa bu adımı atlayın; yerel ağ çalışmaya devam eder. Sonradan Ayarlar › Mobil ve Senkronizasyon ekranından yapılandırabilirsiniz." onBack={() => go(6)} onNext={() => go(8)} skippable><RemoteStepBody /></InfoStep>
          ) : step === 8 ? (
            <InfoStep title="9. Mobil uygulama" description="Telefona Android uygulamasını kurun ve uygulamada 'QR kodu okut' ile bu bilgisayara bağlayın. Kullanıcılar kendi hesaplarıyla giriş yapar." onBack={() => go(7)} onNext={() => go(9)} skippable><MobileStepBody /></InfoStep>
          ) : (
            <FinishStep onBack={() => go(8)} status={data} />
          )}
        </div>
      </div>
    </div>
  )
}

function StepFooter({ onBack, nextLabel = 'Devam', pending, disabled, onSkip }: {
  onBack?: () => void; nextLabel?: string; pending?: boolean; disabled?: boolean; onSkip?: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
      {onBack ? <Button type="button" variant="ghost" onClick={onBack}>Geri</Button> : <span />}
      <div className="flex gap-2">
        {onSkip && <Button type="button" variant="outline" onClick={onSkip}>Bu adımı atla</Button>}
        <Button type="submit" size="lg" disabled={pending || disabled}>{pending && <Loader2 className="animate-spin" />}{nextLabel}</Button>
      </div>
    </div>
  )
}

function useSaveCompany(onSaved: () => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: SetupCompany) => setupApi.saveCompany(input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [keys.publicSettings] })
      void qc.invalidateQueries({ queryKey: ['setup'] })
      onSaved()
    },
  })
}

const text = (v: string) => (v.trim() ? v : null)

/** 1. Şirket bilgileri. İlk açılışta (oturum yok) yalnız bellekte tutulur; yönetici oluşturulunca kaydedilir. */
function CompanyStep({ anonymous, status, draft, onDraft, onNext }: {
  anonymous: boolean; status?: SetupStatus; draft: SetupCompany; onDraft: (c: SetupCompany) => void; onNext: () => void
}) {
  const [form, setForm] = useState<SetupCompany>(status?.company ?? draft)
  const set = (k: keyof SetupCompany) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const save = useSaveCompany(onNext)
  const taxOk = !form.companyTaxNumber?.trim() || /^\d{10,11}$/.test(form.companyTaxNumber.trim())
  return (
    <form className="space-y-4" onSubmit={(e) => {
      e.preventDefault()
      const input = { ...form, companyLegalName: text(form.companyLegalName ?? ''), companyTaxNumber: text(form.companyTaxNumber ?? ''), companyTaxOffice: text(form.companyTaxOffice ?? '') }
      if (anonymous) { onDraft(input); onNext() } else save.mutate(input)
    }}>
      <div>
        <h2 className="text-lg font-semibold">1. Şirket bilgileri</h2>
        <p className="text-sm text-muted-foreground">Fişte, faturada ve raporlarda kullanılır. Bilmediğiniz alanları boş bırakın; program örnek bilgi doldurmaz.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="İşletme adı (fişte görünen) *"><Input value={form.companyName} onChange={set('companyName')} maxLength={200} required autoFocus /></Field></div>
        <div className="sm:col-span-2"><Field label="Ticari unvan"><Input value={form.companyLegalName ?? ''} onChange={set('companyLegalName')} maxLength={300} /></Field></div>
        <Field label="Vergi no / TC kimlik no" error={taxOk ? undefined : 'Vergi no 10, TC kimlik no 11 haneli olmalı.'}>
          <Input value={form.companyTaxNumber ?? ''} onChange={set('companyTaxNumber')} inputMode="numeric" maxLength={11} />
        </Field>
        <Field label="Vergi dairesi"><Input value={form.companyTaxOffice ?? ''} onChange={set('companyTaxOffice')} maxLength={100} /></Field>
      </div>
      {save.error != null && <p className="text-sm text-danger">{errorMessage(save.error)}</p>}
      <StepFooter pending={save.isPending} disabled={!form.companyName.trim() || !taxOk} nextLabel={anonymous ? 'Devam' : 'Kaydet ve devam'} />
    </form>
  )
}

interface AdminForm { fullName: string; email: string; password: string; repeat: string }
const emptyAdmin: AdminForm = { fullName: '', email: '', password: '', repeat: '' }

/** 2. Yönetici hesabı: ilk açılışta kullanıcı adı (e-posta) ve şifre burada belirlenir. */
function AdminStep({ token, status, company, form, onForm, onBack, onNext }: {
  token: string | null; status?: SetupStatus; company: SetupCompany; form: AdminForm; onForm: (f: AdminForm) => void
  onBack: () => void; onNext: () => void
}) {
  const { login, status: authStatus } = useAuth()
  const qc = useQueryClient()
  const { fullName, email, password, repeat } = form
  const field = (k: keyof AdminForm) => (v: string) => onForm({ ...form, [k]: v })
  const [setFullName, setEmail, setPassword, setRepeat] = [field('fullName'), field('email'), field('password'), field('repeat')]
  const [show, setShow] = useState(false)
  const claim = useMutation({
    mutationFn: async () => {
      await setupApi.firstAdmin({ token: token!, fullName: fullName.trim(), email: email.trim(), password })
      await login(email.trim(), password)
      // 1. adımda girilen şirket bilgileri yeni yöneticinin oturumuyla kaydedilir.
      if (company.companyName.trim()) await setupApi.saveCompany(company)
    },
    onSuccess: async () => {
      try { sessionStorage.removeItem(TOKEN_KEY) } catch { /* yok */ }
      onForm(emptyAdmin) // şifre bellekte de tutulmasın
      // Sonraki adımlar güncel (az önce kaydedilen şirket adını içeren) bilgilerle açılsın.
      await qc.invalidateQueries({ queryKey: ['setup'] })
      await qc.fetchQuery({ queryKey: ['setup'], queryFn: setupApi.status })
      void qc.invalidateQueries({ queryKey: [keys.publicSettings] })
      toast.success('Yönetici hesabı oluşturuldu')
      onNext()
    },
  })

  if (authStatus === 'authenticated' && status) {
    return (
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onNext() }}>
        <div>
          <h2 className="text-lg font-semibold">2. Yönetici hesabı</h2>
          <p className="text-sm text-muted-foreground">Bu bilgisayardaki yönetici hesabı hazır.</p>
        </div>
        <Alert><ShieldCheck /><AlertDescription><b>{status.adminName}</b> · kullanıcı adı: <b>{status.adminEmail}</b>. Şifreyi kurulum bittikten sonra programın sağ üstündeki kullanıcı menüsünden (Şifre değiştir) değiştirebilirsiniz.</AlertDescription></Alert>
        <StepFooter onBack={onBack} />
      </form>
    )
  }

  const problems = [
    !fullName.trim() && 'Ad soyad girin.',
    !/^\S+@\S+\.\S+$/.test(email.trim()) && 'Kullanıcı adı olarak geçerli bir e-posta adresi girin.',
    (password.length < 8 || !/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(password) || !/\d/.test(password)) && 'Şifre en az 8 karakter olmalı, harf ve rakam içermeli.',
    password !== repeat && 'Şifreler aynı değil.',
  ].filter(Boolean) as string[]
  const touched = !!(fullName || email || password || repeat)

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (problems.length === 0) claim.mutate() }}>
      <div>
        <h2 className="text-lg font-semibold">2. Yönetici hesabı oluşturun</h2>
        <p className="text-sm text-muted-foreground">
          Programa bu kullanıcı adı ve şifreyle gireceksiniz. Hazır bir demo hesabı yoktur. Şifreyi güvenli bir yere not edin.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ad soyad *"><Input value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={150} autoFocus /></Field>
        <Field label="Kullanıcı adı (e-posta) *"><Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} placeholder="ornek@firma.com" /></Field>
        <Field label="Şifre *" hint="En az 8 karakter, harf ve rakam">
          <div className="relative">
            <Input type={show ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="pr-10" />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground" aria-label={show ? 'Şifreyi gizle' : 'Şifreyi göster'}>
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
        <Field label="Şifre (tekrar) *"><Input type={show ? 'text' : 'password'} autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} /></Field>
      </div>
      {touched && problems.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {claim.error != null && <p className="text-sm text-danger">{errorMessage(claim.error)}</p>}
      <StepFooter onBack={onBack} pending={claim.isPending} disabled={problems.length > 0} nextLabel="Hesabı oluştur ve devam" />
    </form>
  )
}

/** 3. Şirket iletişim bilgileri. */
function ContactStep({ status, onBack, onNext }: { status: SetupStatus; onBack: () => void; onNext: () => void }) {
  const [form, setForm] = useState<SetupCompany>(status.company)
  const set = (k: keyof SetupCompany) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const save = useSaveCompany(onNext)
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault()
      // Yalnız bu adımın alanları değişir; şirket adı / unvan / vergi bilgisi sunucudaki güncel değerden alınır (1. adım ezilmez).
      const latest = (await setupApi.status()).company
      save.mutate({
        ...latest, companyPhone: text(form.companyPhone ?? ''), companyEmail: text(form.companyEmail ?? ''),
        companyAddress: text(form.companyAddress ?? ''), posReceiptFooter: text(form.posReceiptFooter ?? ''),
      })
    }}>
      <div>
        <h2 className="text-lg font-semibold">3. Şirket iletişim bilgileri</h2>
        <p className="text-sm text-muted-foreground">Fişte ve belgelerde görünür. Boş bırakılabilir.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Telefon"><Input value={form.companyPhone ?? ''} onChange={set('companyPhone')} maxLength={40} inputMode="tel" /></Field>
        <Field label="E-posta"><Input type="email" value={form.companyEmail ?? ''} onChange={set('companyEmail')} maxLength={200} /></Field>
        <div className="sm:col-span-2"><Field label="Adres"><Input value={form.companyAddress ?? ''} onChange={set('companyAddress')} maxLength={500} /></Field></div>
        <div className="sm:col-span-2"><Field label="Fiş alt yazısı" hint="Örn. iade koşulları, teşekkür notu"><Input value={form.posReceiptFooter ?? ''} onChange={set('posReceiptFooter')} maxLength={300} /></Field></div>
      </div>
      {save.error != null && <p className="text-sm text-danger">{errorMessage(save.error)}</p>}
      <StepFooter onBack={onBack} pending={save.isPending} onSkip={onNext} nextLabel="Kaydet ve devam" />
    </form>
  )
}

/** 4. Merkez Depo: programda tek depo vardır; burada adı ve adresi belirlenir. */
function WarehouseStep({ status, onBack, onNext }: { status: SetupStatus; onBack: () => void; onNext: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState(status.warehouse?.name ?? 'Merkez Depo')
  const [address, setAddress] = useState(status.warehouse?.address ?? status.company.companyAddress ?? '')
  const save = useMutation({
    mutationFn: () => setupApi.saveWarehouse({ name: name.trim(), address: text(address) }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['setup'] }); onNext() },
  })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div>
        <h2 className="text-lg font-semibold">4. Merkez Depo</h2>
        <p className="text-sm text-muted-foreground">
          Tüm stok (ürün, hammadde, ambalaj) tek bir merkez depoda tutulur. Depo seçimi ya da depolar arası transfer yoktur. Aracıya yapılan
          satış da bu depodan düşer. Başlangıç stoğunu kurulumdan sonra Stok › Sayım / Fire / Numune › Açılış stoğu ile girebilirsiniz.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Depo adı *"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></Field>
        <Field label="Depo kodu"><Input value={status.warehouse?.code ?? 'MRK'} disabled /></Field>
        <div className="sm:col-span-2"><Field label="Adres"><Input value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} /></Field></div>
      </div>
      {save.error != null && <p className="text-sm text-danger">{errorMessage(save.error)}</p>}
      <StepFooter onBack={onBack} pending={save.isPending} disabled={!name.trim()} nextLabel="Kaydet ve devam" />
    </form>
  )
}

/** 5. Etiket yazıcısı (atlanabilir). */
function PrinterStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const desktop = isDesktopApp()
  const config = useQuery({ queryKey: ['labels-config'], queryFn: labelsApi.config })
  const [printers, setPrinters] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  useEffect(() => {
    if (!desktop) return
    void listPrinters().then((r) => setPrinters(r.printers)).catch(() => setPrinters([]))
  }, [desktop])
  const value = selected ?? config.data?.printerName ?? ''
  const save = useMutation({
    mutationFn: () => labelsApi.saveConfig({ ...config.data!, printerName: value || null }),
    onSuccess: () => onNext(),
  })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (config.data) save.mutate(); else onNext() }}>
      <div>
        <h2 className="text-lg font-semibold">5. Yazıcı ayarları <span className="text-sm font-normal text-muted-foreground">(şimdilik atlanabilir)</span></h2>
        <p className="text-sm text-muted-foreground">
          Xprinter gibi etiket yazıcısının Windows sürücüsü kurulu olmalıdır. Etiket ölçüsü ve kalibrasyon Barkod ve Etiket › Etiket Yazdırma
          ekranından yapılır. Gerçek yazıcıyla deneme baskısı alınmadan baskı doğrulanmış sayılmaz.
        </p>
      </div>
      {!desktop ? (
        <Alert><Printer /><AlertDescription>Yazıcı listesi yalnız masaüstü uygulamasında görünür.</AlertDescription></Alert>
      ) : printers.length === 0 ? (
        <p className="text-sm text-muted-foreground">Yüklü yazıcı bulunamadı.</p>
      ) : (
        <div className="grid gap-2">
          {printers.map((p) => (
            <label key={p} className={cn('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm', value === p && 'border-gold/50 bg-gold-soft')}>
              <input type="radio" name="printer" checked={value === p} onChange={() => setSelected(p)} />
              {p}
            </label>
          ))}
        </div>
      )}
      {save.error != null && <p className="text-sm text-danger">{errorMessage(save.error)}</p>}
      <StepFooter onBack={onBack} pending={save.isPending} onSkip={onNext} nextLabel="Kaydet ve devam" />
    </form>
  )
}

/** 6. Yedekleme klasörü: ana yedek klasörü + isteğe bağlı ikinci kopya (başka disk / USB / bulut). */
function BackupStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const overview = useQuery({ queryKey: ['backups'], queryFn: backupsApi.overview })
  const [folders, setFolders] = useState<string[] | null>(null)
  const [draft, setDraft] = useState('')
  const current = folders ?? overview.data?.settings.copyFolders ?? []
  const test = useMutation({ mutationFn: (folder: string) => backupsApi.testFolder(folder) })
  const save = useMutation({
    mutationFn: () => backupsApi.updateSettings({ copyFolders: current, keepAutomatic: overview.data?.settings.keepAutomatic ?? 14 }),
    onSuccess: () => onNext(),
  })
  const add = async () => {
    const folder = draft.trim()
    if (!folder) return
    const result = await test.mutateAsync(folder)
    if (!result.success) {
      toast.error(result.message)
      return
    }
    if (result.sameDiskAsPrimary) toast.warning('Bu klasör ana yedekle aynı diskte. Disk arızasına karşı başka bir disk, USB ya da bulut klasörü önerilir.')
    setFolders([...current, folder])
    setDraft('')
  }
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div>
        <h2 className="text-lg font-semibold">6. Yedekleme klasörü</h2>
        <p className="text-sm text-muted-foreground">
          Program her gün ve her güncellemeden önce otomatik yedek alır. Bilgisayar arızasına karşı yedeğin bir kopyası başka bir diske, USB belleğe
          ya da bulut eşitleme klasörüne (OneDrive, Google Drive) de yazılmalıdır.
        </p>
      </div>
      {overview.data?.directory && <p className="rounded-lg border bg-muted/40 px-3 py-2 text-xs">Ana yedek klasörü: <span className="break-all font-medium">{overview.data.directory}</span></p>}
      {current.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {current.map((f) => (
            <li key={f} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
              <span className="break-all">{f}</span>
              <Button type="button" size="icon-sm" variant="ghost" aria-label="Klasörü kaldır" onClick={() => setFolders(current.filter((x) => x !== f))}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={overview.data?.suggestedCloudFolder ?? 'Örn. D:\\AltayliYedek'} />
        <Button type="button" variant="outline" onClick={() => void add()} disabled={test.isPending || !draft.trim()}>
          {test.isPending ? <Loader2 className="animate-spin" /> : <FolderPlus />} Ekle
        </Button>
      </div>
      {overview.data?.suggestedCloudFolder && current.length === 0 && (
        <button type="button" className="text-xs text-gold underline-offset-4 hover:underline" onClick={() => setDraft(overview.data!.suggestedCloudFolder!)}>
          Bulunan bulut klasörünü kullan: {overview.data.suggestedCloudFolder}
        </button>
      )}
      {save.error != null && <p className="text-sm text-danger">{errorMessage(save.error)}</p>}
      <StepFooter onBack={onBack} pending={save.isPending} onSkip={onNext} nextLabel="Kaydet ve devam" />
    </form>
  )
}

/** Bilgi / kontrol adımı (sunucu, uzak erişim, mobil): kaydedilecek form yoktur, ayarlar kartların içinde anında kaydedilir. */
function InfoStep({ title, description, children, onBack, onNext, skippable }: {
  title: string; description: string; children: React.ReactNode; onBack: () => void; onNext: () => void; skippable?: boolean
}) {
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); onNext() }}>
      <div>
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {children}
      <StepFooter onBack={onBack} onSkip={skippable ? onNext : undefined} />
    </form>
  )
}

/** 10. Özet ve tamamla. */
function FinishStep({ onBack, status }: { onBack: () => void; status?: SetupStatus }) {
  const { h, info, connection } = useMobileSetupData()
  const backups = useQuery({ queryKey: ['backups'], queryFn: backupsApi.overview })
  const labels = useQuery({ queryKey: ['labels-config'], queryFn: labelsApi.config })
  const c = connection.data
  const qc = useQueryClient()
  const navigate = useNavigate()
  const complete = useMutation({
    mutationFn: setupApi.complete,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: [keys.publicSettings] })
      toast.success('Kurulum tamamlandı')
      navigate('/', { replace: true })
    },
  })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); complete.mutate() }}>
      <h2 className="text-lg font-semibold">10. Özet ve tamamla</h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        <CheckRow state={status?.company.companyName ? 'ok' : 'info'} title="İşletme" detail={status?.company.companyName || 'Girilmedi'} />
        <CheckRow state={status?.adminEmail ? 'ok' : 'info'} title="Yönetici hesabı" detail={status?.adminEmail ?? '—'} />
        <CheckRow state={status?.warehouse ? 'ok' : 'info'} title="Merkez Depo" detail={status?.warehouse?.name ?? '—'} />
        <CheckRow state={labels.data?.printerName ? 'ok' : 'info'} title="Etiket yazıcısı" detail={labels.data?.printerName ?? 'Seçilmedi (sonra ayarlanabilir)'} />
        <CheckRow state={(backups.data?.settings.copyFolders.length ?? 0) > 0 ? 'ok' : 'info'} title="Yedek kopyası" detail={(backups.data?.settings.copyFolders.length ?? 0) > 0 ? backups.data!.settings.copyFolders.join(', ') : 'Yalnız ana yedek klasörü (ikinci kopya önerilir)'} />
        <CheckRow state={h.isLoading ? 'pending' : h.data?.ok ? 'ok' : 'fail'} title="Sunucu ve veritabanı" detail={h.data?.ok ? 'Çalışıyor' : h.isLoading ? undefined : 'Yanıt yok'} />
        <CheckRow state={c?.lanEnabled && c.lanUrls.length ? 'ok' : 'info'} title="Mağaza ağı (Wi-Fi)" detail={c ? (c.lanEnabled ? c.lanUrls.join(', ') || 'Ağ adresi bulunamadı' : 'Kapalı') : undefined} />
        <CheckRow state={c?.tunnelState === 'connected' ? 'ok' : c?.remoteConfigured ? 'fail' : 'info'} title="Uzak erişim (Cloudflare)" detail={c ? (c.remoteConfigured ? ` · ` : 'Yapılandırılmadı (isteğe bağlı)') : undefined} />
        <CheckRow state={info.data?.apk ? 'ok' : 'info'} title="Android uygulaması" detail={info.data?.apk ? `Sürüm ` : 'APK yok'} />
      </ul>
      <p className="text-sm text-muted-foreground">Program boş bir işletme kaydıyla başlar: ürün, müşteri, stok, satış, cari ve finans kaydı yoktur.</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Ürünlerinizi ekleyin ya da eski barkod listenizi Barkod ve Etiket › Barkod İçe Aktarma ile yükleyin.</li>
        <li>Başlangıç stoğunu Stok › Sayım / Fire / Numune › Açılış stoğu ile girin.</li>
        <li>Kasiyer ve diğer kullanıcıları Kullanıcılar ve Yetkiler ekranından açın.</li>
        <li>Banka POS cihazı ve e-Fatura entegratörü henüz programa bağlı değildir: kart çekimi cihazdan yapılır, e-belgeler taslak olarak hazırlanır.</li>
        <li>Yedekleri Ayarlar › Yedekleme ekranından izleyin; bir kez "Geri yükleme testi" yapmanız önerilir.</li>
      </ul>
      {complete.error != null && <p className="text-sm text-danger">{errorMessage(complete.error)}</p>}
      <StepFooter onBack={onBack} pending={complete.isPending} nextLabel="Kurulumu tamamla" />
    </form>
  )
}
