import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useEffect } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { DatePicker, Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ApiError, errorMessage } from '@/lib/api'
import { formatMoney, toIsoDate } from '@/lib/format'
import { cashAccountTypeLabels } from '@/lib/labels'
import { invalidateBusinessData } from '@/lib/query'
import { cashApi } from '@/services'
import type { CashAccount, CashAccountType } from '@/types'

/** Sunucunun alan bazlı doğrulama hatalarını forma yazar; yazılamayanlar için toast gösterir. */
function applyServerErrors(e: unknown, setError: (name: never, error: { message: string }) => void, fields: string[]) {
  if (e instanceof ApiError && e.errors) {
    let applied = false
    for (const [key, messages] of Object.entries(e.errors)) {
      if (fields.includes(key) && messages[0]) {
        setError(key as never, { message: messages[0] })
        applied = true
      }
    }
    if (applied) return
  }
  toast.error(errorMessage(e))
}

const accountOptions = (accounts: CashAccount[]) =>
  accounts.filter((a) => a.isActive).map((a) => ({ value: String(a.id), label: `${a.name} · ${formatMoney(a.balance, { whole: true })}` }))

// ---------------- Gelir / gider fişi ----------------

const entrySchema = z
  .object({
    cashAccountId: z.number().nullable(),
    isIncome: z.boolean(),
    expenseCategory: z.string().nullable(),
    amount: z.number().nullable(),
    date: z.string().nullable(),
    description: z.string().trim().min(1, 'Açıklama zorunludur.').max(500, 'Açıklama en fazla 500 karakter olabilir.'),
  })
  .superRefine((v, ctx) => {
    if (!v.cashAccountId) ctx.addIssue({ code: 'custom', path: ['cashAccountId'], message: 'Hesap seçin.' })
    if (!v.amount || v.amount <= 0) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Tutar sıfırdan büyük olmalı.' })
    if (!v.isIncome && !v.expenseCategory) ctx.addIssue({ code: 'custom', path: ['expenseCategory'], message: 'Gider türü seçin.' })
    if (v.date && v.date > toIsoDate(new Date())) ctx.addIssue({ code: 'custom', path: ['date'], message: 'İleri tarihli fiş girilemez.' })
  })
type EntryValues = z.infer<typeof entrySchema>

export function CashEntryDialog({ open, onOpenChange, accounts, expenseCategories, defaultAccountId }: {
  open: boolean; onOpenChange: (open: boolean) => void; accounts: CashAccount[]; expenseCategories: string[]; defaultAccountId?: number
}) {
  const form = useForm<EntryValues>({
    resolver: zodResolver(entrySchema),
    defaultValues: { cashAccountId: null, isIncome: false, expenseCategory: null, amount: null, date: null, description: '' },
  })
  const errors = form.formState.errors
  const isIncome = useWatch({ control: form.control, name: 'isIncome' })

  useEffect(() => {
    if (open) {
      form.reset({ cashAccountId: defaultAccountId ?? null, isIncome: false, expenseCategory: null, amount: null, date: null, description: '' })
    }
  }, [open, defaultAccountId, form])

  const mutation = useMutation({
    mutationFn: (v: EntryValues) =>
      cashApi.addEntry({
        cashAccountId: v.cashAccountId!,
        isIncome: v.isIncome,
        amount: v.amount!,
        expenseCategory: v.isIncome ? null : v.expenseCategory,
        description: v.description.trim(),
        date: v.date,
      }),
    onSuccess: async (tx) => {
      toast.success(`${tx.documentNo ?? 'Fiş'} kaydedildi: ${formatMoney(Math.abs(tx.amount))}`, {
        description: `${tx.cashAccountName} güncel bakiye: ${formatMoney(tx.balanceAfter)}`,
      })
      await invalidateBusinessData()
      onOpenChange(false)
    },
    onError: (e) => applyServerErrors(e, form.setError as never, ['cashAccountId', 'amount', 'expenseCategory', 'description', 'date']),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Gelir / gider kaydı</DialogTitle>
          <DialogDescription>Kira, fatura, personel gibi giderler ya da satış dışı gelirler için kasa fişi. Kayıt silinmez; hatalıysa ters kayıtla geri alınır.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => mutation.mutate(v))}>
          <Controller
            control={form.control}
            name="isIncome"
            render={({ field }) => (
              <ToggleGroup
                type="single"
                variant="outline"
                value={field.value ? 'in' : 'out'}
                onValueChange={(v) => v && field.onChange(v === 'in')}
                className="w-full"
              >
                <ToggleGroupItem value="out" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Gider (çıkış)</ToggleGroupItem>
                <ToggleGroupItem value="in" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Gelir (giriş)</ToggleGroupItem>
              </ToggleGroup>
            )}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Hesap" required error={errors.cashAccountId?.message}>
              <Controller
                control={form.control}
                name="cashAccountId"
                render={({ field }) => (
                  <SelectField
                    value={field.value ? String(field.value) : null}
                    onChange={(v) => field.onChange(v ? Number(v) : null)}
                    placeholder="Hesap seçin"
                    options={accountOptions(accounts)}
                  />
                )}
              />
            </Field>
            {!isIncome ? (
              <Field label="Gider türü" required error={errors.expenseCategory?.message}>
                <Controller
                  control={form.control}
                  name="expenseCategory"
                  render={({ field }) => (
                    <SelectField value={field.value} onChange={field.onChange} placeholder="Seçin" options={expenseCategories.map((c) => ({ value: c, label: c }))} />
                  )}
                />
              </Field>
            ) : (
              <div className="hidden sm:block" />
            )}
            <Field label="Tutar" required error={errors.amount?.message}>
              <Controller
                control={form.control}
                name="amount"
                render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} prefix="₺" min={0} invalid={!!errors.amount} />}
              />
            </Field>
            <Field label="Tarih" hint="Boşsa bugün" error={errors.date?.message}>
              <Controller control={form.control} name="date" render={({ field }) => <DatePicker value={field.value} onChange={field.onChange} clearable />} />
            </Field>
          </div>
          <Field label="Açıklama" required htmlFor="entry-description" error={errors.description?.message}>
            <Input id="entry-description" placeholder={isIncome ? 'Örn. Hurda satışı' : 'Örn. Eylül dükkân kirası'} maxLength={500} {...form.register('description')} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="animate-spin" />}
              Kaydet
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------- Virman ----------------

