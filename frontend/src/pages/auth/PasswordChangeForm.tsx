import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'

export const passwordSchema = z
  .string()
  .min(8, 'Şifre en az 8 karakter olmalı.')
  .refine((p) => /[a-zA-ZçğıöşüÇĞİÖŞÜ]/.test(p) && /\d/.test(p), 'Şifre en az bir harf ve bir rakam içermeli.')

const schema = z
  .object({
    currentPassword: z.string().min(1, 'Mevcut şifre zorunludur.'),
    newPassword: passwordSchema,
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { message: 'Şifreler eşleşmiyor.', path: ['confirm'] })
  .refine((v) => v.newPassword !== v.currentPassword, { message: 'Yeni şifre mevcut şifreyle aynı olamaz.', path: ['newPassword'] })

type Values = z.infer<typeof schema>

export function PasswordChangeForm({ onDone }: { onDone?: () => void }) {
  const { changePassword } = useAuth()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } })
  const errors = form.formState.errors

  const submit = form.handleSubmit(async (v) => {
    try {
      await changePassword(v.currentPassword, v.newPassword)
      toast.success('Şifreniz değiştirildi.')
      form.reset()
      onDone?.()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  })

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Mevcut şifre" htmlFor="currentPassword" error={errors.currentPassword?.message}>
        <Input id="currentPassword" type="password" autoComplete="current-password" {...form.register('currentPassword')} />
      </Field>
      <Field label="Yeni şifre" htmlFor="newPassword" error={errors.newPassword?.message} hint="En az 8 karakter; harf ve rakam içermeli.">
        <Input id="newPassword" type="password" autoComplete="new-password" {...form.register('newPassword')} />
      </Field>
      <Field label="Yeni şifre (tekrar)" htmlFor="confirm" error={errors.confirm?.message}>
        <Input id="confirm" type="password" autoComplete="new-password" {...form.register('confirm')} />
      </Field>
      <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
        {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
        Şifreyi değiştir
      </Button>
    </form>
  )
}
