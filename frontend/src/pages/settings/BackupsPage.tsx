import { useMutation, useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, ArchiveRestore, CheckCircle2, CloudUpload, DatabaseBackup, FolderPlus, HardDrive, Info, Loader2, Save, ShieldCheck,
  Trash2, XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { LabelBadge, StatusBadge } from '@/components/data/badges'
import { DetailList, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { Field, NumberInput } from '@/components/forms/fields'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatRelative } from '@/lib/format'
import { backupKindLabels, type Tone } from '@/lib/labels'
import { queryClient } from '@/lib/query'
import { cn } from '@/lib/utils'
import { backupsApi, keys } from '@/services'
import type { BackupInfo, BackupOverview, BackupRestoreTest, CopyFolderTestResult, RestoreResult } from '@/types'

const CONFIRM_TEXT = 'GERİ YÜKLE'

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} GB`
  return `${(bytes / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`
}

function testBadge(test: BackupRestoreTest | null): [string, Tone] {
  if (!test) return ['Test edilmedi', 'muted']
  if (test.success) return ['Test başarılı', 'success']
  if (test.integrityOk) return ['Testte uyarı', 'warning']
  return ['Test başarısız', 'danger']
}

const refresh = () => queryClient.invalidateQueries({ queryKey: [keys.backups] })

/** Yedekleme: durum, elle yedek, geri yükleme testi, geri yükleme ve ek kopya konumları. */
export default function BackupsPage() {
  usePageTitle('Yedekleme')
  const data = useQuery({
    queryKey: [keys.backups],
    queryFn: backupsApi.overview,
    refetchInterval: (query) => (query.state.data?.isBusy ? 5000 : false),
  })
  const [details, setDetails] = useState<BackupInfo | null>(null)
  const [restoreTarget, setRestoreTarget] = useState<BackupInfo | null>(null)
  const [testingId, setTestingId] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: () => backupsApi.create(null),
    onSuccess: async (backup) => {
      const failedCopies = backup.copies.filter((c) => !c.success).length
      if (failedCopies > 0) toast.warning(`Yedek alındı ve doğrulandı, ancak ${failedCopies} kopya konumuna kopyalanamadı.`)
      else toast.success('Yedek alındı ve doğrulandı.')
      await refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const verify = useMutation({
    mutationFn: (id: string) => backupsApi.verify(id),
    onMutate: (id) => setTestingId(id),
    onSuccess: async (backup) => {
      const test = backup.restoreTest
      if (test?.success) toast.success('Geri yükleme testi başarılı: yedek sağlam.')
      else if (test?.integrityOk) toast.warning(test.message ?? 'Testte uyarı var.')
      else toast.error(test?.message ?? 'Geri yükleme testi başarısız.')
      setDetails((current) => (current?.id === backup.id ? backup : current))
      await refresh()
    },
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => setTestingId(null),
  })

  if (data.isLoading) return <PageSkeleton />
  if (data.isError || !data.data) return <ErrorState message={errorMessage(data.error)} onRetry={() => void data.refetch()} />

  const overview = data.data
  const busy = overview.isBusy || create.isPending || verify.isPending

  return (
    <div className="space-y-4">
      <PageHeader
        title="Yedekleme ve Geri Yükleme"
        description="Veritabanı her gün otomatik, her güncellemeden önce zorunlu olarak yedeklenir. Yedekler kaydedildikten sonra doğrulanır ve geçici bir veritabanında açılarak test edilir."
        actions={
          overview.enabled && (
            <Button size="lg" onClick={() => create.mutate()} disabled={busy}>
              {create.isPending ? <Loader2 className="animate-spin" /> : <DatabaseBackup />}
              {create.isPending ? 'Yedek alınıyor…' : 'Şimdi yedekle'}
            </Button>
          )
        }
      />

      {!overview.enabled ? (
        <Alert variant="destructive">
          <XCircle />
          <AlertTitle>Yedekleme yapılandırılmamış</AlertTitle>
          <AlertDescription>
            Yedek klasörü tanımlı değil. Masaüstü uygulamasında bu otomatik ayarlanır; sunucu kurulumunda Backup__Directory ayarını yapın.
            Yedekleme açılmadan veritabanı güncellemeleri güvenlik için başlatılmaz.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <StatusAlerts overview={overview} />
          <StatusCards overview={overview} />
          <BackupList
            overview={overview}
            busy={busy}
            testingId={testingId}
            onDetails={setDetails}
            onTest={(b) => verify.mutate(b.id)}
            onRestore={setRestoreTarget}
          />
          {/* Kayıtlı ayarlar değişince form sunucudaki değerlerle yeniden başlar. */}
          <CopyFoldersCard key={JSON.stringify(overview.settings)} overview={overview} />
        </>
      )}

      <BackupDetailsSheet backup={details} onClose={() => setDetails(null)} />
      <RestoreDialog backup={restoreTarget} onClose={() => setRestoreTarget(null)} />
    </div>
  )
}

// ---------------- Durum ----------------

function StatusAlerts({ overview }: { overview: BackupOverview }) {
  return (
    <>
      {overview.lastError && (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>Son yedekleme işleminde sorun oluştu {overview.lastErrorAt && `(${formatDateTime(overview.lastErrorAt)})`}</AlertTitle>
          <AlertDescription>{overview.lastError}</AlertDescription>
        </Alert>
      )}
      {overview.settings.copyFolders.length === 0 && (
        <Alert>
          <Info />
          <AlertTitle>Yedekler şu an yalnız bu bilgisayarda</AlertTitle>
          <AlertDescription>
            Bilgisayarın diski bozulursa yedekler de kaybolur. Aşağıdaki "Ek kopya konumları" bölümünden bir USB disk ya da bulut klasörü
            (OneDrive, Google Drive) ekleyin; her yedek oraya da kopyalanıp doğrulanır.
          </AlertDescription>
        </Alert>
      )}
    </>
  )
}

function StatusCards({ overview }: { overview: BackupOverview }) {
  // Sayfa açıldığı andaki saat (her çizimde değişmesin).
  const [now] = useState(() => Date.now())
  const lastTested = overview.backups.filter((b) => b.restoreTest).sort((a, b) => b.restoreTest!.testedAt.localeCompare(a.restoreTest!.testedAt))[0]
  const overdueMs = (overview.automaticIntervalHours + 2) * 3600_000
  const lastAge = overview.lastSuccessfulAt ? now - new Date(overview.lastSuccessfulAt).getTime() : null
  const [testLabel, testTone] = testBadge(lastTested?.restoreTest ?? null)
  const latest = overview.backups.find((b) => b.isInPrimaryFolder)
  const copiesOk = latest ? latest.copies.filter((c) => c.success).length : 0

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StatusCard
        icon={ShieldCheck}
        label="Son başarılı yedek"
        tone={lastAge === null ? 'danger' : lastAge > overdueMs ? 'warning' : 'success'}
        value={overview.lastSuccessfulAt ? formatRelative(overview.lastSuccessfulAt) : 'Henüz yedek yok'}
        hint={
          overview.lastSuccessfulAt
            ? formatDateTime(overview.lastSuccessfulAt)
            : 'İlk otomatik yedek program açıldıktan birkaç dakika sonra alınır.'
        }
      />
      <StatusCard
        icon={ArchiveRestore}
        label="Son geri yükleme testi"
        tone={testTone}
        value={testLabel}
        hint={lastTested?.restoreTest ? `${formatDateTime(lastTested.restoreTest.testedAt)} · ${lastTested.fileName}` : 'Bir yedeği "Test et" ile deneyin.'}
      />
      <StatusCard
        icon={overview.settings.copyFolders.length > 0 ? CloudUpload : HardDrive}
        label="Ek kopyalar"
        tone={overview.settings.copyFolders.length === 0 ? 'warning' : latest && copiesOk < latest.copies.length ? 'warning' : 'success'}
        value={overview.settings.copyFolders.length === 0 ? 'Yalnız bu bilgisayar' : `${overview.settings.copyFolders.length} konum`}
        hint={
          overview.nextAutomaticAt
            ? `Sonraki otomatik yedek: ${new Date(overview.nextAutomaticAt).getTime() <= now ? 'birkaç dakika içinde' : formatDateTime(overview.nextAutomaticAt)}`
            : 'Otomatik yedek kapalı.'
        }
      />
    </div>
  )
}

function StatusCard({ icon: Icon, label, value, hint, tone }: {
  icon: typeof ShieldCheck; label: string; value: string; hint: string; tone: Tone
}) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-soft">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[0.8rem] font-medium text-muted-foreground">{label}</span>
        <span
          className={cn(
            'flex size-8 items-center justify-center rounded-lg',
            tone === 'success' && 'bg-success-soft text-success',
            tone === 'warning' && 'bg-warning-soft text-warning',
            tone === 'danger' && 'bg-danger-soft text-danger',
            !['success', 'warning', 'danger'].includes(tone) && 'bg-surface text-muted-foreground',
          )}
        >
          <Icon className="size-4" />
        </span>
      </div>
      <div className="mt-1.5 text-lg font-semibold tracking-tight">{value}</div>
      <div className="mt-1 text-xs text-muted-foreground break-words">{hint}</div>
    </div>
  )
}

// ---------------- Yedek listesi ----------------

function BackupList({ overview, busy, testingId, onDetails, onTest, onRestore }: {
  overview: BackupOverview
  busy: boolean
  testingId: string | null
  onDetails: (b: BackupInfo) => void
  onTest: (b: BackupInfo) => void
  onRestore: (b: BackupInfo) => void
}) {
  return (
    <SectionCard
      title="Yedekler"
      description={`Ana yedek klasörü: ${overview.directory}. Otomatik yedeklerin en yeni ${overview.settings.keepAutomatic} tanesi saklanır; güncelleme öncesi, elle alınan ve geri yükleme öncesi yedekler otomatik silinmez.`}
      flush
    >
      {overview.backups.length === 0 ? (
        <EmptyState
          icon={DatabaseBackup}
          title="Henüz yedek yok"
          description='"Şimdi yedekle" düğmesiyle ilk yedeği alabilirsiniz. Program açıkken her gün otomatik yedek de alınır.'
        />
      ) : (
        <ul className="divide-y">
          {overview.backups.map((b) => {
            const [testLabel, testTone] = testBadge(b.restoreTest)
            const copiesOk = b.copies.filter((c) => c.success).length
            return (
              <li key={b.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium tabular">{formatDateTime(b.createdAt)}</span>
                    <LabelBadge value={b.kind} map={backupKindLabels} />
                    <span className="text-xs text-muted-foreground tabular">{formatSize(b.sizeBytes)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {b.verified && <StatusBadge tone="success">Doğrulandı</StatusBadge>}
                    <StatusBadge tone={testTone}>{testLabel}</StatusBadge>
                    {b.copies.length > 0 && (
                      <StatusBadge tone={copiesOk === b.copies.length ? 'success' : 'warning'}>
                        {copiesOk}/{b.copies.length} kopya
                      </StatusBadge>
                    )}
                    {!b.isInPrimaryFolder && <StatusBadge tone="info">Yalnız kopya konumunda</StatusBadge>}
                  </div>
                  {b.note && <p className="text-xs text-muted-foreground break-words">{b.note}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="ghost" size="sm" onClick={() => onDetails(b)}>Ayrıntı</Button>
                  <Button variant="outline" size="sm" onClick={() => onTest(b)} disabled={busy}>
                    {testingId === b.id ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
                    {testingId === b.id ? 'Test ediliyor…' : 'Test et'}
                  </Button>
                  <Button variant="outline" size="sm" className="text-danger" onClick={() => onRestore(b)} disabled={busy}>
                    <ArchiveRestore /> Geri yükle
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </SectionCard>
  )
}

function BackupDetailsSheet({ backup, onClose }: { backup: BackupInfo | null; onClose: () => void }) {
  const test = backup?.restoreTest ?? null
  return (
    <Sheet open={!!backup} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>Yedek ayrıntısı</SheetTitle>
          <SheetDescription>{backup?.fileName}</SheetDescription>
        </SheetHeader>
        {backup && (
          <div className="space-y-5 px-4 pb-6">
            <DetailList
              columns={1}
              items={[
                { label: 'Tarih', value: formatDateTime(backup.createdAt) },
                { label: 'Tür', value: backupKindLabels[backup.kind][0] },
                { label: 'Boyut', value: formatSize(backup.sizeBytes) },
                { label: 'Konum', value: backup.location },
                { label: 'Alan', value: backup.createdBy ?? '—' },
                { label: 'Program sürümü', value: backup.appVersion ?? '—' },
                { label: 'Veritabanı yapısı (son güncelleme)', value: backup.lastMigration ?? '—' },
                { label: 'Doğrulama', value: backup.verifiedAt ? `SQL Server sağlama toplamıyla doğrulandı (${formatDateTime(backup.verifiedAt)})` : 'Doğrulanmadı' },
                { label: 'SHA-256 özeti', value: <span className="font-mono text-xs break-all">{backup.sha256}</span> },
                { label: 'Not', value: backup.note ?? '—' },
              ]}
            />

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Geri yükleme testi</h3>
              {test ? (
                <div className="space-y-2 rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={testBadge(test)[1]}>{testBadge(test)[0]}</StatusBadge>
                    <span className="text-xs text-muted-foreground">{formatDateTime(test.testedAt)}</span>
                  </div>
                  <p>{test.message}</p>
                  <p className="text-xs text-muted-foreground">
                    Fiziksel bütünlük (DBCC CHECKDB): {test.integrityOk ? 'sorunsuz' : 'hata bulundu'} · Tutarlılık kontrolü: {test.checksRun}
                  </p>
                  {test.violations.length > 0 && (
                    <ul className="list-disc space-y-1 pl-5 text-xs text-warning">
                      {test.violations.map((v) => <li key={v}>{v}</li>)}
                    </ul>
                  )}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Bu yedek henüz test edilmedi.</p>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">Ek kopyalar</h3>
              {backup.copies.length === 0 ? (
                <p className="text-sm text-muted-foreground">Bu yedek alındığında ek kopya konumu tanımlı değildi.</p>
              ) : (
                <ul className="space-y-2">
                  {backup.copies.map((c) => (
                    <li key={c.folder} className="flex items-start gap-2 text-sm">
                      {c.success ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-danger" />}
                      <div className="min-w-0">
                        <div className="break-all">{c.folder}</div>
                        <div className="text-xs text-muted-foreground">{c.message}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

// ---------------- Geri yükleme ----------------

function RestoreDialog({ backup, onClose }: { backup: BackupInfo | null; onClose: () => void }) {
  const { logout } = useAuth()
  const navigate = useNavigate()
  const [typed, setTyped] = useState('')
  const [result, setResult] = useState<RestoreResult | null>(null)

  const restore = useMutation({
    mutationFn: () => backupsApi.restore(backup!.id, typed),
    onSuccess: (r) => setResult(r),
    onError: (e) => toast.error(errorMessage(e), { duration: 15000 }),
  })

  const matches = typed.trim().toLocaleUpperCase('tr-TR') === CONFIRM_TEXT

  const close = () => {
    if (restore.isPending) return
    setTyped('')
    setResult(null)
    restore.reset()
    onClose()
  }

  const relogin = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <Dialog open={!!backup} onOpenChange={(open) => !open && !result && close()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg" onInteractOutside={(e) => (restore.isPending || result) && e.preventDefault()}>
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><CheckCircle2 className="size-5 text-success" /> Geri yükleme tamamlandı</DialogTitle>
              <DialogDescription>Veriler seçtiğiniz yedekteki hâline döndü.</DialogDescription>
            </DialogHeader>
            <DetailList
              columns={1}
              items={[
                { label: 'Geri yüklenen yedek', value: result.restoredBackupId },
                { label: 'Geri yükleme öncesi durumun yedeği', value: result.safetyBackupId },
                { label: 'Test sonucu', value: result.test.message ?? '—' },
                { label: 'Veritabanı yapısı güncellendi', value: result.migrationsApplied ? 'Evet (öncesinde ayrıca yedek alındı)' : 'Gerekmedi' },
              ]}
            />
            <Alert>
              <Info />
              <AlertDescription>Güvenlik için yeniden giriş yapmanız gerekiyor.</AlertDescription>
            </Alert>
            <DialogFooter>
              <Button size="lg" onClick={() => void relogin()}>Yeniden giriş yap</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Yedekten geri yükle</DialogTitle>
              <DialogDescription>
                {backup && `${formatDateTime(backup.createdAt)} tarihli yedek (${backupKindLabels[backup.kind][0].toLocaleLowerCase('tr-TR')})`}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <p>Geri yükleme şu sırayla yapılır:</p>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Yedek geçici bir veritabanında açılıp test edilir. Test geçmezse hiçbir şey değişmez.</li>
                <li>Şu anki verilerin yedeği alınır ve doğrulanır. Bu yedek alınamazsa geri yükleme başlamaz.</li>
                <li>Veriler seçilen yedekteki hâline döner. Bir sorun çıkarsa önceki durum otomatik geri yüklenir.</li>
              </ol>
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertDescription>
                  Bu yedekten sonra girilen kayıtlar (satış, stok, tahsilat…) geri yüklenen veride olmaz. Önceki durum ayrı bir yedek olarak
                  saklandığı için gerekirse ona geri dönebilirsiniz. İşlem sırasında diğer kullanıcılar birkaç dakika sistemi kullanamaz.
                </AlertDescription>
              </Alert>
              <Field label={`Onaylamak için kutuya ${CONFIRM_TEXT} yazın`} htmlFor="restore-confirm">
                <Input
                  id="restore-confirm"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={CONFIRM_TEXT}
                  autoComplete="off"
                  disabled={restore.isPending}
                />
              </Field>
              {restore.isPending && (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Geri yükleniyor… Bu işlem birkaç dakika sürebilir, programı kapatmayın.
                </p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={close} disabled={restore.isPending}>Vazgeç</Button>
              <Button variant="destructive" onClick={() => restore.mutate()} disabled={!matches || restore.isPending}>
                {restore.isPending ? <Loader2 className="animate-spin" /> : <ArchiveRestore />} Geri yükle
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

// ---------------- Ek kopya konumları ----------------

function CopyFoldersCard({ overview }: { overview: BackupOverview }) {
  const [folders, setFolders] = useState<string[]>(overview.settings.copyFolders)
  const [keep, setKeep] = useState<number | null>(overview.settings.keepAutomatic)
  const [newFolder, setNewFolder] = useState('')
  const [test, setTest] = useState<{ folder: string; result: CopyFolderTestResult } | null>(null)

  const dirty = keep !== overview.settings.keepAutomatic || folders.join('\n') !== overview.settings.copyFolders.join('\n')

  const tryFolder = useMutation({
    mutationFn: (folder: string) => backupsApi.testFolder(folder),
    onSuccess: (result, folder) => setTest({ folder, result }),
    onError: (e) => toast.error(errorMessage(e)),
  })

  const save = useMutation({
    mutationFn: () => backupsApi.updateSettings({ copyFolders: folders, keepAutomatic: keep ?? 0 }),
    onSuccess: async () => {
      toast.success('Yedekleme ayarları kaydedildi. Sonraki yedekten itibaren kopyalar bu konumlara da alınır.')
      setTest(null)
      await refresh()
    },
    onError: (e) => toast.error(errorMessage(e), { duration: 10000 }),
  })

  const add = (folder: string) => {
    const value = folder.trim()
    if (!value) return
    if (folders.some((f) => f.toLocaleLowerCase('tr-TR') === value.toLocaleLowerCase('tr-TR'))) {
      toast.info('Bu klasör zaten listede.')
      return
    }
    setFolders([...folders, value])
    setNewFolder('')
  }

  return (
    <SectionCard
      title="Ek kopya konumları"
      description="Her yedek bu klasörlere de kopyalanır ve kopyanın sağlamlığı özet karşılaştırmasıyla doğrulanır. En fazla 5 konum."
      actions={
        <Button onClick={() => save.mutate()} disabled={!dirty || save.isPending}>
          {save.isPending ? <Loader2 className="animate-spin" /> : <Save />} Kaydet
        </Button>
      }
    >
      <div className="space-y-5">
        {folders.length > 0 ? (
          <ul className="space-y-2">
            {folders.map((f) => (
              <li key={f} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
                <span className="min-w-0 text-sm break-all">{f}</span>
                <Button variant="ghost" size="icon-sm" aria-label={`${f} konumunu kaldır`} title="Kaldır" onClick={() => setFolders(folders.filter((x) => x !== f))}>
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Henüz ek kopya konumu yok.</p>
        )}

        {overview.suggestedCloudFolder && !folders.includes(overview.suggestedCloudFolder) && (
          <div className="flex flex-col gap-2 rounded-lg border border-dashed p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm">
              <div className="flex items-center gap-1.5 font-medium"><CloudUpload className="size-4 text-info" /> OneDrive klasörü bulundu</div>
              <div className="text-xs text-muted-foreground break-all">{overview.suggestedCloudFolder}</div>
            </div>
            <Button variant="outline" size="sm" onClick={() => add(overview.suggestedCloudFolder!)}>
              <FolderPlus /> Listeye ekle
            </Button>
          </div>
        )}

        <Field label="Yeni klasör" htmlFor="new-folder" hint="Tam yol yazın. Örnek: E:\ParfumERP-Yedekler (USB disk) ya da ağ klasörü \\SUNUCU\Yedekler">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input id="new-folder" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} placeholder="E:\ParfumERP-Yedekler" />
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => tryFolder.mutate(newFolder)} disabled={!newFolder.trim() || tryFolder.isPending}>
                {tryFolder.isPending ? <Loader2 className="animate-spin" /> : <ShieldCheck />} Dene
              </Button>
              <Button variant="outline" onClick={() => add(newFolder)} disabled={!newFolder.trim()}>
                <FolderPlus /> Ekle
              </Button>
            </div>
          </div>
        </Field>

        {test && (
          <Alert variant={test.result.success ? 'default' : 'destructive'}>
            {test.result.success ? <CheckCircle2 /> : <XCircle />}
            <AlertTitle className="break-all">{test.folder}</AlertTitle>
            <AlertDescription>{test.result.message}</AlertDescription>
          </Alert>
        )}

        <Field label="Saklanacak otomatik yedek sayısı" htmlFor="keep" hint="7–365 arası. Daha eski otomatik yedekler silinir; diğer türler hiç silinmez." className="max-w-xs">
          <NumberInput id="keep" value={keep} onChange={setKeep} decimals={0} suffix="yedek" />
        </Field>

        <p className="text-xs text-muted-foreground">
          Bulut klasörüne kopyalanan yedekler bulut programı (OneDrive vb.) tarafından internete gönderilir; program yalnızca klasöre
          kopyalandığını doğrulayabilir. Yedeklerde müşteri ve kullanıcı bilgileri bulunur: yalnız işletmeye ait, iki adımlı doğrulaması açık
          bir bulut hesabı kullanın.
        </p>
      </div>
    </SectionCard>
  )
}
