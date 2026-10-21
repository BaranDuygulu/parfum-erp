import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Eye, EyeOff, Loader2, LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { z } from 'zod'
import { FullScreenLoader } from '@/app/guards'
import { Field } from '@/components/forms/fields'
import { homePath } from '@/components/layout/nav'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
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

export default function LoginPage() {
  usePageTitle('Giriş')
  const { status, login, can } = useAuth()
  const { data: installMode } = useQuery({ queryKey: ['auth', 'demo-mode'], queryFn: authApi.demoMode, staleTime: Infinity, retry: false })
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [error, setError] = useState<string | null>(null)
  const [showPassword, setShowPassword] = useState(false)
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })

  if (status === 'loading') return <FullScreenLoader />
  if (status === 'authenticated') return <Navigate to={params.get('next') ?? homePath(can)} replace />

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null)
    try {
      const user = await login(values.email, values.password)
      const next = params.get('next')
      navigate(next ?? homePath((...p) => p.some((x) => user.permissions.includes(x))), { replace: true })
    } catch (e) {
      setError(errorMessage(e))
    }
  })

  return (
    <div className="grid min-h-svh lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-sidebar lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_30%_20%,rgba(201,161,90,0.22),transparent_55%),radial-gradient(ellipse_at_80%_90%,rgba(201,161,90,0.12),transparent_50%)]" />
        <div className="relative flex h-full flex-col justify-between p-12 text-sidebar-foreground">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#d8b673] to-[#a0762f] text-[#1b1a18]">
              <span className="font-brand text-2xl font-semibold">E</span>
            </div>
            <div>
              <div className="font-brand text-xl font-semibold tracking-wide">Essence Atelier</div>
              <div className="text-[10px] tracking-[0.2em] text-sidebar-muted uppercase">Parfüm ERP</div>
            </div>
          </div>
          <div className="max-w-md space-y-5">
            <h2 className="font-brand text-5xl leading-[1.05] font-medium">Hammaddeden kasaya, tek zincir.</h2>
            <p className="text-sm leading-relaxed text-sidebar-muted">
              Reçete, üretim partisi, stok, perakende ve toptan satış, cari ve kâr aynı sistemde; her işlem diğerini anında günceller.
            </p>
            <div className="grid grid-cols-3 gap-3 pt-2 text-xs text-sidebar-muted">
              {['Lot takipli üretim', 'Kademeli toptan fiyat', 'Gerçek maliyetli kâr'].map((t) => (
                <div key={t} className="rounded-lg border border-sidebar-border px-3 py-2.5">{t}</div>
              ))}
            </div>
          </div>
          <div className="text-xs text-sidebar-muted">© {new Date().getFullYear()} Essence Atelier</div>
        </div>
      </div>

      <div className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm space-y-7">
          <div className="space-y-1.5">
            <div className="mb-5 flex items-center gap-2 lg:hidden">
              <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#d8b673] to-[#a0762f] text-[#1b1a18]">
                <span className="font-brand text-xl font-semibold">E</span>
              </div>
              <span className="font-brand text-lg font-semibold">Essence Atelier</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">Tekrar hoş geldiniz</h1>
            <p className="text-sm text-muted-foreground">Devam etmek için hesabınızla giriş yapın.</p>
          </div>

          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <Field label="E-posta" htmlFor="email" error={form.formState.errors.email?.message}>
              <Input id="email" type="email" autoComplete="username" autoFocus placeholder="ornek@firma.com" {...form.register('email')} />
            </Field>
            <Field label="Şifre" htmlFor="password" error={form.formState.errors.password?.message}>
              <div className="relative">
                <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" className="pr-10" {...form.register('password')} />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </Field>
            <Button type="submit" size="lg" className="w-full" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? <Loader2 className="animate-spin" /> : <LockKeyhole />}
              Giriş yap
            </Button>
          </form>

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
