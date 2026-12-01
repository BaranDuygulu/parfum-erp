import { useQuery } from '@tanstack/react-query'
import {
  Bell, BookOpen, ChevronDown, ChevronsLeft, ChevronsRight, KeyRound, LogOut, Menu, Monitor, Moon, Plus, Search, Sun, LayoutGrid, Star,
} from 'lucide-react'
import { useTheme, type Theme } from '@/lib/theme'
import { Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { PageSkeleton } from '@/components/data/states'
import { CommandPalette, type PaletteScope } from '@/components/layout/CommandPalette'
import { allNavItems, visibleSections, type NavItem } from '@/components/layout/nav'
import { PageGuideDialog } from '@/components/layout/PageGuideDialog'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useHotkey, useLocalStorage, useMediaQuery } from '@/hooks'
import { useAuth } from '@/lib/auth'
import { initials } from '@/lib/format'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { dashboardApi, keys, settingsApi } from '@/services'
import type { AlertSeverity } from '@/types'

/** Altaylı Parfüme amblemi + yazı. Program işletmenin kendi programıdır; marka sabittir (fiş/rapor başlığı Ayarlar'daki firma adını kullanır). */
export function BrandMark({ collapsed }: { collapsed?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/brand/altayli-amblem.png" alt="" className="size-10 shrink-0 rounded-xl shadow-[0_0_0_1px_rgb(233_162_59/0.25)]" />
      {!collapsed && (
        <div className="min-w-0 leading-none">
          <div className="truncate font-brand text-[1.35rem] font-semibold tracking-[0.12em] text-brand-gradient uppercase">Altaylı</div>
          <div className="mt-1 text-[9.5px] font-medium tracking-[0.42em] text-sidebar-primary/80 uppercase">Parfüme</div>
        </div>
      )}
    </div>
  )
}

function isItemActive(item: NavItem, pathname: string) {
  return item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(item.to + '/')
}