const transferSchema = z
  .object({
    fromAccountId: z.number().nullable(),
    toAccountId: z.number().nullable(),
    amount: z.number().nullable(),
    description: z.string().max(500, 'Açıklama en fazla 500 karakter olabilir.'),
  })
  .superRefine((v, ctx) => {
    if (!v.fromAccountId) ctx.addIssue({ code: 'custom', path: ['fromAccountId'], message: 'Kaynak hesabı seçin.' })
    if (!v.toAccountId) ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Hedef hesabı seçin.' })
    if (v.fromAccountId && v.fromAccountId === v.toAccountId) ctx.addIssue({ code: 'custom', path: ['toAccountId'], message: 'Kaynak ve hedef hesap aynı olamaz.' })
    if (!v.amount || v.amount <= 0) ctx.addIssue({ code: 'custom', path: ['amount'], message: 'Tutar sıfırdan büyük olmalı.' })
  })
type TransferValues = z.infer<typeof transferSchema>

export function CashTransferDialog({ open, onOpenChange, accounts }: { open: boolean; onOpenChange: (open: boolean) => void; accounts: CashAccount[] }) {
  const form = useForm<TransferValues>({
    resolver: zodResolver(transferSchema),
    defaultValues: { fromAccountId: null, toAccountId: null, amount: null, description: '' },
  })
  const errors = form.formState.errors
  const fromId = useWatch({ control: form.control, name: 'fromAccountId' })
  const from = accounts.find((a) => a.id === fromId)

  useEffect(() => {
    if (open) form.reset({ fromAccountId: null, toAccountId: null, amount: null, description: '' })
  }, [open, form])

  const mutation = useMutation({
    mutationFn: (v: TransferValues) =>
      cashApi.transfer({ fromAccountId: v.fromAccountId!, toAccountId: v.toAccountId!, amount: v.amount!, description: v.description.trim() || null }),
    onSuccess: async (txs) => {
      toast.success(`Virman kaydedildi${txs[0]?.documentNo ? `: ${txs[0].documentNo}` : ''}`, {
        description: txs.map((t) => `${t.cashAccountName}: ${formatMoney(t.balanceAfter)}`).join(' · '),
      })
      await invalidateBusinessData()
      onOpenChange(false)
    },
    onError: (e) => applyServerErrors(e, form.setError as never, ['fromAccountId', 'toAccountId', 'amount', 'description']),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Hesaplar arası virman</DialogTitle>
          <DialogDescription>Örn. kasadaki nakdi bankaya yatırma. Kaynak hesaptan çıkış, hedef hesaba giriş olarak aynı belge numarasıyla işlenir.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => mutation.mutate(v))}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Kaynak hesap" required error={errors.fromAccountId?.message} hint={from ? `Bakiye: ${formatMoney(from.balance)}` : undefined}>
              <Controller
                control={form.control}
                name="fromAccountId"
                render={({ field }) => (
                  <SelectField value={field.value ? String(field.value) : null} onChange={(v) => field.onChange(v ? Number(v) : null)} placeholder="Hesap seçin" options={accountOptions(accounts)} />
                )}
              />
            </Field>
            <Field label="Hedef hesap" required error={errors.toAccountId?.message}>
              <Controller
                control={form.control}
                name="toAccountId"
                render={({ field }) => (
                  <SelectField
                    value={field.value ? String(field.value) : null}
                    onChange={(v) => field.onChange(v ? Number(v) : null)}
                    placeholder="Hesap seçin"
                    options={accountOptions(accounts.filter((a) => a.id !== fromId))}
                  />
                )}
              />
            </Field>
            <Field label="Tutar" required error={errors.amount?.message}>
              <Controller control={form.control} name="amount" render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} prefix="₺" min={0} invalid={!!errors.amount} />} />
            </Field>
          </div>
          <Field label="Açıklama" htmlFor="transfer-description" error={errors.description?.message} hint="Boşsa “Virman” yazılır">
            <Input id="transfer-description" placeholder="Örn. Günlük nakit bankaya yatırıldı" maxLength={500} {...form.register('description')} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="animate-spin" />}
              Virmanı kaydet
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------------- Hesap ekle / düzenle ----------------

