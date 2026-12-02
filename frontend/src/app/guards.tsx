import { Loader2, ShieldAlert } from 'lucide-react'
import { lazy, Suspense, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { homePath } from '@/components/layout/nav'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'

// Yalnız ilk girişte gerekir; açılış paketine girmez.
const ForcePasswordChange = lazy(() => import('@/pages/auth/ForcePasswordChange'))

export function FullScreenLoader({ label = 'Yükleniyor…' }: { label?: string }) {
  return (
    <div className="flex min-h-svh items-center justify-center bg-background">
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <Loader2 className="size-5 animate-spin text-gold" /> {label}
      </div>
    </div>
  )
}

/** Oturum yoksa giriş sayfasına yönlendirir; şifre değişikliği zorunluysa önce onu ister. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, user } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <FullScreenLoader label="Oturum kontrol ediliyor…" />
  if (status === 'anonymous') {
    const next = location.pathname + location.search
    return <Navigate to={`/login${next && next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`} replace />
  }
  if (user?.mustChangePassword) return <Suspense fallback={<FullScreenLoader />}><ForcePasswordChange /></Suspense>
  return <>{children}</>
}

/** Sayfayı yetkiye bağlar; yetki yoksa açıklayıcı bir ekran gösterir. */
export function RequirePermission({ permissions, children }: { permissions: string[]; children: ReactNode }) {
  const { can } = useAuth()
  if (can(...permissions)) return <>{children}</>
  // Aracı satıcı hesabı yönetim sayfalarına düşerse (eski bağlantı, başka kullanıcının oturumu) doğrudan kendi portalına gider.
  if (homePath(can) === '/portal') return <Navigate to="/portal" replace />
  return <Forbidden />
}

export function Forbidden() {
  const { can } = useAuth()
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-warning-soft text-warning">
        <ShieldAlert className="size-6" />
      </div>
      <h1 className="text-lg font-semibold">Bu sayfayı görüntüleme yetkiniz yok</h1>
      <p className="max-w-sm text-sm text-muted-foreground">Rolünüz bu bölüme erişim içermiyor. Gerekiyorsa yöneticinizden yetki isteyin.</p>
      <Button asChild variant="outline">
        <Link to={homePath(can)}>Ana sayfaya dön</Link>
      </Button>
    </div>
  )
}

export function HomeRedirect() {
  const { can } = useAuth()
  return <Navigate to={homePath(can)} replace />
}
