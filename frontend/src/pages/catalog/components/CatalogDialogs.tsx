import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { Field, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { invalidateBusinessData, queryClient } from '@/lib/query'
import { catalogApi, keys } from '@/services'
import type { Brand, Category } from '@/types'
import { applyServerErrors } from '@/pages/products/components/form-errors'

const nameSchema = (required: string) =>
  z.string().trim().min(1, required).max(200, 'Ad en fazla 200 karakter olabilir.')
const descriptionSchema = z.string().trim().max(2000, 'Açıklama en fazla 2000 karakter olabilir.')

const brandSchema = z.object({
  name: nameSchema('Marka adı zorunludur.'),
  description: descriptionSchema,
  isActive: z.boolean(),
})
type BrandValues = z.infer<typeof brandSchema>

interface BrandFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Düzenlenecek marka; yoksa yeni kayıt. */
  brand?: Brand | null
  onSaved?: (brand: Brand) => void
}

export function BrandFormDialog({ open, onOpenChange, brand, onSaved }: BrandFormDialogProps) {
  const form = useForm<BrandValues>({
    resolver: zodResolver(brandSchema),
    defaultValues: { name: '', description: '', isActive: true },
  })
  const errors = form.formState.errors

  useEffect(() => {
    if (open) form.reset({ name: brand?.name ?? '', description: brand?.description ?? '', isActive: brand?.isActive ?? true })
  }, [open, brand, form])

  const submit = form.handleSubmit(async (v) => {
    const input = { name: v.name, description: v.description || null, isActive: v.isActive }
    try {
      const saved = brand ? await catalogApi.updateBrand(brand.id, input) : await catalogApi.createBrand(input)
      toast.success(brand ? `${saved.name} güncellendi.` : `${saved.name} markası eklendi.`)
      await Promise.all([queryClient.invalidateQueries({ queryKey: [keys.brands] }), invalidateBusinessData()])
      onOpenChange(false)
      onSaved?.(saved)
    } catch (e) {
      applyServerErrors(form, e, ['name', 'description', 'isActive'])
    }
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{brand ? 'Markayı düzenle' : 'Yeni marka'}</DialogTitle>
          <DialogDescription>Marka, ürün listelerinde ve raporlarda gruplama için kullanılır.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Marka adı" htmlFor="brand-name" required error={errors.name?.message}>
            <Input id="brand-name" autoFocus maxLength={200} aria-invalid={!!errors.name || undefined} {...form.register('name')} />
          </Field>
          <Field label="Açıklama" htmlFor="brand-description" error={errors.description?.message}>
            <Textarea id="brand-description" rows={3} maxLength={2000} placeholder="Örn. Çiçeksi ve gurme kadın koleksiyonu" {...form.register('description')} />
          </Field>
          <Controller
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border bg-surface/50 px-3 py-2.5">
                <span>
                  <span className="block text-sm font-medium">Aktif</span>
                  <span className="block text-xs text-muted-foreground">Pasif marka yeni ürünlerde seçilemez; mevcut ürünler etkilenmez.</span>
                </span>
                <Switch checked={field.value} onCheckedChange={field.onChange} className="mt-0.5" />
              </label>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
              {brand ? 'Kaydet' : 'Markayı ekle'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const categorySchema = z.object({
  name: nameSchema('Kategori adı zorunludur.'),
  description: descriptionSchema,
  parentId: z.number().nullable(),
  isActive: z.boolean(),
})
type CategoryValues = z.infer<typeof categorySchema>

interface CategoryFormDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  category?: Category | null
  /** Üst kategori seçimi için tüm kategoriler. */
  categories: Category[]
  onSaved?: (category: Category) => void
}

/** Bir kategorinin kendisi ve alt kategorileri (üst kategori olarak seçilemezler; döngü oluşur). */
function descendantIds(categories: Category[], rootId: number): Set<number> {
  const result = new Set<number>([rootId])
  let added = true
  while (added) {
    added = false
    for (const c of categories) {
      if (c.parentId !== null && result.has(c.parentId) && !result.has(c.id)) {
        result.add(c.id)
        added = true
      }
    }
  }
  return result
}

export function CategoryFormDialog({ open, onOpenChange, category, categories, onSaved }: CategoryFormDialogProps) {
  const form = useForm<CategoryValues>({
    resolver: zodResolver(categorySchema),
    defaultValues: { name: '', description: '', parentId: null, isActive: true },
  })
  const errors = form.formState.errors

  useEffect(() => {
    if (open) {
      form.reset({
        name: category?.name ?? '',
        description: category?.description ?? '',
        parentId: category?.parentId ?? null,
        isActive: category?.isActive ?? true,
      })
    }
  }, [open, category, form])

  const parentOptions = useMemo(() => {
    const excluded = category ? descendantIds(categories, category.id) : new Set<number>()
    return categories
      .filter((c) => !excluded.has(c.id))
      .map((c) => ({ value: String(c.id), label: c.parentName ? `${c.parentName} › ${c.name}` : c.name }))
  }, [categories, category])

  const submit = form.handleSubmit(async (v) => {
    const input = { name: v.name, description: v.description || null, parentId: v.parentId, isActive: v.isActive }
    try {
      const saved = category ? await catalogApi.updateCategory(category.id, input) : await catalogApi.createCategory(input)
      toast.success(category ? `${saved.name} güncellendi.` : `${saved.name} kategorisi eklendi.`)
      await Promise.all([queryClient.invalidateQueries({ queryKey: [keys.categories] }), invalidateBusinessData()])
      onOpenChange(false)
      onSaved?.(saved)
    } catch (e) {
      applyServerErrors(form, e, ['name', 'description', 'parentId', 'isActive'])
    }
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{category ? 'Kategoriyi düzenle' : 'Yeni kategori'}</DialogTitle>
          <DialogDescription>Kategoriler ürünleri gruplar (örn. Eau de Parfum, Extrait). İsterseniz bir üst kategoriye bağlayabilirsiniz.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Kategori adı" htmlFor="category-name" required error={errors.name?.message}>
            <Input id="category-name" autoFocus maxLength={200} aria-invalid={!!errors.name || undefined} {...form.register('name')} />
          </Field>
          <Field label="Üst kategori" htmlFor="category-parent" error={errors.parentId?.message}>
            <Controller
              control={form.control}
              name="parentId"
              render={({ field }) => (
                <SelectField
                  id="category-parent"
                  value={field.value ? String(field.value) : null}
                  onChange={(v) => field.onChange(v ? Number(v) : null)}
                  emptyLabel="Üst kategori yok"
                  options={parentOptions}
                />
              )}
            />
          </Field>
          <Field label="Açıklama" htmlFor="category-description" error={errors.description?.message}>
            <Textarea id="category-description" rows={3} maxLength={2000} placeholder="Örn. %18–22 esans oranı, 6–8 saat kalıcılık" {...form.register('description')} />
          </Field>
          <Controller
            control={form.control}
            name="isActive"
            render={({ field }) => (
              <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border bg-surface/50 px-3 py-2.5">
                <span>
                  <span className="block text-sm font-medium">Aktif</span>
                  <span className="block text-xs text-muted-foreground">Pasif kategori yeni ürünlerde seçilemez; mevcut ürünler etkilenmez.</span>
                </span>
                <Switch checked={field.value} onCheckedChange={field.onChange} className="mt-0.5" />
              </label>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Vazgeç</Button>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
              {category ? 'Kaydet' : 'Kategoriyi ekle'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
