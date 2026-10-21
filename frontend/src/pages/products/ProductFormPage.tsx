import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Plus, Save } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { Link, useBlocker, useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { ErrorState, PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { Field, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useHotkey, usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fragranceFamilyLabels, genderLabels } from '@/lib/labels'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { catalogApi, keys, productsApi, settingsApi, stockApi, warehousesApi } from '@/services'
import type { ProductDetail } from '@/types'
import { BrandFormDialog, CategoryFormDialog } from '@/pages/catalog/components/CatalogDialogs'
import { applyServerErrors } from './components/form-errors'
import { ProductImagePicker, type ImageSelection } from './components/ProductImagePicker'
import {
  emptyProduct, effectiveSku, formToInput, fragranceFamilies, genders, productSchema, productToForm, type ProductFormInput, type ProductFormValues,
} from './components/product-form'
import { VariantEditor } from './components/VariantEditor'

const FALLBACK_DEFAULTS = { vatRate: 20, caseSize: 24, vatRates: [0, 1, 10, 20] }

/** /products/new ve /products/:id/edit — ürün + varyantlar tek formda. */
export default function ProductFormPage() {
  const { id } = useParams()
  const productId = id ? Number(id) : null
  const isEdit = productId !== null

  const product = useQuery({
    queryKey: [keys.products, productId],
    queryFn: () => productsApi.get(productId!),
    enabled: isEdit && Number.isFinite(productId),
  })
  const settings = useQuery({ queryKey: [keys.publicSettings], queryFn: settingsApi.public, staleTime: 5 * 60_000 })

  usePageTitle(isEdit ? (product.data ? `${product.data.name} — düzenle` : 'Parfüm düzenle') : 'Yeni parfüm')

  if (isEdit && !Number.isFinite(productId)) {
    return <ErrorState message="Geçersiz ürün numarası." />
  }
  if (isEdit && product.isError) {
    return (
      <div>
        <PageHeader title="Parfüm düzenle" back={{ to: '/products', label: 'Parfümler' }} />
        <ErrorState message={errorMessage(product.error)} onRetry={() => void product.refetch()} />
      </div>
    )
  }
  // Ayarlar yalnızca varsayılan KDV / koli içi için gerekir; gelmezse makul varsayılanlarla devam edilir.
  if ((isEdit && !product.data) || (settings.isLoading && !settings.data)) return <PageSkeleton />

  const defaults = {
    vatRate: settings.data?.defaultVatRate ?? FALLBACK_DEFAULTS.vatRate,
    caseSize: settings.data?.defaultCaseSize ?? FALLBACK_DEFAULTS.caseSize,
    vatRates: settings.data?.vatRates?.length ? settings.data.vatRates : FALLBACK_DEFAULTS.vatRates,
  }

  return <ProductForm key={productId ?? 'new'} product={product.data ?? null} defaults={defaults} />
}

interface ProductFormProps {
  product: ProductDetail | null
  defaults: { vatRate: number; caseSize: number; vatRates: number[] }
}

function ProductForm({ product, defaults }: ProductFormProps) {
  const navigate = useNavigate()
  const confirm = useConfirm()
  const { can } = useAuth()
  const showCost = can(P.CostsView)
  const canAddStock = can(P.StockManage)
  const isEdit = !!product

  const form = useForm<ProductFormInput, unknown, ProductFormValues>({
    resolver: zodResolver(productSchema),
    defaultValues: product ? productToForm(product) : emptyProduct(defaults),
    mode: 'onTouched',
  })
  const { control, register } = form
  const errors = form.formState.errors
  const name = useWatch({ control, name: 'name' })

  const [image, setImage] = useState<ImageSelection>({ file: null, removed: false })
  const [brandDialog, setBrandDialog] = useState(false)
  const [categoryDialog, setCategoryDialog] = useState(false)
  const saving = form.formState.isSubmitting
  /** Kayıt başarılı olunca detaya gidilir (yönlendirme engelleyicisi güncellendikten sonra). */
  const [savedId, setSavedId] = useState<number | null>(null)
  const [stockWarehouseId, setStockWarehouseId] = useState<number | null>(null)

  const brands = useQuery({ queryKey: [keys.brands], queryFn: catalogApi.brands, staleTime: 5 * 60_000 })
  const categories = useQuery({ queryKey: [keys.categories], queryFn: catalogApi.categories, staleTime: 5 * 60_000 })
  const warehouses = useQuery({ queryKey: [keys.warehouses], queryFn: warehousesApi.list, enabled: !isEdit && canAddStock, staleTime: 5 * 60_000 })
  const brandId = useWatch({ control, name: 'brandId' })
  const categoryId = useWatch({ control, name: 'categoryId' })

  // Pasif marka/kategori yeni seçimde listelenmez; ürünün mevcut seçimi ise korunur.
  const brandOptions = useMemo(
    () => (brands.data ?? []).filter((b) => b.isActive || b.id === brandId).map((b) => ({ value: String(b.id), label: b.isActive ? b.name : `${b.name} (pasif)` })),
    [brands.data, brandId],
  )
  const categoryOptions = useMemo(
    () =>
      (categories.data ?? [])
        .filter((c) => c.isActive || c.id === categoryId)
        .map((c) => ({ value: String(c.id), label: `${c.parentName ? `${c.parentName} › ` : ''}${c.name}${c.isActive ? '' : ' (pasif)'}` })),
    [categories.data, categoryId],
  )

  const stockByVariant = useMemo(() => new Map((product?.variants ?? []).map((v) => [v.id, v.stock])), [product])
  const dirty = form.formState.isDirty || !!image.file || image.removed

  // Kaydedilmemiş değişiklik varken sayfadan ayrılırken onay iste.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && savedId === null && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    void confirm({
      title: 'Kaydedilmemiş değişiklikler var',
      description: 'Sayfadan ayrılırsanız bu formdaki değişiklikler kaybolur.',
      confirmText: 'Kaydetmeden çık',
      cancelText: 'Formda kal',
      destructive: true,
    }).then((ok) => (ok ? blocker.proceed() : blocker.reset()))
  }, [blocker, confirm])
  useEffect(() => {
    if (savedId !== null) navigate(`/products/${savedId}`)
  }, [savedId, navigate])
  useEffect(() => {
    if (!dirty || savedId !== null) return
    const handler = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty, savedId])

  const submit = form.handleSubmit(
    async (values) => {
      const imageUrl = image.removed ? null : product?.imageUrl ?? null
      const input = formToInput(values, imageUrl, showCost)
      const openingLines = !isEdit && canAddStock
        ? values.variants.filter((value) => (value.initialStock ?? 0) > 0)
        : []
      const mainWarehouse = (warehouses.data ?? []).find((w) => w.type === 'Main' && w.isActive)
      const warehouseId = stockWarehouseId ?? mainWarehouse?.id ?? null
      if (openingLines.length > 0 && (!warehouseId || warehouses.isError)) {
        toast.error('Başlangıç stoğu için aktif bir depo seçin.')
        return
      }
      let saved: ProductDetail
      try {
        saved = product ? await productsApi.update(product.id, input) : await productsApi.create(input)
      } catch (e) {
        applyServerErrors(form, e, ['name', 'brandId', 'categoryId', 'gender', 'fragranceFamily', 'description', 'topNotes', 'heartNotes', 'baseNotes', 'isActive', 'variants'])
        return
      }

      let stockEntryFailed = false
      if (openingLines.length > 0 && warehouseId) {
        const lines = openingLines.map((value) => {
          const sku = effectiveSku(values.name, value).toUpperCase()
          const variant = saved.variants.find((candidate) => candidate.sku === sku)
          if (!variant) return null
          return {
            productVariantId: variant.id,
            materialId: null,
            quantity: value.initialStock ?? 0,
            lotId: null,
            unitCost: showCost ? value.unitCost : null,
            lotNo: null,
            expiryDate: null,
          }
        })
        try {
          if (lines.some((line) => line === null)) throw new Error('Başlangıç stoğu varyantlardan biriyle eşleştirilemedi. Ürün kaydedildi; stoğu Stok girişi ekranından ekleyin.')
          await stockApi.createDocument({
            type: 'Opening',
            warehouseId,
            reason: 'Parfüm oluşturulurken girilen başlangıç stoğu',
            note: `${saved.name} ürün kartından kaydedildi.`,
            lines: lines.filter((line): line is NonNullable<typeof line> => line !== null),
          })
        } catch (e) {
          stockEntryFailed = true
          toast.error(`${saved.name} oluşturuldu ancak başlangıç stoğu eklenemedi.`, { description: errorMessage(e) })
        }
      }

      if (image.file) {
        try {
          await productsApi.uploadImage(saved.id, image.file)
        } catch (e) {
          toast.error('Ürün kaydedildi ancak görsel yüklenemedi.', { description: errorMessage(e) })
        }
      }

      if (!stockEntryFailed) {
        const addedQuantity = openingLines.reduce((sum, value) => sum + (value.initialStock ?? 0), 0)
        toast.success(product ? `${saved.name} güncellendi.` : `${saved.name} oluşturuldu.`, {
          description: `${saved.variants.length} varyant${addedQuantity > 0 ? ` · ${addedQuantity} adet başlangıç stoğu` : ''} · ${saved.variants.map((v) => v.sku).join(', ')}`,
        })
      }
      await invalidateBusinessData()
      setSavedId(saved.id)
    },
    () => toast.error('Formda düzeltilmesi gereken alanlar var.'),
  )

  useHotkey('ctrl+s', () => void submit(), !saving)

  const cancelTo = product ? `/products/${product.id}` : '/products'

  // Diyaloglar formun dışında: portal içindeki gönderim olayları React ağacında dış forma kabarcıklanmasın.
  return (
    <>
      <form onSubmit={submit} noValidate>
        <PageHeader
          back={product ? { to: `/products/${product.id}`, label: product.name } : { to: '/products', label: 'Parfümler' }}
          title={product ? 'Parfümü düzenle' : 'Yeni parfüm'}
          description={
            product
              ? 'Ürün bilgilerini, varyantlarını ve fiyatlarını güncelleyin. Fiyat değişiklikleri fiyat geçmişine yazılır.'
              : 'Ürünü ve boyut varyantlarını (30 / 50 / 100 ml) tek seferde tanımlayın. Her varyantın ayrı SKU, barkod ve fiyatı olur.'
          }
          actions={
            <>
              <Button type="button" variant="outline" asChild>
                <Link to={cancelTo}>Vazgeç</Link>
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Save />}
                Kaydet
              </Button>
            </>
          }
        />

        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <SectionCard title="Genel bilgiler">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Ürün adı" htmlFor="name" required error={errors.name?.message} className="sm:col-span-2">
                  <Input id="name" autoFocus={!isEdit} maxLength={200} placeholder="örn. Ocean Blue" aria-invalid={!!errors.name || undefined} {...register('name')} />
                </Field>

                <Field
                  label="Marka"
                  htmlFor="brandId"
                  error={errors.brandId?.message}
                >
                  <Controller
                    control={control}
                    name="brandId"
                    render={({ field }) => (
                      <div className="flex gap-2">
                        <SelectField
                          id="brandId"
                          className="min-w-0 flex-1"
                          value={field.value ? String(field.value) : null}
                          onChange={(v) => field.onChange(v ? Number(v) : null)}
                          emptyLabel="Markasız"
                          options={brandOptions}
                          disabled={brands.isLoading}
                        />
                        <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={() => setBrandDialog(true)} aria-label="Yeni marka ekle" title="Yeni marka ekle">
                          <Plus />
                        </Button>
                      </div>
                    )}
                  />
                </Field>

                <Field
                  label="Kategori"
                  htmlFor="categoryId"
                  error={errors.categoryId?.message}
                >
                  <Controller
                    control={control}
                    name="categoryId"
                    render={({ field }) => (
                      <div className="flex gap-2">
                        <SelectField
                          id="categoryId"
                          className="min-w-0 flex-1"
                          value={field.value ? String(field.value) : null}
                          onChange={(v) => field.onChange(v ? Number(v) : null)}
                          emptyLabel="Kategorisiz"
                          options={categoryOptions}
                          disabled={categories.isLoading}
                        />
                        <Button type="button" variant="outline" size="icon" className="shrink-0" onClick={() => setCategoryDialog(true)} aria-label="Yeni kategori ekle" title="Yeni kategori ekle">
                          <Plus />
                        </Button>
                      </div>
                    )}
                  />
                </Field>

                <Field label="Cinsiyet" htmlFor="gender" required error={errors.gender?.message}>
                  <Controller
                    control={control}
                    name="gender"
                    render={({ field }) => (
                      <SelectField
                        id="gender"
                        value={field.value}
                        onChange={(v) => field.onChange(v ?? 'Unisex')}
                        options={genders.map((g) => ({ value: g, label: genderLabels[g] }))}
                      />
                    )}
                  />
                </Field>

                <Field label="Koku ailesi" htmlFor="fragranceFamily" required error={errors.fragranceFamily?.message}>
                  <Controller
                    control={control}
                    name="fragranceFamily"
                    render={({ field }) => (
                      <SelectField
                        id="fragranceFamily"
                        value={field.value}
                        onChange={(v) => field.onChange(v)}
                        placeholder="Seçin"
                        options={fragranceFamilies.map((f) => ({ value: f, label: fragranceFamilyLabels[f] }))}
                      />
                    )}
                  />
                </Field>

                <Field label="Açıklama" htmlFor="description" error={errors.description?.message} className="sm:col-span-2" hint="Satış ekibi ve müşteri için kısa tanıtım.">
                  <Textarea id="description" rows={3} maxLength={2000} placeholder="örn. Serin deniz esintisi; günlük kullanım için ferah ve temiz." {...register('description')} />
                </Field>
              </div>
            </SectionCard>

            <SectionCard title="Koku piramidi" description="Notaları virgülle ayırarak yazın.">
              <div className="grid gap-4 md:grid-cols-3">
                <Field label="Üst notalar" htmlFor="topNotes" error={errors.topNotes?.message} hint="İlk dakikalar">
                  <Textarea id="topNotes" rows={2} maxLength={500} placeholder="Bergamot, pembe biber" {...register('topNotes')} />
                </Field>
                <Field label="Kalp notaları" htmlFor="heartNotes" error={errors.heartNotes?.message} hint="Birkaç saat">
                  <Textarea id="heartNotes" rows={2} maxLength={500} placeholder="Yasemin, iris" {...register('heartNotes')} />
                </Field>
                <Field label="Alt notalar" htmlFor="baseNotes" error={errors.baseNotes?.message} hint="Kalıcı iz">
                  <Textarea id="baseNotes" rows={2} maxLength={500} placeholder="Amber, misk, sandal ağacı" {...register('baseNotes')} />
                </Field>
              </div>
            </SectionCard>
          </div>

          <div className="space-y-4">
            <SectionCard title="Görsel" description="Listelerde, POS'ta ve etiketlerde görünür.">
              <ProductImagePicker productName={name} currentUrl={product?.imageUrl ?? null} value={image} onChange={setImage} disabled={saving} />
            </SectionCard>

            <SectionCard title="Satış durumu">
              <Controller
                control={control}
                name="isActive"
                render={({ field }) => (
                  <label className="flex cursor-pointer items-start justify-between gap-4">
                    <span>
                      <span className="block text-sm font-medium">{field.value ? 'Aktif — satışta' : 'Pasif — satışa kapalı'}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Pasif ürün POS ve siparişlerde seçilemez; stok ve geçmiş kayıtları korunur.
                      </span>
                    </span>
                    <Switch checked={field.value} onCheckedChange={field.onChange} className="mt-0.5" />
                  </label>
                )}
              />
            </SectionCard>
          </div>
        </div>

        <SectionCard
          className="mt-4"
          title="Varyantlar"
          description={isEdit
            ? 'Her boyut ayrı bir stok kalemidir (SKU). Perakende fiyatı KDV dahil girilir; toptan fiyat müşteri kademesi yoksa kullanılan taban fiyattır.'
            : 'Her boyut ayrı bir stok kalemidir (SKU). İstersen burada başlangıç adedini gir; üretim emri veya reçete gerekmeden stok hareketi oluşturulur.'}
        >
          {!isEdit && canAddStock && (
            <div className="mb-4 max-w-sm">
              <Field label="Başlangıç stoğunun gireceği depo" htmlFor="initialStockWarehouse" hint="Başlangıç stoğu girecekseniz depo seçin; miktarları varyant kartlarında belirleyin.">
                <SelectField
                  id="initialStockWarehouse"
                  value={stockWarehouseId ? String(stockWarehouseId) : (warehouses.data ?? []).find((w) => w.type === 'Main' && w.isActive)?.id.toString() ?? null}
                  onChange={(value) => setStockWarehouseId(value ? Number(value) : null)}
                  placeholder={warehouses.isLoading ? 'Depolar yükleniyor…' : 'Depo seçin'}
                  options={(warehouses.data ?? []).filter((w) => w.isActive).map((w) => ({ value: String(w.id), label: w.name }))}
                  disabled={warehouses.isLoading || warehouses.isError}
                />
              </Field>
            </div>
          )}
          <VariantEditor form={form} showCost={showCost} showInitialStock={!isEdit && canAddStock} vatRates={defaults.vatRates} defaults={defaults} stockByVariant={stockByVariant} />
        </SectionCard>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
          <span className="hidden text-xs text-muted-foreground sm:mr-auto sm:block">Kısayol: Ctrl + S ile kaydedebilirsiniz.</span>
          <Button type="button" variant="outline" asChild>
            <Link to={cancelTo}>Vazgeç</Link>
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />}
            {isEdit ? 'Değişiklikleri kaydet' : 'Parfümü oluştur'}
          </Button>
        </div>
      </form>

      <BrandFormDialog
        open={brandDialog}
        onOpenChange={setBrandDialog}
        onSaved={(b) => form.setValue('brandId', b.id, { shouldDirty: true })}
      />
      <CategoryFormDialog
        open={categoryDialog}
        onOpenChange={setCategoryDialog}
        categories={categories.data ?? []}
        onSaved={(c) => form.setValue('categoryId', c.id, { shouldDirty: true })}
      />
    </>
  )
}
