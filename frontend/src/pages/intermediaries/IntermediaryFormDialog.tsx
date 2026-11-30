import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2, Save } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { errorMessage } from '@/lib/api'
import { invalidateBusinessData, queryClient } from '@/lib/query'
import { intermediariesApi, keys, warehousesApi } from '@/services'
import type { IntermediaryDetail, IntermediaryInput } from '@/types'

function initial(d?: IntermediaryDetail | null): IntermediaryInput {
  return {
    name: d?.name ?? '', phone: d?.phone ?? null, email: d?.email ?? null, notes: d?.notes ?? null, isActive: d?.isActive ?? true,
    warehouseId: d?.warehouseId ?? null, paymentTermDays: d?.paymentTermDays ?? 30, creditLimit: d?.creditLimit ?? 0,
    loginEmail: d?.loginEmail ?? null, loginPassword: null,
  }
}

/** Aracı ekleme / düzenleme. Aracı, ana işletmede toptan müşteri (cari) olarak açılır; isteğe bağlı giriş hesabı verilir. */
export function IntermediaryFormDialog({ open, onOpenChange, current, onSaved }: {
  open: boolean; onOpenChange: (open: boolean) => void; current?: IntermediaryDetail | null; onSaved?: (d: IntermediaryDetail) => void
}) {
  const [form, setForm] = useState<IntermediaryInput>(() => initial(current))
  const warehouses = useQuery({ queryKey: [keys.warehouses], queryFn: warehousesApi.list, staleTime: 5 * 60_000 })
  const set = <K extends keyof IntermediaryInput>(key: K, value: IntermediaryInput[K]) => setForm((f) => ({ ...f, [key]: value }))

  const save = useMutation({
    mutationFn: () => {
      const input = { ...form, loginPassword: form.loginPassword?.trim() || null, loginEmail: form.loginEmail?.trim() || null }
      return current ? intermediariesApi.update(current.id, input) : intermediariesApi.create(input)
    },
    onSuccess: async (d) => {
      toast.success(current ? 'Aracı güncellendi.' : 'Aracı eklendi. Cari hesabı açıldı.')
      await queryClient.invalidateQueries({ queryKey: [keys.intermediaries] })
      await invalidateBusinessData()
      onOpenChange(false)
      onSaved?.(d)
    },
    onError: (e) => toast.error(errorMessage(e), { duration: 10000 }),
  })

  const needsPassword = !current?.loginEmail && !!form.loginEmail?.trim()

  return (
    <Dialog open={open} onOpenChange={(o) => !save.isPending && onOpenChange(o)}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{current ? 'Aracıyı düzenle' : 'Yeni aracı satıcı'}</DialogTitle>
          <DialogDescription>
            Aracıya yapılan satışlar ana işletmede toptan satış olarak kaydedilir; borcu bu aracının carisinde izlenir. Aracıya özel ürün
            fiyatlarını müşteri kartındaki "Özel fiyatlar" sekmesinden girin.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Ad / unvan" required className="sm:col-span-2">
            <Input value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus />
          </Field>
          <Field label="Telefon"><Input value={form.phone ?? ''} onChange={(e) => set('phone', e.target.value || null)} inputMode="tel" /></Field>
          <Field label="E-posta"><Input value={form.email ?? ''} onChange={(e) => set('email', e.target.value || null)} type="email" /></Field>
          <Field label="Vade (gün)">
            <NumberInput value={form.paymentTermDays} onChange={(v) => set('paymentTermDays', v ?? 0)} decimals={0} min={0} suffix="gün" />
          </Field>
          <Field label="Risk limiti" hint="0 = sınırsız">
            <NumberInput value={form.creditLimit} onChange={(v) => set('creditLimit', v ?? 0)} prefix="₺" min={0} />
          </Field>
          <Field label="Stoğun düşeceği depo" className="sm:col-span-2" hint="Boş bırakılırsa toptan sevkiyat deposu.">
            <SelectField
              value={form.warehouseId ? String(form.warehouseId) : null}
              onChange={(v) => set('warehouseId', v ? Number(v) : null)}
              emptyLabel="Toptan sevkiyat deposu"
              options={(warehouses.data ?? []).filter((w) => w.isActive).map((w) => ({ value: String(w.id), label: w.name }))}
            />
          </Field>
          <div className="space-y-3 rounded-lg border p-3 sm:col-span-2">
            <div className="text-sm font-medium">Mobil giriş hesabı</div>
            <Field label="Giriş e-postası" hint="Aracı bu e-postayla telefonundan giriş yapar ve yalnız kendi kayıtlarını görür.">
              <Input value={form.loginEmail ?? ''} onChange={(e) => set('loginEmail', e.target.value || null)} type="email" autoComplete="off" />
            </Field>
            <Field
              label={current?.loginEmail ? 'Yeni geçici şifre (değiştirmek için)' : 'Geçici şifre'}
              required={needsPassword}
              hint="En az 8 karakter, harf ve rakam. Aracı ilk girişte kendi şifresini belirler."
            >
              <Input value={form.loginPassword ?? ''} onChange={(e) => set('loginPassword', e.target.value || null)} type="text" autoComplete="new-password" />
            </Field>
          </div>
          <Field label="Not" className="sm:col-span-2">
            <Textarea rows={2} value={form.notes ?? ''} onChange={(e) => set('notes', e.target.value || null)} />
          </Field>
          <label className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5 sm:col-span-2">
            <span className="text-sm">Aktif (pasif aracı yeni satış bildiremez)</span>
            <Switch checked={form.isActive} onCheckedChange={(v) => set('isActive', v)} />
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" size="lg" onClick={() => onOpenChange(false)} disabled={save.isPending}>Vazgeç</Button>
          <Button size="lg" onClick={() => save.mutate()} disabled={!form.name.trim() || (needsPassword && !form.loginPassword) || save.isPending}>
            {save.isPending ? <Loader2 className="animate-spin" /> : <Save />} Kaydet
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
