import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Eye, EyeOff, KeyRound, Loader2, Lock, MoreHorizontal, Pencil, Plus, ShieldCheck, Trash2, UserRound, Users, Wand2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { StatusBadge } from '@/components/data/badges'
import { DataTable, type DataColumn } from '@/components/data/DataTable'
import { FilterBar, MiniStat, PageHeader, SearchInput } from '@/components/data/layout-blocks'
import { useConfirm } from '@/components/forms/confirm'
import { Field, SelectField } from '@/components/forms/fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Switch } from '@/components/ui/switch'
import { usePageTitle } from '@/hooks'
import { useListParams } from '@/hooks/useListParams'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime, formatNumber, formatRelative, initials } from '@/lib/format'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { passwordSchema } from '@/pages/auth/PasswordChangeForm'
import { keys, usersApi } from '@/services'
import type { Role, User } from '@/types'
import { ADMIN_ROLE, generatePassword } from './settings-shared'

const normalize = (text: string) => text.toLocaleLowerCase('tr-TR')

/** Kullanıcı yönetimi: liste, ekle, düzenle, şifre sıfırla (kilidi de açar), sil. */
export default function UsersPage() {
  usePageTitle('Kullanıcılar')
  const { user: me } = useAuth()
  const confirm = useConfirm()
  const list = useListParams()
  const roleFilter = list.getNumber('roleId')
  const status = list.get('status')

  const users = useQuery({ queryKey: [keys.users], queryFn: usersApi.list })
  const roles = useQuery({ queryKey: [keys.roles], queryFn: usersApi.roles, staleTime: 60_000 })

  const [editing, setEditing] = useState<User | 'new' | null>(null)
  const [resetting, setResetting] = useState<User | null>(null)

  const remove = useMutation({
    mutationFn: (u: User) => usersApi.delete(u.id),
    onSuccess: async (_, u) => {
      toast.success(`${u.fullName} silindi.`)
      await invalidateBusinessData()
      await users.refetch()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const term = normalize(list.search.trim())
  const filtered = useMemo(
    () =>
      (users.data ?? []).filter((u) => {
        if (term && !normalize(`${u.fullName} ${u.email} ${u.phone ?? ''}`).includes(term)) return false
        if (roleFilter && !u.roleIds.includes(roleFilter)) return false
        if (status === 'active' && !u.isActive) return false
        if (status === 'inactive' && u.isActive) return false
        if (status === 'locked' && !u.isLocked) return false
        if (status === 'mustChange' && !u.mustChangePassword) return false
        return true
      }),
    [users.data, term, roleFilter, status],
  )

  const all = users.data ?? []
  const stats = {
    total: all.length,
    active: all.filter((u) => u.isActive).length,
    locked: all.filter((u) => u.isLocked).length,
    mustChange: all.filter((u) => u.mustChangePassword).length,
  }

  const askDelete = async (u: User) => {
    const ok = await confirm({
      title: `${u.fullName} silinsin mi?`,
      description: 'Kullanıcı sisteme giriş yapamaz ve açık oturumları kapatılır. Geçmiş kayıtlardaki adı korunur. Geçici olarak engellemek için silmek yerine pasife alabilirsiniz.',
      confirmText: 'Kullanıcıyı sil',
      destructive: true,
    })
    if (ok) remove.mutate(u)
  }

  const columns: DataColumn<User>[] = [
    {
      key: 'name',
      header: 'Kullanıcı',
      mobile: 'title',
      cell: (u) => (
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold', u.isActive ? 'bg-surface text-foreground ring-1 ring-border' : 'bg-muted text-muted-foreground')}>
            {initials(u.fullName) || <UserRound className="size-4" />}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 truncate font-medium">
              {u.fullName}
              {u.id === me?.id && <span className="text-xs font-normal text-muted-foreground">(siz)</span>}
            </div>
            <div className="truncate text-xs text-muted-foreground">{u.email}</div>
          </div>
        </div>
      ),
    },
    {
      key: 'roles',
      header: 'Roller',
      mobile: 'subtitle',
      cell: (u) => (
        <div className="flex flex-wrap gap-1">
          {u.roleNames.length ? u.roleNames.map((r) => <StatusBadge key={r} tone={r === roleDisplay(roles.data, ADMIN_ROLE) ? 'gold' : 'neutral'} dot={false}>{r}</StatusBadge>) : <span className="text-xs text-muted-foreground">Rol yok</span>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Durum',
      label: 'Durum',
      cell: (u) => (
        <div className="flex flex-wrap gap-1">
          {u.isActive ? <StatusBadge tone="success">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>}
          {u.isLocked && <StatusBadge tone="danger">Kilitli</StatusBadge>}
          {u.mustChangePassword && <StatusBadge tone="warning" dot={false}>Şifre değişimi bekliyor</StatusBadge>}
          {u.isSeedUser && <StatusBadge tone="info" dot={false}>Demo</StatusBadge>}
        </div>
      ),
    },
    {
      key: 'lastLogin',
      header: 'Son giriş',
      label: 'Son giriş',
      hideBelow: 'lg',
      cell: (u) =>
        u.lastLoginAt ? (
          <span className="text-sm whitespace-nowrap" title={formatDateTime(u.lastLoginAt)}>{formatRelative(u.lastLoginAt)}</span>
        ) : (
          <span className="text-sm text-muted-foreground">Hiç giriş yapmadı</span>
        ),
    },
    {
      key: 'actions',
      header: <span className="sr-only">İşlemler</span>,
      align: 'right',
      mobile: 'value',
      cell: (u) => (
        <div onClick={(e) => e.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`${u.fullName} için işlemler`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => setEditing(u)}>
                <Pencil /> Düzenle
              </DropdownMenuItem>
              {u.id !== me?.id && (
                <DropdownMenuItem onSelect={() => setResetting(u)}>
                  {u.isLocked ? <Lock /> : <KeyRound />} {u.isLocked ? 'Kilidi aç / şifre sıfırla' : 'Şifre sıfırla'}
                </DropdownMenuItem>
              )}
              {u.id !== me?.id && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onSelect={() => void askDelete(u)}>
                    <Trash2 /> Sil
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ]

  return (
    <div>
      <PageHeader
        title="Kullanıcılar"
        description="Sisteme giriş yapan kişiler ve rolleri. Yeni kullanıcılar geçici şifreyle açılır ve ilk girişte şifrelerini değiştirir."
        actions={
          <Button onClick={() => setEditing('new')}>
            <Plus /> Yeni kullanıcı
          </Button>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Toplam kullanıcı" value={users.isLoading ? '—' : formatNumber(stats.total)} />
        <MiniStat label="Aktif" value={users.isLoading ? '—' : formatNumber(stats.active)} tone="success" />
        <MiniStat label="Kilitli hesap" value={users.isLoading ? '—' : formatNumber(stats.locked)} tone={stats.locked > 0 ? 'danger' : undefined} />
        <MiniStat label="Şifre değişimi bekleyen" value={users.isLoading ? '—' : formatNumber(stats.mustChange)} />
      </div>

      <FilterBar>
        <SearchInput value={list.search} onChange={list.setSearch} placeholder="Ad, e-posta veya telefon…" />
        <SelectField
          className="sm:w-44"
          value={roleFilter ? String(roleFilter) : null}
          onChange={(v) => list.setFilter('roleId', v)}
          emptyLabel="Tüm roller"
          options={(roles.data ?? []).map((r) => ({ value: String(r.id), label: r.displayName }))}
        />
        <SelectField
          className="sm:w-52"
          value={status ?? null}
          onChange={(v) => list.setFilter('status', v)}
          emptyLabel="Tüm durumlar"
          options={[
            { value: 'active', label: 'Aktif' },
            { value: 'inactive', label: 'Pasif' },
            { value: 'locked', label: 'Kilitli' },
            { value: 'mustChange', label: 'Şifre değişimi bekleyen' },
          ]}
        />
      </FilterBar>

      <DataTable
        columns={columns}
        data={users.data ? filtered : undefined}
        getRowId={(u) => u.id}
        loading={users.isLoading}
        error={users.error}
        onRetry={() => void users.refetch()}
        onRowClick={(u) => setEditing(u)}
        rowClassName={(u) => (!u.isActive ? 'opacity-70' : undefined)}
        empty={{
          icon: Users,
          title: term || roleFilter || status ? 'Filtreye uyan kullanıcı yok.' : 'Henüz kullanıcı yok.',
          description: term || roleFilter || status ? 'Filtreleri temizleyip tekrar deneyin.' : undefined,
        }}
      />

      <UserDialog
        open={editing !== null}
        user={editing === 'new' ? null : editing}
        roles={roles.data ?? []}
        selfId={me?.id ?? null}
        onOpenChange={(open) => !open && setEditing(null)}
        onSaved={() => void users.refetch()}
      />
      <ResetPasswordDialog user={resetting} onOpenChange={(open) => !open && setResetting(null)} onDone={() => void users.refetch()} />
    </div>
  )
}

function roleDisplay(roles: Role[] | undefined, name: string) {
  return roles?.find((r) => r.name === name)?.displayName
}

// ---------------- Kullanıcı formu ----------------

const baseSchema = z.object({
  fullName: z.string().trim().min(1, 'Ad soyad zorunludur.').max(200, 'En fazla 200 karakter.'),
  email: z.string().trim().min(1, 'E-posta zorunludur.').email('Geçerli bir e-posta girin.'),
  phone: z.string().trim().max(30, 'En fazla 30 karakter.'),
  isActive: z.boolean(),
  roleIds: z.array(z.number()).min(1, 'En az bir rol seçin.'),
  password: z.string(),
})

type UserValues = z.infer<typeof baseSchema>

function UserDialog({ open, user, roles, selfId, onOpenChange, onSaved }: {
  open: boolean
  user: User | null
  roles: Role[]
  selfId: number | null
  onOpenChange: (open: boolean) => void
  onSaved: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        {open && <UserForm key={user?.id ?? 'new'} user={user} roles={roles} selfId={selfId} onClose={() => onOpenChange(false)} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  )
}

/** Diyalog her açılışta yeniden bağlanır; form varsayılanları doğrudan kayıttan gelir. */
function UserForm({ user, roles, selfId, onClose, onSaved }: {
  user: User | null
  roles: Role[]
  selfId: number | null
  onClose: () => void
  onSaved: () => void
}) {
  const isNew = user === null
  const isSelf = !!user && user.id === selfId
  const adminRole = roles.find((r) => r.name === ADMIN_ROLE)
  const selfIsAdmin = isSelf && !!adminRole && user.roleIds.includes(adminRole.id)
  const [showPassword, setShowPassword] = useState(false)

  const schema = useMemo(
    () =>
      baseSchema.superRefine((v, ctx) => {
        if (isNew) {
          const result = passwordSchema.safeParse(v.password)
          if (!result.success) ctx.addIssue({ code: 'custom', path: ['password'], message: result.error.issues[0]?.message ?? 'Geçersiz şifre.' })
        }
      }),
    [isNew],
  )
  const form = useForm<UserValues>({
    resolver: zodResolver(schema),
    defaultValues: user
      ? { fullName: user.fullName, email: user.email, phone: user.phone ?? '', isActive: user.isActive, roleIds: user.roleIds, password: '' }
      : { fullName: '', email: '', phone: '', isActive: true, roleIds: [], password: generatePassword() },
  })
  const errors = form.formState.errors

  const submit = form.handleSubmit(async (v) => {
    const input = {
      fullName: v.fullName.trim(),
      email: v.email.trim(),
      phone: v.phone.trim() || null,
      isActive: v.isActive,
      roleIds: v.roleIds,
      password: isNew ? v.password : null,
    }
    try {
      const saved = isNew ? await usersApi.create(input) : await usersApi.update(user.id, input)
      toast.success(isNew ? `${saved.fullName} eklendi.` : `${saved.fullName} güncellendi.`, {
        description: isNew ? 'Geçici şifreyi kullanıcıya güvenli bir yoldan iletin; ilk girişte değiştirmesi istenecek.' : undefined,
      })
      await invalidateBusinessData()
      onSaved()
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.errors) {
        for (const [key, messages] of Object.entries(e.errors)) {
          const field = key as keyof UserValues
          if (field in form.getValues()) form.setError(field, { message: messages[0] })
        }
      }
      toast.error(errorMessage(e))
    }
  })

  return (
    <>
        <DialogHeader>
          <DialogTitle>{isNew ? 'Yeni kullanıcı' : 'Kullanıcıyı düzenle'}</DialogTitle>
          <DialogDescription>
            {isNew ? 'Kullanıcı geçici şifreyle açılır; ilk girişte kendi şifresini belirlemek zorundadır.' : user.email}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          {user?.isSeedUser && (
            <Alert className="border-info/25 bg-info-soft">
              <AlertDescription className="text-info">Bu bir demo kullanıcısıdır. Demo girişlerinin çalışması için şifresini ve rollerini değiştirmemeniz önerilir.</AlertDescription>
            </Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Ad soyad" htmlFor="u-name" error={errors.fullName?.message} required className="sm:col-span-2">
              <Input id="u-name" autoComplete="off" {...form.register('fullName')} />
            </Field>
            <Field label="E-posta" htmlFor="u-email" error={errors.email?.message} required>
              <Input id="u-email" type="email" autoComplete="off" {...form.register('email')} />
            </Field>
            <Field label="Telefon" htmlFor="u-phone" error={errors.phone?.message}>
              <Input id="u-phone" type="tel" autoComplete="off" {...form.register('phone')} />
            </Field>
          </div>

          <Field label="Roller" error={errors.roleIds?.message} required hint="Birden fazla rol seçilebilir; yetkiler birleşir.">
            <Controller
              control={form.control}
              name="roleIds"
              render={({ field }) => (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {roles.map((r) => {
                    const checked = field.value.includes(r.id)
                    const locked = selfIsAdmin && r.id === adminRole?.id
                    return (
                      <label
                        key={r.id}
                        className={cn(
                          'flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors hover:bg-muted/50',
                          checked && 'border-foreground/25 bg-surface',
                          locked && 'cursor-not-allowed opacity-70',
                        )}
                        title={locked ? 'Kendi yönetici rolünüzü kaldıramazsınız.' : undefined}
                      >
                        <Checkbox
                          className="mt-0.5"
                          checked={checked}
                          disabled={locked}
                          onCheckedChange={(v) => field.onChange(v === true ? [...field.value, r.id] : field.value.filter((id) => id !== r.id))}
                        />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1 text-sm font-medium">
                            {r.displayName}
                            {r.name === ADMIN_ROLE && <ShieldCheck className="size-3.5 text-gold" />}
                          </span>
                          {r.description && <span className="line-clamp-2 text-xs text-muted-foreground">{r.description}</span>}
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
            />
          </Field>

          {isNew && (
            <Field
              label="Geçici şifre"
              htmlFor="u-password"
              error={errors.password?.message}
              required
              hint="En az 8 karakter; harf ve rakam içermeli. Kullanıcı ilk girişte değiştirecek."
            >
              <InputGroup>
                <InputGroupInput id="u-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" className="font-mono" {...form.register('password')} />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton size="icon-xs" onClick={() => setShowPassword((s) => !s)} aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}>
                    {showPassword ? <EyeOff /> : <Eye />}
                  </InputGroupButton>
                  <InputGroupButton
                    size="icon-xs"
                    onClick={() => {
                      form.setValue('password', generatePassword(), { shouldValidate: true })
                      setShowPassword(true)
                    }}
                    aria-label="Yeni şifre üret"
                    title="Yeni şifre üret"
                  >
                    <Wand2 />
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </Field>
          )}

          <Controller
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <label className={cn('flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5', isSelf && 'opacity-70')}>
                <span>
                  <span className="block text-sm font-medium">Hesap aktif</span>
                  <span className="block text-xs text-muted-foreground">
                    {isSelf ? 'Kendi hesabınızı pasife alamazsınız.' : 'Pasif kullanıcı giriş yapamaz; kayıtları korunur.'}
                  </span>
                </span>
                <Switch checked={field.value} onCheckedChange={field.onChange} disabled={isSelf} />
              </label>
            )}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
            <Button type="submit" disabled={form.formState.isSubmitting || (!isNew && !form.formState.isDirty)}>
              {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
              {isNew ? 'Kullanıcıyı ekle' : 'Kaydet'}
            </Button>
          </DialogFooter>
        </form>
    </>
  )
}

// ---------------- Şifre sıfırlama ----------------

const resetSchema = z.object({ password: passwordSchema })

function ResetPasswordDialog({ user, onOpenChange, onDone }: { user: User | null; onOpenChange: (open: boolean) => void; onDone: () => void }) {
  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
        {user && <ResetPasswordForm key={user.id} user={user} onClose={() => onOpenChange(false)} onDone={onDone} />}
      </DialogContent>
    </Dialog>
  )
}

function ResetPasswordForm({ user, onClose, onDone }: { user: User; onClose: () => void; onDone: () => void }) {
  const [show, setShow] = useState(true)
  const form = useForm<{ password: string }>({ resolver: zodResolver(resetSchema), defaultValues: { password: generatePassword() } })

  const submit = form.handleSubmit(async (v) => {
    try {
      await usersApi.resetPassword(user.id, v.password)
      toast.success(`${user.fullName} için geçici şifre belirlendi.`, {
        description: 'Kullanıcının açık oturumları kapatıldı; ilk girişte yeni şifre belirleyecek.',
      })
      await invalidateBusinessData()
      onDone()
      onClose()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>{user.isLocked ? 'Kilidi aç ve şifre sıfırla' : 'Şifre sıfırla'}</DialogTitle>
        <DialogDescription>{user.fullName} · {user.email}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <ul className="space-y-1 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
          <li>• Kullanıcı bu geçici şifreyle girer ve hemen yeni şifre belirlemek zorunda kalır.</li>
          <li>• Hatalı giriş kilidi varsa kaldırılır; açık oturumları kapatılır.</li>
          <li>• Şifreyi kullanıcıya güvenli bir yoldan (yüz yüze, telefon) iletin.</li>
        </ul>
        {user.isSeedUser && (
          <Alert className="border-warning/30 bg-warning-soft">
            <AlertDescription className="text-warning">Bu bir demo kullanıcısıdır; şifresi değişirse demo girişi çalışmaz.</AlertDescription>
          </Alert>
        )}
        <Field label="Geçici şifre" htmlFor="reset-password" error={form.formState.errors.password?.message} hint="En az 8 karakter; harf ve rakam içermeli.">
          <InputGroup>
            <InputGroupInput id="reset-password" type={show ? 'text' : 'password'} autoComplete="new-password" className="font-mono" {...form.register('password')} />
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" onClick={() => setShow((v) => !v)} aria-label={show ? 'Şifreyi gizle' : 'Şifreyi göster'}>
                {show ? <EyeOff /> : <Eye />}
              </InputGroupButton>
              <InputGroupButton size="icon-xs" onClick={() => form.setValue('password', generatePassword(), { shouldValidate: true })} aria-label="Yeni şifre üret" title="Yeni şifre üret">
                <Wand2 />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
            Şifreyi sıfırla
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
