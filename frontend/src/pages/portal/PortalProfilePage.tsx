import { LogOut } from 'lucide-react'
import { useNavigate } from 'react-router'
import { ConnectionCard } from '@/components/mobile/ConnectionCard'
import { AppUpdateNotice } from '@/components/mobile/AppUpdateNotice'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'
import { useAuth } from '@/lib/auth'
import { PasswordChangeForm } from '@/pages/auth/PasswordChangeForm'
import { useOutbox } from './outbox'

/** Aracı: hesabım, şifre değiştirme, bağlantı / eşitleme durumu ve çıkış. */
export default function PortalProfilePage() {
  usePageTitle('Aracı · Hesabım')
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { items, lastSyncAt } = useOutbox()

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Hesabım</h1>
        <p className="text-sm text-muted-foreground">{user?.fullName} · {user?.email}</p>
      </div>
      <AppUpdateNotice />
      <ConnectionCard lastSyncAt={lastSyncAt} pending={items.length} />
      <div className="rounded-xl border bg-card p-4 shadow-soft">
        <div className="mb-1 text-sm font-semibold">Şifre değiştir</div>
        <p className="mb-3 text-xs text-muted-foreground">Değişiklikten sonra diğer cihazlardaki oturumlarınız kapanır.</p>
        <PasswordChangeForm />
      </div>
      <Button
        variant="outline"
        size="lg"
        className="h-12 w-full"
        onClick={async () => {
          if (items.length > 0 && !window.confirm(`${items.length} kayıt henüz gönderilmedi. Çıkış yapsanız da telefonda kalır ve aynı hesapla tekrar girince gönderilir. Çıkılsın mı?`)) return
          await logout()
          navigate('/login', { replace: true })
        }}
      >
        <LogOut /> Çıkış yap
      </Button>
    </div>
  )
}