const accountTypes: CashAccountType[] = ['Cash', 'Bank', 'PosTerminal']

const accountSchema = z.object({
  name: z.string().trim().min(1, 'Hesap adı zorunludur.').max(200, 'En fazla 200 karakter.'),
  type: z.enum(['Cash', 'Bank', 'PosTerminal']),
  iban: z.string().trim().max(40, 'IBAN en fazla 40 karakter olabilir.'),
  isActive: z.boolean(),
  openingBalance: z.number().nullable(),
})
type AccountValues = z.infer<typeof accountSchema>

export function CashAccountDialog({ open, onOpenChange, account }: { open: boolean; onOpenChange: (open: boolean) => void; account?: CashAccount | null }) {
  const editing = !!account
  const form = useForm<AccountValues>({
    resolver: zodResolver(accountSchema),
    defaultValues: { name: '', type: 'Bank', iban: '', isActive: true, openingBalance: null },
  })
  const errors = form.formState.errors
  const type = useWatch({ control: form.control, name: 'type' })

  useEffect(() => {
    if (open) {
      form.reset(
        account
          ? { name: account.name, type: account.type, iban: account.iban ?? '', isActive: account.isActive, openingBalance: null }
          : { name: '', type: 'Bank', iban: '', isActive: true, openingBalance: null },
      )
    }
  }, [open, account, form])

  const mutation = useMutation({
    mutationFn: (v: AccountValues) => {
      const input = { name: v.name.trim(), type: v.type, iban: v.iban.trim() || null, isActive: v.isActive, openingBalance: editing ? null : v.openingBalance }
      return account ? cashApi.updateAccount(account.id, input) : cashApi.createAccount(input)
    },
    onSuccess: async (saved) => {
      toast.success(editing ? `${saved.name} güncellendi.` : `${saved.name} hesabı eklendi.`)
      await invalidateBusinessData()
      onOpenChange(false)
    },
    onError: (e) => applyServerErrors(e, form.setError as never, ['name', 'type', 'iban', 'openingBalance']),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? 'Hesabı düzenle' : 'Yeni kasa / banka hesabı'}</DialogTitle>
          <DialogDescription>
            {editing ? 'Bakiye buradan değiştirilemez; bakiye yalnızca hareketlerle (fiş, virman, tahsilat…) değişir.' : 'Açılış bakiyesi girilirse hesaba “Açılış” hareketi olarak işlenir.'}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => mutation.mutate(v))}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Hesap adı" required htmlFor="cash-name" error={errors.name?.message} className="sm:col-span-2">
              <Input id="cash-name" placeholder="Örn. Garanti Ticari" maxLength={200} {...form.register('name')} />
            </Field>
            <Field label="Tür" required error={errors.type?.message}>
              <Controller
                control={form.control}
                name="type"
                render={({ field }) => (
                  <SelectField value={field.value} onChange={(v) => field.onChange(v ?? 'Bank')} options={accountTypes.map((t) => ({ value: t, label: cashAccountTypeLabels[t] }))} />
                )}
              />
            </Field>
            {!editing ? (
              <Field label="Açılış bakiyesi" hint="İsteğe bağlı" error={errors.openingBalance?.message}>
                <Controller control={form.control} name="openingBalance" render={({ field }) => <NumberInput value={field.value} onChange={field.onChange} prefix="₺" />} />
              </Field>
            ) : (
              <Field label="Güncel bakiye">
                <div className="flex h-9 items-center rounded-lg border bg-muted/50 px-3 text-sm tabular">{formatMoney(account!.balance)}</div>
              </Field>
            )}
            {type === 'Bank' && (
              <Field label="IBAN" htmlFor="cash-iban" error={errors.iban?.message} className="sm:col-span-2">
                <Input id="cash-iban" placeholder="TR00 0000 0000 0000 0000 0000 00" maxLength={40} autoComplete="off" {...form.register('iban')} />
              </Field>
            )}
          </div>
          <Controller
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <span>
                  <span className="block text-sm font-medium">Aktif</span>
                  <span className="block text-xs text-muted-foreground">Pasif hesaba tahsilat, ödeme ve fiş işlenemez.</span>
                </span>
                <Switch checked={field.value} onCheckedChange={field.onChange} />
              </label>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={mutation.isPending}>
              {mutation.isPending && <Loader2 className="animate-spin" />}
              {editing ? 'Kaydet' : 'Hesabı ekle'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
