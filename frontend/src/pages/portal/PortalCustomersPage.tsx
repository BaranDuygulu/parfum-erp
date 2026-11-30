import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2, Phone, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { Field } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { queryClient } from '@/lib/query'
import { keys, portalApi } from '@/services'

export default function PortalCustomersPage() {
  usePageTitle('Aracı · Müşterilerim')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const customers = useQuery({ queryKey: [keys.portal, 'customers'], queryFn: () => portalApi.customers() })
  const create = useMutation({
    mutationFn: () => portalApi.createCustomer({ name: name.trim(), phone: phone.trim() || null, notes: null }),
    onSuccess: async () => {
      toast.success('Müşteri eklendi.')
      setName(''); setPhone('')
      await queryClient.invalidateQueries({ queryKey: [keys.portal, 'customers'] })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Müşterilerim</h1>
      <div className="space-y-3 rounded-xl border bg-card p-3">
        <Field label="Ad soyad"><Input value={name} onChange={(e) => setName(e.target.value)} className="h-11" /></Field>
        <Field label="Telefon"><Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className="h-11" /></Field>
        <Button size="lg" className="w-full" onClick={() => create.mutate()} disabled={!name.trim() || create.isPending}>
          {create.isPending ? <Loader2 className="animate-spin" /> : <UserPlus />} Müşteri ekle
        </Button>
      </div>
      {customers.isLoading ? <PageSkeleton /> : customers.isError ? <ErrorState message={errorMessage(customers.error)} /> :
        (customers.data ?? []).length === 0 ? <EmptyState title="Henüz müşteri yok" description="Satış girerken de müşteri ekleyebilirsiniz." /> : (
          <ul className="divide-y rounded-xl border bg-card">
            {customers.data!.map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <span className="font-medium">{c.name}</span>
                {c.phone && <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground"><Phone className="size-4" />{c.phone}</a>}
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}
