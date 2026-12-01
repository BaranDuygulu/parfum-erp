import { BarChart3, Home, LogOut, Package, ReceiptText, ScanBarcode, Users, WifiOff } from 'lucide-react'
import { Suspense } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { PageSkeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { useOutbox } from './outbox'

const tabs = [
  { to: '/portal', label: 'Özet', icon: Home, end: true },
  { to: '/portal/satis', label: 'Satış', icon: ScanBarcode },
  { to: '/portal/stok', label: 'Stoğum', icon: Package },
  { to: '/portal/satislar', label: 'Satışlarım', icon: ReceiptText },
  { to: '/portal/musteriler', label: 'Müşteriler', icon: Users },
  { to: '/portal/rapor', label: 'Rapor', icon: BarChart3 },
]

/** Aracı satıcı portalı: telefon için sade yerleşim (üst çubuk + alt sekmeler). Ana işletme menüsü burada yoktur. */
export default function PortalShell() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { items, online } = useOutbox()

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-sidebar-border bg-sidebar px-4 text-sidebar-foreground">
        <img src="/brand/altayli-amblem.png" alt="" className="size-8 rounded-lg" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate font-brand text-base font-semibold tracking-[0.1em] text-brand-gradient uppercase">Altaylı</div>
          <div className="truncate text-[11px] text-sidebar-muted">Aracı satıcı · {user?.fullName}</div>
        </div>
        <Button variant="ghost" size="icon" className="text-sidebar-foreground hover:bg-sidebar-accent" aria-label="Çıkış"
          onClick={async () => { await logout(); navigate('/login', { replace: true }) }}>
          <LogOut />
        </Button>
      </header>

      {(!online || items.length > 0) && (
        <div className={cn('flex items-center gap-2 px-4 py-2 text-sm', online ? 'bg-warning-soft text-warning' : 'bg-danger-soft text-danger')}>
          <WifiOff className="size-4 shrink-0" />
          {online
            ? `${items.length} kayıt gönderilmeyi bekliyor. "Satışlarım" ekranından bakabilirsiniz.`
            : `İnternet yok. Kaydettiğiniz satışlar telefonda bekler, bağlantı gelince otomatik gönderilir.`}
        </div>
      )}

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-4 pb-24">
        <Suspense fallback={<PageSkeleton />}><Outlet /></Suspense>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur safe-bottom" aria-label="Aracı menüsü">
        <ul className="mx-auto grid max-w-2xl grid-cols-6">
          {tabs.map((t) => (
            <li key={t.to}>
              <NavLink to={t.to} end={t.end} className={({ isActive }) => cn('flex h-16 flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground', isActive && 'text-foreground')}>
                {({ isActive }) => (<><t.icon className={cn('size-5', isActive && 'text-gold')} /><span>{t.label}</span></>)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  )
}
