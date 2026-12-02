import { useQuery } from '@tanstack/react-query'
import { Building2, FlaskConical, Layers, Loader2, Package, Receipt, ClipboardList, Truck, User } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { allNavItems } from '@/components/layout/nav'
import { Badge } from '@/components/ui/badge'
import {
  Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut,
} from '@/components/ui/command'
import { useDebounce } from '@/hooks'
import { useAuth } from '@/lib/auth'
import { keys, searchApi } from '@/services'

const typeIcons: Record<string, typeof Package> = {
  product: Package, customer: User, order: ClipboardList, sale: Receipt, supplier: Truck, material: FlaskConical, batch: Layers,
}

export type PaletteScope = 'all' | 'product' | 'customer'

const scopePlaceholder: Record<PaletteScope, string> = {
  all: 'Ürün, barkod, SKU, müşteri, sipariş, satış, tedarikçi, hammadde veya sayfa ara…',
  product: 'Ürün adı, SKU veya barkod…',
  customer: 'Müşteri adı, firma, telefon…',
}

/** Ctrl+K global arama. Sonuçlar kategorilere ayrılır; sayfalara da hızlı geçiş sağlar. */
export function CommandPalette({ open, onOpenChange, scope }: { open: boolean; onOpenChange: (open: boolean) => void; scope: PaletteScope }) {
  const navigate = useNavigate()
  const { can } = useAuth()
  const [text, setText] = useState('')
  const debounced = useDebounce(text.trim(), 250)

  // Kapanınca arama metni temizlenir (bir sonraki açılış boş başlar).
  const handleOpenChange = (next: boolean) => {
    if (!next) setText('')
    onOpenChange(next)
  }

  const { data, isFetching } = useQuery({
    queryKey: [keys.search, debounced],
    queryFn: ({ signal }) => searchApi.search(debounced, signal),
    enabled: open && debounced.length >= 2,
    staleTime: 15_000,
  })

  const groups = (data ?? []).filter((g) => scope === 'all' || g.type === scope)
  const pages = scope === 'all'
    ? allNavItems.filter((i) => (!i.permissions || can(...i.permissions)) &&
        (!debounced || `${i.fullLabel} ${i.keywords ?? ''}`.toLocaleLowerCase('tr-TR').includes(debounced.toLocaleLowerCase('tr-TR'))))
    : []

  const go = (url: string) => {
    handleOpenChange(false)
    navigate(url)
  }

  return (
    <CommandDialog open={open} onOpenChange={handleOpenChange} title="Global arama" description="Kayıt veya sayfa arayın" className="sm:max-w-2xl">
      <Command shouldFilter={false}>
      <CommandInput value={text} onValueChange={setText} placeholder={scopePlaceholder[scope]} />
      <CommandList className="max-h-[min(70vh,480px)]">
        {isFetching && debounced.length >= 2 && (
          <div className="flex items-center gap-2 px-4 py-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Aranıyor…
          </div>
        )}
        {debounced.length >= 2 && !isFetching && groups.length === 0 && pages.length === 0 && <CommandEmpty>Sonuç bulunamadı.</CommandEmpty>}
        {debounced.length < 2 && scope !== 'all' && (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">Aramak için en az 2 karakter yazın.</div>
        )}

        {groups.map((group) => {
          const Icon = typeIcons[group.type] ?? Building2
          return (
            <CommandGroup key={group.type} heading={group.label}>
              {group.hits.map((hit) => (
                <CommandItem key={`${hit.type}-${hit.id}-${hit.title}`} value={`${hit.type}-${hit.id}-${hit.title}`} onSelect={() => go(hit.url)}>
                  <Icon className="text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{hit.title}</div>
                    {hit.subtitle && <div className="truncate text-xs text-muted-foreground">{hit.subtitle}</div>}
                  </div>
                  {hit.badge && <Badge variant="secondary" className="ml-2 tabular">{hit.badge}</Badge>}
                </CommandItem>
              ))}
            </CommandGroup>
          )
        })}

        {pages.length > 0 && (
          <>
            {groups.length > 0 && <CommandSeparator />}
            <CommandGroup heading="Sayfalar">
              {pages.slice(0, debounced ? 8 : 12).map((item) => (
                <CommandItem key={item.to} value={`page-${item.to}`} onSelect={() => go(item.to)}>
                  <item.icon className="text-muted-foreground" />
                  {item.fullLabel}
                  {item.shortcut && <CommandShortcut>{item.shortcut}</CommandShortcut>}
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
      <div className="flex items-center gap-3 border-t px-3 py-2 text-[11px] text-muted-foreground">
        <span><kbd className="rounded border px-1">↑↓</kbd> gezin</span>
        <span><kbd className="rounded border px-1">Enter</kbd> aç</span>
        <span><kbd className="rounded border px-1">Esc</kbd> kapat</span>
        <span className="ml-auto hidden sm:inline"><kbd className="rounded border px-1">F2</kbd> ürün · <kbd className="rounded border px-1">F3</kbd> müşteri</span>
      </div>
      </Command>
    </CommandDialog>
  )
}
