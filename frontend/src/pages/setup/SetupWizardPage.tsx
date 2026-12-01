import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Check, CheckCircle2, DatabaseBackup, FolderPlus, Loader2, Printer, ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Field } from '@/components/forms/fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { isDesktopApp } from '@/lib/desktop-bridge'
import { listPrinters } from '@/lib/label-printing'
import { cn } from '@/lib/utils'
import { backupsApi, keys, labelsApi, setupApi } from '@/services'
import type { SetupCompany } from '@/types'

const steps = [
  { title: 'İşletme bilgileri', icon: Building2 },
  { title: 'Yedek kopyası', icon: DatabaseBackup },
  { title: 'Etiket yazıcısı', icon: Printer },
  { title: 'Bitir', icon: CheckCircle2 },
] as const

/**
 * /setup — ilk kurulum sihirbazı (yönetici). Firma bilgileri boş bırakılabilir; program örnek ya da uydurma bilgi doldurmaz.
 * Yedek klasörü ve yazıcı adımları ilgili ekranların API'lerini kullanır; her adım atlanabilir ve sonradan Ayarlar'dan değiştirilebilir.
 */
export default function SetupWizardPage() {
  usePageTitle('İlk kurulum')
  const [step, setStep] = useState(0)
  const status = useQuery({ queryKey: ['setup'], queryFn: setupApi.status })

  return (
    <div className="min-h-svh bg-background">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8 sm:py-12">
        <div className="flex items-center gap-3">
          <img src="/brand/altayli-amblem.png" alt="" className="size-12 rounded-xl" />
          <div>
            <h1 className="font-brand text-2xl font-semibold tracking-wide text-brand-gradient">Altaylı Parfüme · İlk kurulum</h1>
            <p className="text-sm text-muted-foreground">Birkaç adımda programı işletmenize göre hazırlayın. Her ayarı sonradan değiştirebilirsiniz.</p>
          </div>
        </div>

        <ol className="grid grid-cols-4 gap-2">
          {steps.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                onClick={() => setStep(i)}
                className={cn(
                  'flex w-full flex-col items-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors',
                  i === step ? 'border-gold/50 bg-gold-soft text-gold' : i < step ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {i < step ? <Check className="size-4 text-success" /> : <s.icon className="size-4" />}
                <span className="text-center">{s.title}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="rounded-2xl border bg-card p-5 sm:p-6">
          {status.isLoading || !status.data ? (
            <div className="flex justify-center py-10"><Loader2 className="animate-spin text-muted-foreground" /></div>
          ) : step === 0 ? (
            <CompanyStep initial={status.data.company} mustChangePassword={status.data.adminMustChangePassword} onNext={() => setStep(1)} />
          ) : step === 1 ? (
            <BackupStep onBack={() => setStep(0)} onNext={() => setStep(2)} />
          ) : step === 2 ? (
            <PrinterStep onBack={() => setStep(1)} onNext={() => setStep(3)} />
          ) : (
            <FinishStep onBack={() => setStep(2)} />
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
        <Button type="submit" disabled={pending || disabled}>{pending && <Loader2 className="animate-spin" />}{nextLabel}</Button>
      </div>
    </div>
  )
}

function CompanyStep({ initial, mustChangePassword, onNext }: { initial: SetupCompany; mustChangePassword: boolean; onNext: () => void }) {
  const qc = useQueryClient()
  const [form, setForm] = useState<SetupCompany>(initial)
  const set = (k: keyof SetupCompany) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const save = useMutation({
    mutationFn: () => setupApi.saveCompany(form),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [keys.publicSettings] })
      void qc.invalidateQueries({ queryKey: ['setup'] })
      onNext()
    },
  })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div>
        <h2 className="text-lg font-semibold">İşletme bilgileri</h2>
        <p className="text-sm text-muted-foreground">Fişte ve e-faturada kullanılır. Bilmediğiniz alanları boş bırakın; sonradan Ayarlar › Firma bölümünden doldurabilirsiniz.</p>
      </div>
      {mustChangePassword && (
        <Alert><ShieldCheck /><AlertDescription>Güvenlik için yönetici şifrenizi değiştirmeniz istenecek.</AlertDescription></Alert>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="İşletme adı (fişte görünen)"><Input value={form.companyName} onChange={set('companyName')} maxLength={200} required /></Field>
        <Field label="Ticari unvan"><Input value={form.companyLegalName ?? ''} onChange={set('companyLegalName')} maxLength={300} /></Field>
        <Field label="Vergi no / TC kimlik no"><Input value={form.companyTaxNumber ?? ''} onChange={set('companyTaxNumber')} inputMode="numeric" maxLength={11} /></Field>
        <Field label="Vergi dairesi"><Input value={form.companyTaxOffice ?? ''} onChange={set('companyTaxOffice')} maxLength={100} /></Field>
        <Field label="Telefon"><Input value={form.companyPhone ?? ''} onChange={set('companyPhone')} maxLength={40} /></Field>
        <Field label="E-posta"><Input type="email" value={form.companyEmail ?? ''} onChange={set('companyEmail')} maxLength={200} /></Field>
        <div className="sm:col-span-2"><Field label="Adres"><Input value={form.companyAddress ?? ''} onChange={set('companyAddress')} maxLength={500} /></Field></div>
        <div className="sm:col-span-2"><Field label="Fiş alt yazısı"><Input value={form.posReceiptFooter ?? ''} onChange={set('posReceiptFooter')} maxLength={300} /></Field></div>
      </div>
      {save.error != null && <p className="text-sm text-danger">{errorMessage(save.error)}</p>}
      <StepFooter pending={save.isPending} disabled={!form.companyName.trim()} nextLabel="Kaydet ve devam" />
    </form>
  )
}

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
        <h2 className="text-lg font-semibold">Yedeklerin ikinci kopyası</h2>
        <p className="text-sm text-muted-foreground">
          Program her gün ve her güncellemeden önce otomatik yedek alır. Bilgisayar arızasına karşı yedeğin bir kopyası başka bir diske, USB belleğe
          ya da bulut eşitleme klasörüne (OneDrive, Google Drive) yazılmalıdır.
        </p>
      </div>
      {overview.data?.directory && <p className="text-xs text-muted-foreground">Ana yedek klasörü: <span className="break-all">{overview.data.directory}</span></p>}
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
        <h2 className="text-lg font-semibold">Barkod etiket yazıcısı</h2>
        <p className="text-sm text-muted-foreground">
          Xprinter gibi etiket yazıcısının Windows sürücüsü kurulu olmalıdır. Etiket ölçüsü ve kalibrasyon Barkod İşlemleri › Etiket Yazdır ekranından yapılır.
          Gerçek yazıcıyla bir deneme baskısı alınmadan baskı doğrulanmış sayılmaz.
        </p>
      </div>
      {!desktop ? (
        <Alert><Printer /><AlertDescription>Yazıcı listesi yalnız masaüstü uygulamasında görünür. Tarayıcıda etiketler tarayıcının yazdırma penceresiyle basılır.</AlertDescription></Alert>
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

function FinishStep({ onBack }: { onBack: () => void }) {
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
      <h2 className="text-lg font-semibold">Hazır</h2>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>Ürünlerinizi ekleyin ya da eski barkod listenizi Barkod İşlemleri › Barkod İçe Aktar ile yükleyin.</li>
        <li>Kasiyer ve diğer kullanıcıları Kullanıcılar ekranından açın.</li>
        <li>Banka POS cihazı ve e-Fatura entegratörü henüz programa bağlı değildir: kart çekimi cihazdan yapılır, e-belgeler taslak olarak hazırlanır.</li>
        <li>Yedekler Ayarlar › Yedekleme ekranından izlenir; bir kez "Geri yükleme testi" yapmanız önerilir.</li>
      </ul>
      {complete.error != null && <p className="text-sm text-danger">{errorMessage(complete.error)}</p>}
      <StepFooter onBack={onBack} pending={complete.isPending} nextLabel="Kurulumu bitir" />
    </form>
  )
}