function SidebarNav({ collapsed, onNavigate, favorites, onToggleFavorite }: { collapsed?: boolean; onNavigate?: () => void; favorites: string[]; onToggleFavorite: (to: string) => void }) {
  const { can } = useAuth()
  const { pathname } = useLocation()
  const { data: settings } = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  const sections = visibleSections(can, settings?.showAdvancedModules ?? false)
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  const favoriteItems = favorites.map((to) => allNavItems.find((item) => item.to === to)).filter((item): item is NavItem => !!item && (!item.permissions || can(...item.permissions)))
  return (
    <nav className="space-y-4 px-3 py-4" aria-label="Ana menü">
      {favoriteItems.length > 0 && <div>
        {!collapsed && <div className="mb-1.5 flex items-center gap-1 px-2.5 text-[10.5px] font-semibold tracking-[0.14em] text-sidebar-muted uppercase"><Star className="size-3 fill-current text-gold" /> Favoriler</div>}
        {collapsed && <div className="mx-auto mb-2 h-px w-6 bg-sidebar-border" />}
        <ul className="space-y-0.5">{favoriteItems.map((item) => <li key={item.to}><SidebarLink item={item} collapsed={collapsed} onNavigate={onNavigate} favorite onToggleFavorite={onToggleFavorite} /></li>)}</ul>
      </div>}
      <ul className="space-y-0.5">
        {sections.map((section, index) => {
          // Tek öğeli grup (ya da yetki nedeniyle tek öğe kalan grup) doğrudan bağlantıdır.
          if (!section.title || section.items.length === 1) {
            const item = section.items.length === 1 && section.title ? { ...section.items[0], label: section.title, icon: section.icon ?? section.items[0].icon } : section.items[0]
            return (
              <li key={section.title ?? item.to} className={cn(section.advanced && 'mt-3 border-t border-sidebar-border pt-3')}>
                <SidebarLink item={item} collapsed={collapsed} onNavigate={onNavigate} favorite={favorites.includes(item.to)} onToggleFavorite={onToggleFavorite} />
              </li>
            )
          }

          const Icon = section.icon ?? section.items[0].icon
          const active = section.items.some((item) => isItemActive(item, pathname))
          const open = toggled[section.title] ?? active
          if (collapsed) {
            return (
              <li key={section.title ?? index}>
                <SidebarLink item={{ ...section.items[0], label: section.title, icon: Icon, end: false }} collapsed onNavigate={onNavigate} favorite={false} onToggleFavorite={onToggleFavorite} groupActive={active} />
              </li>
            )
          }

          return (
            <li key={section.title} className={cn(section.advanced && 'mt-3 border-t border-sidebar-border pt-3')}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setToggled((all) => ({ ...all, [section.title!]: !open }))}
                className={cn(
                  'group flex h-10 w-full items-center gap-3 rounded-lg px-2.5 text-[0.9rem] text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  active && 'text-sidebar-accent-foreground',
                )}
              >
                <Icon className={cn('size-[1.1rem] shrink-0', active ? 'text-sidebar-primary' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} />
                <span className="truncate">{section.title}</span>
                <ChevronDown className={cn('ml-auto size-4 text-sidebar-muted transition-transform', open && 'rotate-180')} />
              </button>
              {open && (
                <ul className="mt-0.5 ml-[1.15rem] space-y-0.5 border-l border-sidebar-border pl-2">
                  {section.items.map((item) => (
                    <li key={item.to}>
                      <SidebarLink item={item} nested onNavigate={onNavigate} favorite={favorites.includes(item.to)} onToggleFavorite={onToggleFavorite} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

function SidebarLink({ item, collapsed, nested, groupActive, onNavigate, favorite, onToggleFavorite }: {
  item: NavItem; collapsed?: boolean; nested?: boolean; groupActive?: boolean; onNavigate?: () => void; favorite: boolean; onToggleFavorite: (to: string) => void
}) {
  const link = (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'group relative flex items-center gap-3 rounded-lg px-2.5 pr-7 text-sidebar-foreground/80 transition-colors',
          nested ? 'h-9 text-[0.85rem]' : 'h-10 text-[0.9rem]',
          'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          collapsed && 'justify-center px-0',
          (isActive || groupActive) && 'bg-sidebar-accent font-medium text-sidebar-accent-foreground',
        )
      }
    >
      {({ isActive }) => (
        <>
          {(isActive || groupActive) && <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full bg-sidebar-primary" />}
          {!nested && <item.icon className={cn('size-[1.1rem] shrink-0', isActive || groupActive ? 'text-sidebar-primary' : 'text-sidebar-muted group-hover:text-sidebar-foreground')} />}
          {!collapsed && <span className="truncate">{item.label}</span>}
          {!collapsed && item.shortcut && (
            <kbd className="ml-auto rounded border border-sidebar-border px-1 text-[10px] text-sidebar-muted">{item.shortcut}</kbd>
          )}
        </>
      )}
    </NavLink>
  )
  const star = <button type="button" aria-label={favorite ? `${item.label} favorilerden çıkar` : `${item.label} favorilere ekle`} title={favorite ? 'Favorilerden çıkar' : 'Favorilere ekle'} onClick={(event) => { event.preventDefault(); event.stopPropagation(); onToggleFavorite(item.to) }} className={cn('absolute right-1 top-1/2 z-10 -translate-y-1/2 rounded p-1 text-sidebar-muted hover:bg-sidebar-accent hover:text-gold focus-visible:opacity-100', onNavigate ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}>
    <Star className={cn('size-3.5', favorite && 'fill-current text-gold')} />
  </button>
  const row = <div className="group relative">{link}{star}</div>
  if (!collapsed) return row
  return <Tooltip><TooltipTrigger asChild>{row}</TooltipTrigger><TooltipContent side="right">{item.label}</TooltipContent></Tooltip>
}

const severityDot: Record<AlertSeverity, string> = {
  critical: 'bg-danger', warning: 'bg-warning', info: 'bg-info', success: 'bg-success',
}

function AlertsButton() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const enabled = can(P.DashboardView)
  const { data } = useQuery({ queryKey: [keys.alerts], queryFn: dashboardApi.alerts, enabled, staleTime: 60_000 })
  const important = (data ?? []).filter((a) => a.severity === 'critical' || a.severity === 'warning')
  if (!enabled) return null
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label="Uyarılar">
          <Bell />
          {important.length > 0 && (
            <span className="absolute top-1.5 right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white tabular">
              {important.length > 9 ? '9+' : important.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <span className="text-sm font-semibold">Akıllı uyarılar</span>
          <span className="text-xs text-muted-foreground">{data?.length ?? 0} uyarı</span>
        </div>
        <ScrollArea className="max-h-[60vh]">
          {(data ?? []).length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">Şu an dikkat gerektiren bir durum yok.</p>
          ) : (
            <ul className="divide-y">
              {data!.slice(0, 20).map((alert) => (
                <li key={alert.key}>
                  <button
                    type="button"
                    className="flex w-full gap-3 px-4 py-3 text-left hover:bg-muted/60"
                    onClick={() => alert.link && navigate(alert.link)}
                  >
                    <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', severityDot[alert.severity])} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">
                        {alert.title}
                        {alert.isForecast && <span className="ml-1.5 text-[10px] font-normal text-muted-foreground uppercase">tahmin</span>}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{alert.message}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  )
}

function ThemeMenuItems() {
  const { theme, setTheme } = useTheme()
  const options: { value: Theme; label: string; icon: typeof Sun }[] = [
    { value: 'light', label: 'Açık', icon: Sun },
    { value: 'dark', label: 'Koyu', icon: Moon },
    { value: 'system', label: 'Sistem', icon: Monitor },
  ]
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel className="text-xs text-muted-foreground">Tema</DropdownMenuLabel>
      {options.map((o) => (
        <DropdownMenuItem key={o.value} onSelect={() => setTheme(o.value)}>
          <o.icon /> {o.label}
          {theme === o.value && <span className="ml-auto size-1.5 rounded-full bg-gold" />}
        </DropdownMenuItem>
      ))}
    </DropdownMenuGroup>
  )
}

function QuickCreate() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const actions = [
    { label: 'Perakende satış (POS)', to: '/pos', perm: [P.PosUse], shortcut: 'F1' },
    { label: 'Toptan sipariş', to: '/orders/new', perm: [P.WholesaleManage] },
    { label: 'Üretim emri', to: '/production/orders?new=1', perm: [P.ProductionManage] },
    { label: 'Tahsilat', to: '/finance/collections?new=1', perm: [P.PaymentsManage] },
    { label: 'Satın alma / mal kabul', to: '/purchasing?new=1', perm: [P.PurchasingManage] },
    { label: 'Fire / transfer kaydı', to: '/stock/documents?new=1', perm: [P.StockManage] },
    { label: 'Yeni parfüm', to: '/products/new', perm: [P.ProductsManage] },
  ].filter((a) => can(...a.perm))
  if (actions.length === 0) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" className="hidden sm:inline-flex">
          <Plus /> Yeni
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Hızlı işlem</DropdownMenuLabel>
        {actions.map((a) => (
          <DropdownMenuItem key={a.to} onSelect={() => navigate(a.to)}>
            {a.label}
            {a.shortcut && <DropdownMenuShortcut>{a.shortcut}</DropdownMenuShortcut>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function UserMenu() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  if (!user) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-1.5 sm:px-2" aria-label="Kullanıcı menüsü">
          <Avatar className="size-7">
            <AvatarFallback className="bg-primary text-[11px] font-semibold text-primary-foreground">{initials(user.fullName)}</AvatarFallback>
          </Avatar>
          <span className="hidden max-w-36 truncate text-sm font-medium lg:block">{user.fullName}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>
          <div className="truncate text-sm">{user.fullName}</div>
          <div className="truncate text-xs font-normal text-muted-foreground">{user.email}</div>
          <div className="mt-1 text-xs font-normal text-gold">{user.roleNames.join(', ')}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/profile')}>
          <KeyRound /> Şifre değiştir
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <ThemeMenuItems />
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void logout()}>
          <LogOut /> Çıkış yap
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const mobilePreferred = ['/dashboard', '/pos', '/orders', '/stock', '/sales/retail', '/production/orders', '/customers/wholesale']

function MobileBottomNav({ onMenu }: { onMenu: () => void }) {
  const { can } = useAuth()
  const items = mobilePreferred
    .map((to) => allNavItems.find((i) => i.to === to)!)
    .filter((i) => !i.permissions || can(...i.permissions))
    .slice(0, 4)
  return (
    <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur md:hidden no-print" aria-label="Alt menü">
      <ul className="grid grid-cols-5">
        {items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              className={({ isActive }) => cn('flex h-14 flex-col items-center justify-center gap-0.5 text-[10.5px] text-muted-foreground', isActive && 'text-foreground')}
            >
              {({ isActive }) => (
                <>
                  <item.icon className={cn('size-5', isActive && 'text-gold')} />
                  <span className="max-w-full truncate px-1">{item.label === 'Perakende Satışlar' ? 'Satışlar' : item.label}</span>
                </>
              )}
            </NavLink>
          </li>
        ))}
        <li>
          <button type="button" onClick={onMenu} className="flex h-14 w-full flex-col items-center justify-center gap-0.5 text-[10.5px] text-muted-foreground">
            <LayoutGrid className="size-5" />
            Menü
          </button>
        </li>
      </ul>
    </nav>
  )
}

/** Uygulama kabuğu: kenar çubuğu + üst çubuk + içerik + mobil alt menü + global arama/kısayollar. */
export function AppShell({ children }: { children?: ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const { can, user } = useAuth()
  const isDesktop = useMediaQuery('(min-width: 1280px)')
  const isTablet = useMediaQuery('(min-width: 768px)')
  const [collapsedPref, setCollapsedPref] = useLocalStorage('perp.sidebarCollapsed', false)
  const isPos = location.pathname.startsWith('/pos')
  // POS ekranında ürün ızgarası ve sepet için yer açmak adına menü daraltılır.
  const collapsed = isTablet && (!isDesktop || collapsedPref || isPos)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [favoritesByUser, setFavoritesByUser] = useLocalStorage<Record<string, string[]>>('perp.favoriteNavItems.v1', {})
  const favoriteKey = user ? String(user.id) : 'guest'
  const favorites = favoritesByUser[favoriteKey] ?? []
  const [guideOpen, setGuideOpen] = useState(false)
  const [palette, setPalette] = useState<{ open: boolean; scope: PaletteScope }>({ open: false, scope: 'all' })
  // Yeni kurulumda yönetici önce ilk kurulum sihirbazına yönlendirilir (diğer kullanıcılar etkilenmez).
  const { data: publicSettings } = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })
  const needsSetup = publicSettings?.setupCompleted === false && can(P.SettingsManage)
  useEffect(() => {
    if (needsSetup) navigate('/setup', { replace: true })
  }, [needsSetup, navigate])

  useHotkey('ctrl+k', () => setPalette({ open: true, scope: 'all' }))
  useHotkey('F1', () => can(P.PosUse) && navigate('/pos'))
  // POS ekranında F2/F3 sayfanın kendi ürün/müşteri alanlarına gider.
  useHotkey('F2', () => setPalette({ open: true, scope: 'product' }), !isPos)
  useHotkey('F3', () => setPalette({ open: true, scope: 'customer' }), !isPos)
  const toggleFavorite = (to: string) => setFavoritesByUser((all) => {
    const current = all[favoriteKey] ?? []
    return { ...all, [favoriteKey]: current.includes(to) ? current.filter((item) => item !== to) : [...current, to] }
  })

  return (
    <div className="min-h-svh bg-background">
      {/* Masaüstü / tablet kenar çubuğu */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex no-print',
          collapsed ? 'w-[68px]' : 'w-64',
        )}
      >
        <div className={cn('flex h-16 items-center border-b border-sidebar-border', collapsed ? 'justify-center' : 'px-4')}>
          <Link to="/" aria-label="Ana sayfa"><BrandMark collapsed={collapsed} /></Link>
        </div>
        {/* min-h-0: esnek sütunda kaydırma alanı içerik boyuna uzamasın, taşan menü kaydırılabilsin */}
        <ScrollArea className="min-h-0 flex-1">
          <SidebarNav collapsed={collapsed} favorites={favorites} onToggleFavorite={toggleFavorite} />
        </ScrollArea>
        {isDesktop && !isPos && (
          <button
            type="button"
            onClick={() => setCollapsedPref(!collapsedPref)}
            className="flex h-11 items-center justify-center gap-2 border-t border-sidebar-border text-xs text-sidebar-muted hover:text-sidebar-foreground"
          >
            {collapsed ? <ChevronsRight className="size-4" /> : <><ChevronsLeft className="size-4" /> Menüyü daralt</>}
          </button>
        )}
      </aside>

      {/* Mobil çekmece menü */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[82vw] max-w-80 border-none bg-sidebar p-0 text-sidebar-foreground">
          <SheetTitle className="sr-only">Menü</SheetTitle>
          <div className="flex h-16 items-center border-b border-sidebar-border px-4">
            <BrandMark />
          </div>
          <ScrollArea className="h-[calc(100svh-4rem)]">
            <SidebarNav onNavigate={() => setMobileOpen(false)} favorites={favorites} onToggleFavorite={toggleFavorite} />
          </ScrollArea>
        </SheetContent>
      </Sheet>

      <div className={cn('flex min-h-svh flex-col transition-[padding] duration-200', collapsed ? 'md:pl-[68px]' : 'md:pl-64')}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur sm:px-6 no-print">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setMobileOpen(true)} aria-label="Menüyü aç">
            <Menu />
          </Button>
          <button
            type="button"
            onClick={() => setPalette({ open: true, scope: 'all' })}
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border bg-card px-3 text-sm text-muted-foreground shadow-soft transition-colors hover:border-foreground/20 sm:max-w-md"
          >
            <Search className="size-4 shrink-0" />
            <span className="truncate">Ürün, barkod, müşteri, sipariş ara…</span>
            <kbd className="ml-auto hidden rounded border bg-muted px-1.5 text-[10px] font-medium sm:inline">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <Button variant="ghost" size="icon" aria-label="Sayfa rehberini aç" title="Sayfa rehberi" onClick={() => setGuideOpen(true)}><BookOpen /></Button>
            <QuickCreate />
            <AlertsButton />
            <UserMenu />
          </div>
        </header>

        <main className={cn('flex-1 px-4 py-6 sm:px-6 lg:px-8', isPos ? 'pb-6' : 'pb-24 md:pb-8')}>
          <Suspense fallback={<PageSkeleton />}>{children ?? <Outlet />}</Suspense>
        </main>
      </div>

      {!isPos && <MobileBottomNav onMenu={() => setMobileOpen(true)} />}
      <CommandPalette open={palette.open} scope={palette.scope} onOpenChange={(open) => setPalette((p) => ({ ...p, open }))} />
      <PageGuideDialog open={guideOpen} onOpenChange={setGuideOpen} />
    </div>
  )
}
