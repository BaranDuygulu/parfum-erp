import { BarChart3, Globe, Home, Package, ReceiptText, ScanBarcode, UserRound, Users, Wifi, WifiOff } from 'lucide-react'
import { Suspense } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { PageSkeleton } from '@/components/data/states'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'
import { formatDateTime } from '@/lib/format'
import { isNativeApp } from '@/lib/platform'
import { cn } from '@/lib/utils'
import { setOutboxOwner, useOutbox } from './outbox'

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
  const { user } = useAuth()
  setOutboxOwner(user?.id ?? null)
  const { items, online, connection, lastSyncAt } = useOutbox()
  const native = isNativeApp()

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-sidebar-border bg-sidebar px-4 text-sidebar-foreground">
        <img src="/brand/altayli-amblem.png" alt="" className="size-8 rounded-lg" />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate font-brand text-base font-semibold tracking-[0.1em] text-brand-gradient uppercase">Altaylı</div>
          <div className="truncate text-[11px] text-sidebar-muted">Aracı satıcı · {user?.fullName}</div>
        </div>
        {native && (
          <span className="flex items-center gap-1 rounded-full bg-sidebar-accent px-2 py-1 text-[11px]" title={lastSyncAt ? `Son eşitleme: ${formatDateTime(lastSyncAt)}` : undefined}>
            {connection.mode === 'lan' ? <Wifi className="size-3.5 text-success" /> : connection.mode === 'remote' ? <Globe className="size-3.5 text-success" /> : <WifiOff className="size-3.5 text-danger" />}
            {connection.mode === 'lan' ? 'Mağaza ağı' : connection.mode === 'remote' ? 'İnternet' : connection.mode === 'checking' ? 'Bağlanıyor' : 'Çevrimdışı'}
          </span>
        )}
        <Button asChild variant="ghost" size="icon" className="text-sidebar-foreground hover:bg-sidebar-accent" aria-label="Hesabım ve bağlantı">
          <Link to="/portal/profil"><UserRound /></Link>
        </Button>
      </header>

      {(!online || items.length > 0) && (
        <div className={cn('flex items-center gap-2 px-4 py-2 text-sm', online ? 'bg-warning-soft text-warning' : 'bg-danger-soft text-danger')}>
          <WifiOff className="size-4 shrink-0" />
          {online
            ? `${items.length} kayıt gönderilmeyi bekliyor. "Satışlarım" ekranından bakabilirsiniz.`
            : `Kaydettiğiniz satışlar telefonda bekler, bağlantı gelince otomatik gönderilir.`}
        </div>
      )}

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-4 pb-24">
        <Suspense fallback={<PageSkeleton />}><Outlet /></Suspense>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background safe-bottom" aria-label="Aracı menüsü">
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
