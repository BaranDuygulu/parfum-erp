import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Eye, EyeOff, Globe, Loader2, LockKeyhole, Settings2, Smartphone, Wifi, WifiOff } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { z } from 'zod'
import { FullScreenLoader } from '@/app/guards'
import { Field } from '@/components/forms/fields'
import { homePath } from '@/components/layout/nav'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useConnection } from '@/lib/connection'
import { isNativeApp } from '@/lib/platform'
import { ForgotPasswordDialog } from './ForgotPasswordDialog'
import { authApi } from '@/services'

const schema = z.object({
  email: z.string().trim().min(1, 'E-posta zorunludur.').email('Geçerli bir e-posta girin.'),
  password: z.string().min(1, 'Şifre zorunludur.'),
})
type FormValues = z.infer<typeof schema>

const demoAccounts = [
  { role: 'Yönetici', email: 'admin@example.com', password: 'Admin123!' },
  { role: 'Kasiyer', email: 'cashier@example.com', password: 'Cashier123!' },
  { role: 'Depo', email: 'warehouse@example.com', password: 'Warehouse123!' },
  { role: 'Üretim', email: 'production@example.com', password: 'Production123!' },
  { role: 'Muhasebe', email: 'accounting@example.com', password: 'Accounting123!' },
]

/** Programın kendi özellikleri (işletme adına iddia değil). */
const features = ['Barkodla hızlı satış', 'Stok, cari ve kasa takibi', 'Her gün otomatik yedek']

/** "next" adresi yalnız hesabın kendi alanındaysa kullanılır: aracı → /portal, diğerleri → yönetim ekranları. */
function target(home: string, next: string | null) {
  if (!next || (home === '/portal') !== next.startsWith('/portal')) return home
  return next
}

export default function LoginPage() {
  usePageTitle('Giriş')
  const { status, login, can } = useAuth()
  const { data: installMode } = useQuery({ queryKey: ['auth', 'demo-mode'], queryFn: authApi.demoMode, staleTime: Infinity, retry: false })
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const [rememberMe, setRememberMe] = useState(true)
  const [forgotOpen, setForgotOpen] = useState(false)
  const native = isNativeApp()
  const connection = useConnection()
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })

  // Android uygulaması ilk açılışta sunucu adresini bilmez: önce bağlantı ayarı (QR ya da elle).
  if (native && connection.mode === 'unconfigured') return <Navigate to="/baglanti" replace />
  if (status === 'loading') return <FullScreenLoader />
  if (status === 'authenticated') {
    const home = homePath(can)
    const next = params.get('next')
    return <Navigate to={target(home, next)} replace />
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null)
    try {
      const user = await login(values.email, values.password, rememberMe)
      const home = homePath((...p) => p.some((x) => user.permissions.includes(x)))
      const next = params.get('next')
      // Önceki kullanıcıdan kalan "next" adresi başka alana aitse hesabın kendi ana sayfasına gidilir.
      navigate(target(home, next), { replace: true })
    } catch (e) {
      setError(errorMessage(e))
    }
  })

  return (
    <div className="grid min-h-svh lg:grid-cols-[1.05fr_1fr]">
      {/* Marka paneli: logonun kendi zemin rengi (#030912), kenar çizgisi olmadan birleşir */}
      <div className="relative hidden overflow-hidden bg-[#030912] lg:block">
        <div className="relative flex h-full flex-col items-center justify-between p-12 text-sidebar-foreground">
          <div />
          <div className="flex flex-col items-center gap-8 text-center">
            <img src="/brand/altayli-logo.png" alt="Altaylı Parfüme" className="w-full max-w-[420px]" />
            <div className="grid w-full max-w-md grid-cols-3 gap-3 text-xs text-sidebar-muted">
              {features.map((t) => (
                <div key={t} className="rounded-lg border border-sidebar-border px-3 py-2.5">{t}</div>
              ))}
            </div>
          </div>
          <div className="text-xs text-sidebar-muted">© {new Date().getFullYear()} Altaylı Parfüme</div>
        </div>
      </div>

      <div className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm space-y-7">
          <div className="space-y-1.5">
            <div className="mb-6 flex items-center gap-3 lg:hidden">
              <img src="/brand/altayli-amblem.png" alt="" className="size-12 rounded-xl" />
              <div className="leading-none">
                <div className="font-brand text-2xl font-semibold tracking-[0.12em] text-brand-gradient uppercase">Altaylı</div>
                <div className="mt-1 text-[10px] font-medium tracking-[0.42em] text-gold uppercase">Parfüme</div>
              </div>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">Hoş geldiniz</h1>
            <p className="text-sm text-muted-foreground">Devam etmek için hesabınızla giriş yapın.</p>
          </div>

          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <Field label="E-posta" htmlFor="email" error={form.formState.errors.email?.message}>
              <Input id="email" type="email" autoComplete="username" autoFocus placeholder="ornek@firma.com" className="h-11 text-base" {...form.register('email')} />
            </Field>
            <Field label="Şifre" htmlFor="password" error={form.formState.errors.password?.message}>
              <div className="relative">
                <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="h-11 pr-11 text-base" {...form.register('password')} />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            <div className="flex items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={rememberMe} onCheckedChange={(v) => setRememberMe(v === true)} />
                Beni hatırla
              </label>
              <button type="button" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => setForgotOpen(true)}>
                Şifremi unuttum
              </button>
            </div>
            <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : <LockKeyhole />}
              Giriş yap
            </Button>
          </form>

          <ForgotPasswordDialog open={forgotOpen} onOpenChange={setForgotOpen} defaultEmail={form.getValues('email')} />

          {native ? (
            <Link to="/baglanti" className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
              {connection.mode === 'lan' ? <Wifi className="size-4 text-success" /> : connection.mode === 'remote' ? <Globe className="size-4 text-success" /> : connection.mode === 'checking' ? <Loader2 className="size-4 animate-spin" /> : <WifiOff className="size-4 text-danger" />}
              {connection.mode === 'lan' ? 'Mağaza ağına bağlı' : connection.mode === 'remote' ? 'İnternet üzerinden bağlı' : connection.mode === 'checking' ? 'Bağlanıyor…' : 'Sunucuya ulaşılamıyor'}
              <Settings2 className="ml-1 size-4" />
            </Link>
          ) : (
            <Link to="/telefona-yukle" className="flex items-center justify-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
              <Smartphone className="size-4" /> Telefona uygulama olarak yükle
            </Link>
          )}

          {installMode?.demoMode && <div className="space-y-2.5">
            <div className="text-xs font-medium text-muted-foreground">Demo hesapları (tıklayınca doldurulur)</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {demoAccounts.map((a) => (
                <button
                  key={a.email}
                  type="button"
                  className="rounded-lg border bg-card px-2.5 py-2 text-left text-xs shadow-soft transition-colors hover:border-gold/60"
                  onClick={() => {
                    form.setValue('email', a.email)
                    form.setValue('password', a.password)
                  }}
                >
                  <div className="font-medium">{a.role}</div>
                  <div className="truncate text-muted-foreground">{a.email.split('@')[0]}</div>
                </button>
              ))}
            </div>
          </div>}
        </div>
      </div>
    </div>
  )
}
