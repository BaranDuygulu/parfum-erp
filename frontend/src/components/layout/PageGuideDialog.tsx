import { ArrowRight, BookOpen } from 'lucide-react'
import { useNavigate } from 'react-router'
import { navDescriptions, visibleSections } from '@/components/layout/nav'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useAuth } from '@/lib/auth'

export function PageGuideDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { can } = useAuth()
  const navigate = useNavigate()
  const sections = visibleSections(can)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88svh] gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2"><BookOpen className="size-4 text-gold" /> Sayfa rehberi</DialogTitle>
          <DialogDescription>Menüdeki ekranların ne işe yaradığını görün. Bir sayfaya geçmek için adına dokunun.</DialogDescription>
        </DialogHeader>
        <ScrollArea className="max-h-[calc(88svh-6rem)]">
          <div className="space-y-5 p-5">
            {sections.map((section, i) => (
              <section key={section.title ?? i}>
                <h3 className="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{section.title ?? 'Genel'}</h3>
                <div className="grid gap-1 sm:grid-cols-2">
                  {section.items.flatMap((item) => item.pages.map((page) => (
                    <Button
                      key={page.to}
                      type="button"
                      variant="ghost"
                      className="h-auto min-h-16 justify-start gap-3 whitespace-normal px-3 py-2 text-left"
                      onClick={() => { onOpenChange(false); navigate(page.to) }}
                    >
                      <item.icon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{item.pages.length > 1 && page.label !== item.label ? `${item.label} › ${page.label}` : page.label}</span>
                        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{navDescriptions[page.to] ?? 'Bu bölümde ilgili kayıtları görüntüleyip yönetebilirsiniz.'}</span>
                      </span>
                      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" />
                    </Button>
                  )))}
                </div>
              </section>
            ))}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
