import { useMutation } from '@tanstack/react-query'
import { CheckCircle2, Loader2, Send } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Field } from '@/components/forms/fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { authApi } from '@/services'

/**
 * Şifremi unuttum: e-posta gönderilmez (programda e-posta sunucusu yok). Talep yöneticinin "Mobil ve senkronizasyon"
 * ekranına düşer; yönetici Kullanıcılar ekranından geçici şifre verir.
 */
export function ForgotPasswordDialog({ open, onOpenChange, defaultEmail }: { open: boolean; onOpenChange: (o: boolean) => void; defaultEmail?: string }) {
  const [email, setEmail] = useState('')
  const send = useMutation({ mutationFn: () => authApi.forgotPassword(email.trim()) })

  useEffect(() => {
    if (open) {
      setEmail(defaultEmail ?? '')
      send.reset()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Şifremi unuttum</DialogTitle>
          <DialogDescription>
            Talebiniz işletme yöneticisine iletilir. Yönetici size geçici bir şifre verir; ilk girişte yeni şifrenizi belirlersiniz.
          </DialogDescription>
        </DialogHeader>
        {send.isSuccess ? (
          <Alert><CheckCircle2 /><AlertDescription>{send.data?.message ?? 'Talebiniz alındı. Yöneticinizle iletişime geçin.'}</AlertDescription></Alert>
        ) : (
          <form id="forgot-form" onSubmit={(e) => { e.preventDefault(); if (valid) send.mutate() }} className="space-y-3">
            <Field label="E-posta" htmlFor="forgot-email">
              <Input id="forgot-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" autoComplete="username" />
            </Field>
            {send.isError && <Alert variant="destructive"><AlertDescription>{errorMessage(send.error)}</AlertDescription></Alert>}
          </form>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Kapat</Button>
          {!send.isSuccess && (
            <Button type="submit" form="forgot-form" disabled={!valid || send.isPending}>
              {send.isPending ? <Loader2 className="animate-spin" /> : <Send />} Talep gönder
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
