import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2, Phone, Search, UserPlus, UserX } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Field } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useDebounce } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatMoney } from '@/lib/format'
import { P } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import { customersApi, keys } from '@/services'
import type { CustomerListItem } from '@/types'
import type { CartCustomer } from '../use-pos-cart'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  current: CartCustomer | null
  onSelect: (customer: CartCustomer | null) => void
}

const toCartCustomer = (c: CustomerListItem): CartCustomer => ({
  id: c.id, name: c.displayName, phone: c.phone, balance: c.balance, priceListName: c.priceListName,
})

/** POS müşteri seçimi (F3): ad/telefon ile ara, seç ya da hızlıca yeni perakende müşteri aç. */
export function CustomerDialog({ open, onOpenChange, current, onSelect }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        {/* İçerik kapanınca DOM'dan kalkar; her açılışta arama sıfırdan başlar. */}
        <CustomerPickerBody onOpenChange={onOpenChange} current={current} onSelect={onSelect} />
      </DialogContent>
    </Dialog>
  )
}

function CustomerPickerBody({ onOpenChange, current, onSelect }: Omit<Props, 'open'>) {
  const { can } = useAuth()
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [active, setActive] = useState(0)
  const debounced = useDebounce(search.trim(), 200)

  const results = useQuery({
    queryKey: [keys.customers, 'pos-search', debounced],
    queryFn: () => customersApi.list({ search: debounced || undefined, pageSize: 8, isActive: true, sortBy: debounced ? 'name' : 'lastPurchase', desc: !debounced }),
    enabled: !creating,
    placeholderData: (prev) => prev,
  })
  const items = results.data?.items ?? []

  const choose = (c: CustomerListItem) => {
    onSelect(toCartCustomer(c))
    onOpenChange(false)
  }

  return (
    <>
        <DialogHeader>
          <DialogTitle>{creating ? 'Yeni müşteri' : 'Müşteri seç'}</DialogTitle>
          <DialogDescription>
            {creating
              ? 'Perakende müşteri kaydı açılır ve satışa bağlanır.'
              : 'Müşteri seçimi isteğe bağlıdır; açık hesap (veresiye) satışta zorunludur.'}
          </DialogDescription>
        </DialogHeader>

        {creating ? (
          <QuickCustomerForm
            initial={search}
            onCancel={() => setCreating(false)}
            onCreated={(c) => {
              onSelect(c)
              onOpenChange(false)
            }}
          />
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setActive(0)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    setActive((a) => Math.min(a + 1, items.length - 1))
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    setActive((a) => Math.max(a - 1, 0))
                  } else if (e.key === 'Enter' && items[active]) {
                    e.preventDefault()
                    choose(items[active])
                  }
                }}
                placeholder="Ad, telefon veya müşteri kodu…"
                className="pl-9"
              />
            </div>
            <div className="min-h-40">
              {results.isLoading ? (
                <div className="flex justify-center py-10 text-muted-foreground"><Loader2 className="animate-spin" /></div>
              ) : items.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  {debounced ? 'Eşleşen müşteri bulunamadı.' : 'Henüz müşteri yok.'}
                </div>
              ) : (
                <ul className="space-y-1">
                  {!debounced && <li className="px-2 pb-1 text-xs text-muted-foreground">Son alışveriş yapanlar</li>}
                  {items.map((c, i) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => choose(c)}
                        onMouseEnter={() => setActive(i)}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
                          i === active ? 'bg-muted' : 'hover:bg-muted/60',
                          current?.id === c.id && 'ring-1 ring-gold/40',
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{c.displayName}</div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <span>{c.code}</span>
                            {c.phone && <span className="inline-flex items-center gap-1"><Phone className="size-3" />{c.phone}</span>}
                            {c.type === 'Wholesale' && <span>· Toptan</span>}
                          </div>
                        </div>
                        {c.balance !== 0 && (
                          <span className={cn('shrink-0 text-xs tabular', c.balance > 0 ? 'text-danger' : 'text-success')}>
                            {c.balance > 0 ? `Borç ${formatMoney(c.balance)}` : `Alacak ${formatMoney(-c.balance)}`}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:justify-between">
              {current ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    onSelect(null)
                    onOpenChange(false)
                  }}
                >
                  <UserX /> Müşteriyi kaldır
                </Button>
              ) : <span />}
              {can(P.CustomersManage) && (
                <Button variant="outline" onClick={() => setCreating(true)}>
                  <UserPlus /> Yeni müşteri
                </Button>
              )}
            </div>
          </div>
        )}
    </>
  )
}

function QuickCustomerForm({ initial, onCancel, onCreated }: { initial: string; onCancel: () => void; onCreated: (c: CartCustomer) => void }) {
  const looksLikePhone = /^[\d\s+()-]{7,}$/.test(initial.trim())
  const [firstName, setFirstName] = useState(looksLikePhone ? '' : initial.split(' ')[0] ?? '')
  const [lastName, setLastName] = useState(looksLikePhone ? '' : initial.split(' ').slice(1).join(' '))
  const [phone, setPhone] = useState(looksLikePhone ? initial.trim() : '')
  const [email, setEmail] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  const mutation = useMutation({
    mutationFn: () =>
      customersApi.create({
        type: 'Retail',
        firstName: firstName.trim(),
        lastName: lastName.trim() || null,
        phone: phone.trim() || null,
        email: email.trim() || null,
        creditLimit: 0,
        isActive: true,
      }),
    onSuccess: (c) => {
      toast.success(`${c.displayName} müşteri olarak kaydedildi.`)
      onCreated({ id: c.id, name: c.displayName, phone: c.phone, balance: 0, priceListName: null })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const submit = () => {
    const next: Record<string, string> = {}
    if (!firstName.trim()) next.firstName = 'Ad zorunludur.'
    if (phone.trim() && phone.replace(/\D/g, '').length < 10) next.phone = 'Telefon numarası en az 10 haneli olmalı.'
    if (email.trim() && !/^\S+@\S+\.\S+$/.test(email.trim())) next.email = 'Geçerli bir e-posta girin.'
    setErrors(next)
    if (Object.keys(next).length === 0) mutation.mutate()
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      noValidate
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ad" required error={errors.firstName}>
          <Input autoFocus value={firstName} onChange={(e) => setFirstName(e.target.value)} maxLength={100} />
        </Field>
        <Field label="Soyad">
          <Input value={lastName} onChange={(e) => setLastName(e.target.value)} maxLength={100} />
        </Field>
        <Field label="Telefon" error={errors.phone}>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="05xx xxx xx xx" maxLength={30} />
        </Field>
        <Field label="E-posta" error={errors.email}>
          <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" maxLength={200} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>Geri</Button>
        <Button type="submit" disabled={mutation.isPending}>
          {mutation.isPending && <Loader2 className="animate-spin" />}
          Kaydet ve seç
        </Button>
      </div>
    </form>
  )
}
