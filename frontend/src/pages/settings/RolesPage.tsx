import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Check, EyeOff, Loader2, Minus, Pencil, Plus, Save, ShieldCheck, Trash2, Users, X } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { StatusBadge } from '@/components/data/badges'
import { PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { CardsSkeleton, EmptyState, ErrorState, TableSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Field, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { invalidateBusinessData, queryClient } from '@/lib/query'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { keys, usersApi } from '@/services'
import type { PermissionGroup, Role } from '@/types'
import { ADMIN_ROLE } from './settings-shared'

type Draft = Record<number, string[]>

/** Roller ve yetki matrisi. Backend rol yetkilerinin düzenlenmesine izin verir (Yönetici rolü azaltılamaz). */
export default function RolesPage() {
  usePageTitle('Roller ve yetkiler')
  const { user } = useAuth()
  const confirm = useConfirm()
  const roles = useQuery({ queryKey: [keys.roles], queryFn: usersApi.roles })
  const catalog = useQuery({ queryKey: [keys.roles, 'permissions'], queryFn: usersApi.permissions, staleTime: 30 * 60_000 })

  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [roleDialog, setRoleDialog] = useState<Role | 'new' | null>(null)
  const editing = draft !== null

  const changes = useMemo(() => {
    if (!draft || !roles.data) return []
    return roles.data
      .map((r) => {
        const next = new Set(draft[r.id] ?? r.permissions)
        const prev = new Set(r.permissions)
        const added = [...next].filter((p) => !prev.has(p))
        const removed = [...prev].filter((p) => !next.has(p))
        return { role: r, permissions: [...next], added, removed }
      })
      .filter((c) => c.added.length > 0 || c.removed.length > 0)
  }, [draft, roles.data])

  const permissionsOf = (role: Role) => (draft ? draft[role.id] ?? role.permissions : role.permissions)

  const toggle = (role: Role, code: string, on: boolean) =>
    setDraft((d) => {
      const current = d?.[role.id] ?? role.permissions
      const next = on ? [...new Set([...current, code])] : current.filter((p) => p !== code)
      return { ...(d ?? {}), [role.id]: next }
    })

  const save = async () => {
    if (changes.length === 0) return
    const names = changes.map((c) => `${c.role.displayName} (+${c.added.length} / −${c.removed.length})`).join(', ')
    const ok = await confirm({
      title: 'Yetki değişiklikleri kaydedilsin mi?',
      description: `${names}. Değişiklik, kullanıcıların bir sonraki oturum yenilemesinde geçerli olur.`,
      confirmText: 'Kaydet',
    })
    if (!ok) return
    setSaving(true)
    let saved = 0
    try {
      for (const c of changes) {
        await usersApi.updateRole(c.role.id, { displayName: c.role.displayName, description: c.role.description, permissions: c.permissions })
        saved++
      }
      toast.success(`${saved} rolün yetkileri güncellendi.`)
      setDraft(null)
    } catch (e) {
      toast.error(saved > 0 ? `${saved} rol kaydedildi, sonraki rolde hata: ${errorMessage(e)}` : errorMessage(e))
    } finally {
      setSaving(false)
      await queryClient.invalidateQueries({ queryKey: [keys.roles] })
      await invalidateBusinessData()
    }
  }

  const removeRole = async (role: Role) => {
    const ok = await confirm({
      title: `"${role.displayName}" rolü silinsin mi?`,
      description: 'Bu işlem geri alınamaz.',
      confirmText: 'Rolü sil',
      destructive: true,
    })
    if (!ok) return
    try {
      await usersApi.deleteRole(role.id)
      toast.success(`${role.displayName} rolü silindi.`)
      await queryClient.invalidateQueries({ queryKey: [keys.roles] })
      await invalidateBusinessData()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  }

  const loading = roles.isLoading || catalog.isLoading
  const error = roles.error ?? catalog.error
  const myRoleNames = new Set(user?.roles ?? [])

  return (
    <div className="space-y-4">
      <PageHeader
        title="Roller ve yetkiler"
        description="Her rolün hangi ekran ve işlemlere erişebildiği. Bir kullanıcının birden fazla rolü varsa yetkileri birleşir."
        actions={
          editing ? (
            <>
              <Button variant="outline" onClick={() => setDraft(null)} disabled={saving}>
                <X /> Vazgeç
              </Button>
              <Button onClick={() => void save()} disabled={saving || changes.length === 0}>
                {saving ? <Loader2 className="animate-spin" /> : <Save />} Kaydet{changes.length > 0 && ` (${changes.length})`}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setRoleDialog('new')} disabled={!roles.data}>
                <Plus /> Yeni rol
              </Button>
              <Button onClick={() => setDraft({})} disabled={!roles.data || !catalog.data}>
                <Pencil /> Yetkileri düzenle
              </Button>
            </>
          )
        }
      />

      {loading ? (
        <>
          <CardsSkeleton count={5} className="xl:grid-cols-5" />
          <SectionCard flush>
            <TableSkeleton rows={10} columns={6} />
          </SectionCard>
        </>
      ) : error || !roles.data || !catalog.data ? (
        <SectionCard>
          <ErrorState
            message={errorMessage(error)}
            onRetry={() => {
              void roles.refetch()
              void catalog.refetch()
            }}
          />
        </SectionCard>
      ) : roles.data.length === 0 ? (
        <SectionCard>
          <EmptyState title="Tanımlı rol bulunmuyor." />
        </SectionCard>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {roles.data.map((r) => (
              <RoleCard
                key={r.id}
                role={r}
                permissionCount={permissionsOf(r).length}
                total={catalog.data.reduce((s, g) => s + g.permissions.length, 0)}
                seesCosts={permissionsOf(r).includes(P.CostsView)}
                mine={myRoleNames.has(r.name)}
                onEdit={!r.isSystem && !editing ? () => setRoleDialog(r) : undefined}
                onDelete={!r.isSystem && !editing ? () => void removeRole(r) : undefined}
              />
            ))}
          </div>

          <PermissionMatrix
            roles={roles.data}
            groups={catalog.data}
            editing={editing}
            permissionsOf={permissionsOf}
            onToggle={toggle}
            changedRoleIds={new Set(changes.map((c) => c.role.id))}
          />

          <p className="text-xs text-muted-foreground">
            Yönetici rolü tüm yetkilere sahiptir ve azaltılamaz. Yetki değişiklikleri kullanıcıların bir sonraki oturum yenilemesinde geçerli
            olur. Maliyet görme yetkisi olmayan roller için sistem maliyet, kâr ve marj bilgilerini sunucu tarafında gizler.
          </p>
        </>
      )}

      <RoleDialog
        state={roleDialog}
        roles={roles.data ?? []}
        onOpenChange={(open) => !open && setRoleDialog(null)}
      />
    </div>
  )
}

function RoleCard({ role, permissionCount, total, seesCosts, mine, onEdit, onDelete }: {
  role: Role
  permissionCount: number
  total: number
  seesCosts: boolean
  mine: boolean
  onEdit?: () => void
  onDelete?: () => void
}) {
  const isAdmin = role.name === ADMIN_ROLE
  return (
    <div className={cn('flex flex-col rounded-xl border bg-card p-4 shadow-soft', isAdmin && 'relative before:absolute before:inset-x-4 before:top-0 before:h-0.5 before:rounded-full before:bg-gold')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 font-semibold">
            <span className="truncate">{role.displayName}</span>
            {isAdmin && <ShieldCheck className="size-4 shrink-0 text-gold" />}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            <StatusBadge tone={role.isSystem ? 'neutral' : 'info'} dot={false}>{role.isSystem ? 'Sistem rolü' : 'Özel rol'}</StatusBadge>
            {mine && <StatusBadge tone="muted" dot={false}>Sizin rolünüz</StatusBadge>}
          </div>
        </div>
        {(onEdit || onDelete) && (
          <div className="flex shrink-0 gap-0.5">
            {onEdit && (
              <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={`${role.displayName} rolünü düzenle`}>
                <Pencil />
              </Button>
            )}
            {onDelete && (
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={onDelete}
                disabled={role.userCount > 0}
                title={role.userCount > 0 ? 'Bu role atanmış kullanıcılar var; önce kullanıcıların rolünü değiştirin.' : 'Rolü sil'}
                aria-label={`${role.displayName} rolünü sil`}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        )}
      </div>
      {role.description && <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{role.description}</p>}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 text-xs">
        <span className="inline-flex items-center gap-1 text-muted-foreground tabular">
          <Users className="size-3.5" /> {role.userCount} kullanıcı · {permissionCount}/{total} yetki
        </span>
        {!seesCosts && (
          <span className="inline-flex items-center gap-1 font-medium text-warning">
            <EyeOff className="size-3.5" /> Maliyet gizli
          </span>
        )}
      </div>
    </div>
  )
}

function PermissionMatrix({ roles, groups, editing, permissionsOf, onToggle, changedRoleIds }: {
  roles: Role[]
  groups: PermissionGroup[]
  editing: boolean
  permissionsOf: (role: Role) => string[]
  onToggle: (role: Role, code: string, on: boolean) => void
  changedRoleIds: Set<number>
}) {
  const sets = new Map(roles.map((r) => [r.id, new Set(permissionsOf(r))]))
  return (
    <SectionCard
      title="Yetki matrisi"
      description={editing ? 'Düzenleme modu: kutucukları işaretleyip Kaydet ile onaylayın.' : 'Salt okunur görünüm. Değiştirmek için "Yetkileri düzenle".'}
      flush
    >
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-surface/70">
            <tr className="border-b">
              <th scope="col" className="sticky left-0 z-[2] h-12 min-w-[13rem] bg-surface px-4 text-left text-xs font-medium text-muted-foreground">
                Yetki
              </th>
              {roles.map((r) => (
                <th key={r.id} scope="col" className={cn('min-w-[5.5rem] px-2 text-center text-xs font-medium', changedRoleIds.has(r.id) && 'text-gold')}>
                  <div className="truncate text-foreground">{r.displayName}</div>
                  <div className="font-normal text-muted-foreground tabular">{permissionsOf(r).length}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <Fragment key={g.group}>
                <tr className="border-b bg-muted/40">
                  <th colSpan={roles.length + 1} scope="colgroup" className="sticky left-0 px-4 py-1.5 text-left text-[11px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                    {g.group}
                  </th>
                </tr>
                {g.permissions.map((p) => {
                  const isCost = p.code === P.CostsView
                  return (
                    <tr key={p.code} className={cn('border-b last:border-0 hover:bg-muted/40', isCost && 'bg-gold-soft/40 hover:bg-gold-soft/60')}>
                      <th scope="row" className={cn('sticky left-0 z-[1] px-4 py-2 text-left font-normal', isCost ? 'bg-gold-soft' : 'bg-card')}>
                        <div className="flex items-center gap-1.5 text-sm">
                          {isCost && <EyeOff className="size-3.5 shrink-0 text-gold" />}
                          <span className={cn(isCost && 'font-medium')}>{p.description}</span>
                        </div>
                        {isCost && <div className="mt-0.5 text-[11px] text-muted-foreground">Yoksa maliyet, kâr ve marj hiçbir ekranda görünmez.</div>}
                      </th>
                      {roles.map((r) => {
                        const has = sets.get(r.id)?.has(p.code) ?? false
                        const isAdmin = r.name === ADMIN_ROLE
                        return (
                          <td key={r.id} className="px-2 py-2 text-center">
                            {editing ? (
                              <Checkbox
                                checked={has}
                                disabled={isAdmin}
                                onCheckedChange={(v) => onToggle(r, p.code, v === true)}
                                aria-label={`${r.displayName}: ${p.description}`}
                                className="mx-auto"
                                title={isAdmin ? 'Yönetici rolünün yetkileri azaltılamaz.' : undefined}
                              />
                            ) : has ? (
                              <Check className="mx-auto size-4 text-success" aria-label="Var" />
                            ) : isCost ? (
                              <span className="text-[11px] font-medium text-warning">Gizli</span>
                            ) : (
                              <Minus className="mx-auto size-3.5 text-muted-foreground/40" aria-label="Yok" />
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </SectionCard>
  )
}

// ---------------- Rol oluştur / düzenle ----------------

const roleSchema = z.object({
  displayName: z.string().trim().min(1, 'Rol adı zorunludur.').max(100, 'En fazla 100 karakter.'),
  description: z.string().trim().max(500, 'En fazla 500 karakter.'),
  copyFrom: z.string().nullable(),
})
type RoleValues = z.infer<typeof roleSchema>

function RoleDialog({ state, roles, onOpenChange }: { state: Role | 'new' | null; roles: Role[]; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={state !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
        {state !== null && (
          <RoleForm key={state === 'new' ? 'new' : state.id} role={state === 'new' ? null : state} roles={roles} onClose={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RoleForm({ role, roles, onClose }: { role: Role | null; roles: Role[]; onClose: () => void }) {
  const form = useForm<RoleValues>({
    resolver: zodResolver(roleSchema),
    defaultValues: { displayName: role?.displayName ?? '', description: role?.description ?? '', copyFrom: null },
  })
  const errors = form.formState.errors
  const copyFrom = useWatch({ control: form.control, name: 'copyFrom' })

  const submit = form.handleSubmit(async (v) => {
    const source = roles.find((r) => String(r.id) === v.copyFrom)
    try {
      const saved = role
        ? await usersApi.updateRole(role.id, { displayName: v.displayName.trim(), description: v.description.trim() || null, permissions: role.permissions })
        : await usersApi.createRole({ displayName: v.displayName.trim(), description: v.description.trim() || null, permissions: source?.permissions ?? [] })
      toast.success(role ? 'Rol güncellendi.' : `${saved.displayName} rolü oluşturuldu.`, {
        description: role ? undefined : 'Yetkilerini "Yetkileri düzenle" ile matristen belirleyebilirsiniz.',
      })
      await queryClient.invalidateQueries({ queryKey: [keys.roles] })
      await invalidateBusinessData()
      onClose()
    } catch (e) {
      toast.error(errorMessage(e))
    }
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>{role ? 'Rolü düzenle' : 'Yeni rol'}</DialogTitle>
        <DialogDescription>{role ? 'Rolün adı ve açıklaması. Yetkiler matristen düzenlenir.' : 'Özel bir rol tanımlayın; isterseniz mevcut bir rolün yetkilerini kopyalayın.'}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Rol adı" htmlFor="role-name" error={errors.displayName?.message} required>
          <Input id="role-name" placeholder="Örn. Mağaza sorumlusu" {...form.register('displayName')} />
        </Field>
        <Field label="Açıklama" htmlFor="role-desc" error={errors.description?.message}>
          <Textarea id="role-desc" rows={2} className="min-h-16" {...form.register('description')} />
        </Field>
        {!role && (
          <Field label="Yetkileri kopyala" hint={copyFrom ? `${roles.find((r) => String(r.id) === copyFrom)?.permissions.length ?? 0} yetki kopyalanacak.` : 'Boş bırakılırsa rol yetkisiz oluşturulur.'}>
            <SelectField
              value={copyFrom}
              onChange={(v) => form.setValue('copyFrom', v)}
              emptyLabel="Kopyalama (boş rol)"
              options={roles.map((r) => ({ value: String(r.id), label: r.displayName }))}
            />
          </Field>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Vazgeç</Button>
          <Button type="submit" disabled={form.formState.isSubmitting || (!!role && !form.formState.isDirty)}>
            {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
            {role ? 'Kaydet' : 'Rolü oluştur'}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
