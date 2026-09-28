import { KeyRound } from 'lucide-react'
import { PasswordChangeForm } from '@/pages/auth/PasswordChangeForm'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth'

/** İlk girişte veya yönetici sıfırlamasından sonra şifre değiştirmeden devam edilemez. */
export default function ForcePasswordChange() {
  const { user, logout } = useAuth()
  return (
    <div className="flex min-h-svh items-center justify-center bg-background px-5">
      <div className="w-full max-w-md rounded-2xl border bg-card p-7 shadow-lift">
        <div className="mb-5 flex size-11 items-center justify-center rounded-xl bg-gold-soft text-gold">
          <KeyRound className="size-5" />
        </div>
        <h1 className="text-xl font-semibold">Şifrenizi değiştirin</h1>
        <p className="mt-1 mb-6 text-sm text-muted-foreground">
          {user?.fullName}, güvenliğiniz için devam etmeden önce yeni bir şifre belirlemeniz gerekiyor.
        </p>
        <PasswordChangeForm />
        <Button variant="ghost" className="mt-3 w-full" onClick={() => void logout()}>
          Çıkış yap
        </Button>
      </div>
    </div>
  )
}
