import { useQuery } from '@tanstack/react-query'
import { Copy, MessageCircle, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Field } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useLocalStorage } from '@/hooks'
import { isLocalAddress, phoneInstallLink } from '@/lib/pwa-install'
import { phoneAccessApi } from '@/services'

/**
 * Yöneticinin aracıya "telefona yükle" bağlantısını göndermesi. Masaüstü program 127.0.0.1'de çalıştığı için telefonun ulaşabileceği
 * güvenli adres (Tailscale / Cloudflare) bir kez girilir ve bu bilgisayarda hatırlanır. Adres sunucuya kaydedilmez.
 */
export function PhoneInstallShareDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const local = isLocalAddress()
  const [saved, setSaved] = useLocalStorage<string>('perp.phoneBaseUrl', '')
  // Kurulum telefon erişimini (Tailscale) ayarladıysa adres kendiliğinden gelir; elle girilmiş adres önceliklidir.
  const configured = useQuery({ queryKey: ['phone-access'], queryFn: phoneAccessApi.get, enabled: open && local, staleTime: 60_000 })
  const [typed, setDraft] = useState<string | null>(null)
  const draft = typed ?? (saved || configured.data?.url || '')
  const link = phoneInstallLink(local ? draft : window.location.origin) ?? ''
  const valid = link !== ''
  const message = `Altaylı Parfüme'yi telefonunuza yüklemek için bu bağlantıyı açın: ${link}`

  const copy = async () => {
    if (local) setSaved(draft.trim())
    try {
      await navigator.clipboard.writeText(link)
      toast.success('Bağlantı kopyalandı')
    } catch {
      toast.error('Kopyalanamadı; bağlantıyı seçip elle kopyalayın.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Smartphone className="size-5 text-gold" /> Telefona yükleme bağlantısı</DialogTitle>
          <DialogDescription>
            Aracı bu bağlantıyı telefonunda açar ve programı ana ekrana uygulama olarak ekler. APK ya da mağaza gerekmez.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {local && (
            <Field
              label="Dükkân bilgisayarının güvenli (https) adresi"
              hint="Ör. Tailscale adresi: https://bilgisayar-adi.tailnet-adi.ts.net · bu bilgisayarda hatırlanır"
              error={draft.trim() && !valid ? 'Adres https:// ile başlamalı (telefona yükleme yalnız güvenli adreste çalışır).' : undefined}
            >
              <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://" inputMode="url" autoFocus />
            </Field>
          )}

          {valid ? (
            <div className="space-y-2">
              <div className="text-sm font-medium">Gönderilecek bağlantı</div>
              <div className="rounded-lg border bg-muted/40 px-3 py-2.5 font-mono text-sm break-all select-all">{link}</div>
              <div className="flex flex-wrap gap-2">
                <Button size="lg" onClick={() => void copy()}><Copy /> Kopyala</Button>
                <Button size="lg" variant="outline" asChild>
                  <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" onClick={() => local && setSaved(draft.trim())}>
                    <MessageCircle /> WhatsApp ile gönder
                  </a>
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {local
                ? 'Telefon bu bilgisayarın 127.0.0.1 adresine bağlanamaz. Önce güvenli tüneli kurun (docs/UZAKTAN_ERISIM.md), sonra adresini buraya girin.'
                : 'Bu adres güvenli değil (http). Telefona yükleme için https ile başlayan bir adres gerekir.'}
            </p>
          )}

          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            <li>Aracının giriş hesabını aracı kartındaki “Mobil giriş” bölümünden açın; ilk girişte kendi şifresini belirler.</li>
            <li>Bağlantı yalnız tünele erişebilen cihazlarda açılır (Tailscale’de aracının telefonu aynı ağa eklenmiş olmalı).</li>
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}
