import { useMutation, useQuery } from '@tanstack/react-query'
import { Factory, FlaskConical, GitBranchPlus, Loader2, Save, Star } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/data/badges'
import { MiniStat, PageHeader, SectionCard } from '@/components/data/layout-blocks'
import { EmptyState, ErrorState, PageSkeleton } from '@/components/data/states'
import { useConfirm } from '@/components/forms/confirm'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { Field, NumberInput, SelectField } from '@/components/forms/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useHotkey, usePageTitle } from '@/hooks'
import { ApiError, errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDate, formatMoney, formatNumber } from '@/lib/format'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { cn } from '@/lib/utils'
import { keys, recipesApi } from '@/services'
import type { RecipeDetail, RecipeVersion } from '@/types'
import { RecipeEditor } from './components/RecipeEditor'
import { RecipeCostSummary, VersionCompare, VersionItemsTable } from './components/RecipeParts'
import {
  emptyLine, linesFromCost, mapItemErrors, toItemInputs, useMaterialKinds, useVariant, validateLines, type EditorLine,
} from './lib'

/** /production/recipes/new (?variantId=) → yeni reçete; /production/recipes/:id → reçete, versiyonlar, maliyet. */
export default function RecipeDetailPage() {
  const { id } = useParams()
  if (!id) return <NewRecipeView />
  return <RecipeView recipeId={Number(id)} />
}

// =====================================================================================================================
// Reçete görüntüleme
// =====================================================================================================================

function RecipeView({ recipeId }: { recipeId: number }) {
  const valid = Number.isInteger(recipeId) && recipeId > 0
  const query = useQuery({ queryKey: [keys.recipes, 'detail', recipeId], queryFn: () => recipesApi.get(recipeId), enabled: valid })
  usePageTitle(query.data?.name ?? 'Reçete')

  if (!valid || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <div>
        <PageHeader title="Reçete" back={{ to: '/production/recipes', label: 'Reçeteler' }} />
        <EmptyState icon={FlaskConical} title="Reçete bulunamadı." description="Reçete silinmiş ya da bağlantı hatalı olabilir." />
      </div>
    )
  }
  if (query.isError && !query.data) {
    return (
      <div>
        <PageHeader title="Reçete" back={{ to: '/production/recipes', label: 'Reçeteler' }} />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    )
  }
  if (!query.data) return <PageSkeleton />
  return <RecipeContent recipe={query.data} />
}

function RecipeContent({ recipe }: { recipe: RecipeDetail }) {
  const { can } = useAuth()
  const confirm = useConfirm()
  const kindOf = useMaterialKinds()
  const variant = useVariant(recipe.productVariantId)
  const showCost = can(P.CostsView)
  const canManage = can(P.RecipesManage)
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState(false)

  const active = recipe.versions.find((v) => v.isActive) ?? null
  const versionParam = Number(params.get('v'))
  const selected = recipe.versions.find((v) => v.versionNo === versionParam) ?? active ?? recipe.versions[0] ?? null
  const selectVersion = (v: RecipeVersion) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (v.isActive) next.delete('v')
        else next.set('v', String(v.versionNo))
        return next
      },
      { replace: true },
    )

  const activate = useMutation({
    mutationFn: (version: RecipeVersion) => recipesApi.activate(recipe.id, version.id),
    onSuccess: async (_, version) => {
      toast.success(`v${version.versionNo} aktif versiyon yapıldı.`, { description: 'Yeni üretim emirleri bu versiyonla hesaplanır.' })
      await invalidateBusinessData()
      setParams((prev) => {
        const next = new URLSearchParams(prev)
        next.delete('v')
        return next
      }, { replace: true })
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const askActivate = async (version: RecipeVersion) => {
    const ok = await confirm({
      title: `v${version.versionNo} aktif versiyon yapılsın mı?`,
      description: `Bundan sonra açılan üretim emirleri v${version.versionNo} malzeme listesiyle hesaplanır. Açık emirler ve geçmiş partiler kendi versiyonlarıyla kalır.`,
      confirmText: 'Aktif yap',
    })
    if (ok) activate.mutate(version)
  }

  const title = (
    <span>
      {recipe.productName} <span className="text-muted-foreground">{recipe.variantName}</span>
    </span>
  )

  if (editing && canManage) {
    return (
      <VersionEditor
        recipe={recipe}
        initialBase={active ?? selected}
        title={title}
        onCancel={() => setEditing(false)}
        onSaved={(detail) => {
          setEditing(false)
          const newest = detail.versions.reduce<RecipeVersion | null>((m, v) => (!m || v.versionNo > m.versionNo ? v : m), null)
          if (newest) selectVersion(newest)
        }}
      />
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={title}
        back={{ to: '/production/recipes', label: 'Reçeteler' }}
        badge={active ? <StatusBadge tone="gold">v{active.versionNo} aktif</StatusBadge> : <StatusBadge tone="warning">Aktif versiyon yok</StatusBadge>}
        description={
          <>
            {recipe.sku} · {formatNumber(recipe.volumeMl)} ml
            {recipe.name !== `${recipe.productName} ${recipe.variantName}` && ` · ${recipe.name}`}
            {variant.data && (
              <>
                {' · '}
                <Link to={`/products/${variant.data.productId}`} className="text-foreground hover:underline">Ürün kartı</Link>
              </>
            )}
            {recipe.notes && <span className="mt-1 block">{recipe.notes}</span>}
          </>
        }
        actions={
          <>
            {can(P.ProductionManage) && active && (
              <Button variant="outline" asChild>
                <Link to={`/production/orders?new=1&variantId=${recipe.productVariantId}`}>
                  <Factory /> Üret
                </Link>
              </Button>
            )}
            {canManage && (
              <Button onClick={() => setEditing(true)}>
                <GitBranchPlus /> Yeni versiyon
              </Button>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MiniStat label="Aktif versiyon" value={active ? `v${active.versionNo} / ${recipe.versions.length}` : '—'} />
        {showCost && <MiniStat label="Birim maliyet (aktif)" value={formatMoney(active?.cost.unitCost)} tone="gold" />}
        <MiniStat label="Perakende fiyat" value={formatMoney(recipe.retailPrice)} />
        <MiniStat label="Maserasyon" value={active?.macerationDays ? `${active.macerationDays} gün` : '—'} />
        {!showCost && <MiniStat label="Kalem" value={formatNumber(active?.cost.lines.length ?? 0)} />}
      </div>

      {!selected ? (
        <SectionCard>
          <EmptyState icon={FlaskConical} title="Bu reçetede versiyon yok." description="Malzeme listesi tanımlamak için yeni versiyon ekleyin." />
        </SectionCard>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="min-w-0 space-y-4 lg:col-span-2">
            <SectionCard
              title={
                <span className="flex flex-wrap items-center gap-2">
                  Malzemeler · v{selected.versionNo}
                  {selected.isActive ? <StatusBadge tone="gold">Aktif</StatusBadge> : <StatusBadge tone="muted">Pasif</StatusBadge>}
                </span>
              }
              description={
                <>
                  1 adet {recipe.productName} {recipe.variantName} için. {selected.notes && `Not: ${selected.notes}`}
                </>
              }
              actions={
                recipe.versions.length > 1 ? (
                  <SelectField
                    className="w-32"
                    size="sm"
                    value={String(selected.id)}
                    onChange={(v) => {
                      const next = recipe.versions.find((x) => String(x.id) === v)
                      if (next) selectVersion(next)
                    }}
                    options={recipe.versions.map((v) => ({ value: String(v.id), label: `v${v.versionNo}${v.isActive ? ' (aktif)' : ''}` }))}
                  />
                ) : undefined
              }
              flush
            >
              <VersionItemsTable version={selected} showCost={showCost} kindOf={kindOf} />
            </SectionCard>

            <VersionCompare recipe={recipe} selectedId={selected.id} showCost={showCost} />
          </div>

          <div className="min-w-0 space-y-4">
            <SectionCard title="Versiyonlar" description="Eski versiyonlar değiştirilmez; geçmiş üretimler kendi versiyonuyla izlenir." flush>
              <ul className="divide-y">
                {recipe.versions.map((v) => (
                  <li key={v.id} className={cn('px-5 py-3', v.id === selected.id && 'bg-surface')}>
                    <button type="button" className="w-full text-left" onClick={() => selectVersion(v)}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2">
                          <span className={cn('font-semibold', v.id === selected.id && 'text-gold')}>v{v.versionNo}</span>
                          {v.isActive && <StatusBadge tone="gold">Aktif</StatusBadge>}
                        </span>
                        {showCost && <span className="text-sm font-medium tabular">{formatMoney(v.cost.unitCost)}</span>}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {formatDate(v.createdAt)}
                        {v.createdBy && ` · ${v.createdBy}`} · {v.cost.lines.length} kalem
                        {v.usedInProductionCount > 0 && ` · ${v.usedInProductionCount} üretimde kullanıldı`}
                      </div>
                      {v.notes && <div className="mt-1 line-clamp-2 text-sm">{v.notes}</div>}
                    </button>
                    {canManage && !v.isActive && (
                      <Button variant="outline" size="xs" className="mt-2" disabled={activate.isPending} onClick={() => void askActivate(v)}>
                        {activate.isPending && activate.variables?.id === v.id ? <Loader2 className="animate-spin" /> : <Star />} Aktif yap
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </SectionCard>

            {showCost && <RecipeCostSummary recipe={recipe} version={selected} kindOf={kindOf} />}
          </div>
        </div>
      )}
    </div>
  )
}

// =====================================================================================================================
// Yeni versiyon
// =====================================================================================================================

function signature(lines: EditorLine[], maceration: number | null) {
  return JSON.stringify([toItemInputs(lines).map((i) => [i.materialId, i.quantity, i.unit]), maceration])
}

function VersionEditor({ recipe, initialBase, title, onCancel, onSaved }: {
  recipe: RecipeDetail
  initialBase: RecipeVersion | null
  title: ReactNode
  onCancel: () => void
  onSaved: (detail: RecipeDetail) => void
}) {
  const [baseId, setBaseId] = useState<number | null>(initialBase?.id ?? null)
  const base = recipe.versions.find((v) => v.id === baseId) ?? null
  const [lines, setLines] = useState<EditorLine[]>(() => (initialBase ? linesFromCost(initialBase.cost.lines) : [emptyLine()]))
  const [notes, setNotes] = useState('')
  const [maceration, setMaceration] = useState<number | null>(initialBase?.macerationDays ?? null)
  const [activate, setActivate] = useState(true)
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})
  const nextNo = Math.max(0, ...recipe.versions.map((v) => v.versionNo)) + 1

  const localErrors = validateLines(lines)
  const visibleErrors = { ...(submitted ? localErrors : pickDuplicates(localErrors)), ...serverErrors }
  const unchanged = !!base && signature(lines, maceration) === signature(linesFromCost(base.cost.lines), base.macerationDays)

  const mutation = useMutation({
    mutationFn: () =>
      recipesApi.addVersion(recipe.id, { notes: notes.trim() || null, macerationDays: maceration, activate, items: toItemInputs(lines) }),
    onSuccess: async (detail) => {
      toast.success(`v${nextNo} kaydedildi${activate ? ' ve aktif yapıldı' : ''}.`, {
        description: activate ? 'Yeni üretim emirleri bu versiyonla hesaplanır.' : 'Aktif versiyon değişmedi.',
      })
      await invalidateBusinessData()
      onSaved(detail)
    },
    onError: (e) => {
      if (e instanceof ApiError) setServerErrors(mapItemErrors(e.errors, lines))
      toast.error(errorMessage(e))
    },
  })

  const save = () => {
    setSubmitted(true)
    if (lines.length === 0) {
      toast.error('Reçetede en az bir malzeme olmalı.')
      return
    }
    if (Object.keys(localErrors).length > 0) {
      toast.error('Eksik ya da hatalı satırları düzeltin.')
      return
    }
    if (maceration !== null && (maceration < 0 || maceration > 365)) {
      toast.error('Maserasyon süresi 0–365 gün arasında olmalı.')
      return
    }
    if (!mutation.isPending) mutation.mutate()
  }
  useHotkey('ctrl+s', save)

  return (
    <div className="space-y-4">
      <PageHeader
        title={title}
        back={{ to: `/production/recipes/${recipe.id}`, label: 'Reçete' }}
        badge={<StatusBadge tone="info">Yeni versiyon · v{nextNo}</StatusBadge>}
        description="Mevcut versiyon değişmez; değişiklikler yeni bir versiyon olarak kaydedilir. Geçmiş üretimler kendi versiyonuyla izlenmeye devam eder."
        actions={
          <>
            <Button variant="outline" onClick={onCancel} disabled={mutation.isPending}>Vazgeç</Button>
            <Button onClick={save} disabled={mutation.isPending || unchanged}>
              {mutation.isPending ? <Loader2 className="animate-spin" /> : <Save />} Versiyonu kaydet
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard
          className="min-w-0 lg:col-span-2"
          title="Malzemeler"
          description={base ? `v${base.versionNo} kopyalandı; miktarları değiştirin, satır ekleyin ya da silin.` : 'Malzeme ekleyin.'}
        >
          <RecipeEditor
            lines={lines}
            onChange={(next) => {
              setLines(next)
              setServerErrors({})
            }}
            errors={visibleErrors}
            baseUnitCost={base?.cost.unitCost}
            baseLabel={base ? `v${base.versionNo}` : undefined}
            disabled={mutation.isPending}
          />
          {unchanged && <p className="mt-3 text-xs text-muted-foreground">Temel versiyonla aynı. Kaydetmek için en az bir kalemi ya da maserasyon süresini değiştirin.</p>}
        </SectionCard>

        <div className="min-w-0 space-y-4">
          <SectionCard title="Versiyon bilgileri">
            <div className="space-y-4">
              {recipe.versions.length > 1 && (
                <Field label="Temel alınan versiyon" hint="Değiştirirseniz satırlar o versiyondan yeniden kopyalanır.">
                  <SelectField
                    value={baseId ? String(baseId) : null}
                    onChange={(v) => {
                      const next = recipe.versions.find((x) => String(x.id) === v)
                      if (!next) return
                      setBaseId(next.id)
                      setLines(linesFromCost(next.cost.lines))
                      setMaceration(next.macerationDays)
                      setServerErrors({})
                      setSubmitted(false)
                    }}
                    options={recipe.versions.map((v) => ({ value: String(v.id), label: `v${v.versionNo}${v.isActive ? ' (aktif)' : ''}` }))}
                  />
                </Field>
              )}
              <Field label="Versiyon notu" hint="Neyin neden değiştiğini yazın; versiyon listesinde görünür.">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Örn. Esans oranı %20'den %22'ye çıkarıldı" maxLength={500} rows={3} />
              </Field>
              <Field label="Maserasyon (dinlendirme) süresi" hint="Dolumdan önce karışımın bekleme süresi.">
                <NumberInput value={maceration} onChange={(v) => setMaceration(v === null ? null : Math.round(v))} decimals={0} min={0} suffix="gün" />
              </Field>
              <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border p-3">
                <span className="space-y-0.5">
                  <span className="block text-sm font-medium">Kaydedince aktif yap</span>
                  <span className="block text-xs text-muted-foreground">
                    {activate ? 'Yeni üretim emirleri bu versiyonla hesaplanır.' : 'Versiyon kaydedilir; aktif versiyon değişmez.'}
                  </span>
                </span>
                <Switch checked={activate} onCheckedChange={(v) => setActivate(v === true)} />
              </label>
              <p className="text-xs text-muted-foreground">Kısayol: Ctrl + S ile kaydet.</p>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  )
}

function pickDuplicates(errors: Record<string, string>) {
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message.includes('zaten var')))
}

// =====================================================================================================================
// Yeni reçete
// =====================================================================================================================

function NewRecipeView() {
  usePageTitle('Yeni reçete')
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const initialVariant = Number(params.get('variantId'))
  const [variantId, setVariantId] = useState<number | null>(Number.isInteger(initialVariant) && initialVariant > 0 ? initialVariant : null)
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [maceration, setMaceration] = useState<number | null>(null)
  const [lines, setLines] = useState<EditorLine[]>(() => [emptyLine()])
  const [submitted, setSubmitted] = useState(false)
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({})

  const variant = useVariant(variantId)
  const existing = useQuery({
    queryKey: [keys.recipes, 'by-variant', variantId],
    queryFn: () => recipesApi.byVariant(variantId!),
    enabled: !!variantId,
  })
  const existingId = existing.data?.recipeId ?? null
  useEffect(() => {
    if (!existingId) return
    toast.info('Bu ürünün reçetesi zaten var.', { id: 'recipe-exists', description: 'Değişiklik için reçete sayfasından yeni versiyon ekleyin.' })
    navigate(`/production/recipes/${existingId}`, { replace: true })
  }, [existingId, navigate])

  const localErrors = validateLines(lines)
  const visibleErrors = { ...(submitted ? localErrors : pickDuplicates(localErrors)), ...serverErrors }

  const mutation = useMutation({
    mutationFn: () =>
      recipesApi.create({
        productVariantId: variantId!,
        name: name.trim() || null,
        notes: notes.trim() || null,
        macerationDays: maceration,
        items: toItemInputs(lines),
      }),
    onSuccess: async (recipe) => {
      toast.success(`${recipe.name} reçetesi oluşturuldu.`, { description: 'v1 aktif versiyon olarak kaydedildi.' })
      await invalidateBusinessData()
      navigate(`/production/recipes/${recipe.id}`, { replace: true })
    },
    onError: (e) => {
      if (e instanceof ApiError) setServerErrors(mapItemErrors(e.errors, lines))
      toast.error(errorMessage(e))
    },
  })

  const save = () => {
    setSubmitted(true)
    if (!variantId) {
      toast.error('Reçetenin ait olduğu ürünü seçin.')
      return
    }
    if (lines.length === 0) {
      toast.error('Reçetede en az bir malzeme olmalı.')
      return
    }
    if (Object.keys(localErrors).length > 0) {
      toast.error('Eksik ya da hatalı satırları düzeltin.')
      return
    }
    if (maceration !== null && (maceration < 0 || maceration > 365)) {
      toast.error('Maserasyon süresi 0–365 gün arasında olmalı.')
      return
    }
    if (!mutation.isPending) mutation.mutate()
  }
  useHotkey('ctrl+s', save)

  const checking = !!variantId && existing.isLoading

  return (
    <div className="space-y-4">
      <PageHeader
        title="Yeni reçete"
        back={{ to: '/production/recipes', label: 'Reçeteler' }}
        description="Bir ürün boyutu için 1 adet üretimde kullanılan malzemeleri tanımlayın. İlk kayıt v1 olarak aktif olur."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to="/production/recipes">Vazgeç</Link>
            </Button>
            <Button onClick={save} disabled={mutation.isPending || checking || !!existingId}>
              {mutation.isPending ? <Loader2 className="animate-spin" /> : <Save />} Reçeteyi kaydet
            </Button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard className="min-w-0 lg:col-span-2" title="Malzemeler" description="Miktarlar 1 adet ürün içindir (örn. 50 ml şişe için 10 ml esans).">
          <RecipeEditor
            lines={lines}
            onChange={(next) => {
              setLines(next)
              setServerErrors({})
            }}
            errors={visibleErrors}
            disabled={mutation.isPending}
          />
        </SectionCard>

        <div className="min-w-0 space-y-4">
          <SectionCard title="Ürün">
            <Field label="Ürün / boyut" required error={submitted && !variantId ? 'Ürün seçin.' : undefined}>
              <VariantPicker
                value={variantId}
                selectedLabel={variant.data?.displayName ?? null}
                invalid={submitted && !variantId}
                onChange={(v) => setVariantId(v?.id ?? null)}
              />
            </Field>
            {checking && (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> Mevcut reçete kontrol ediliyor…
              </p>
            )}
            {variant.data && !existingId && !checking && (
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <dt className="text-muted-foreground">SKU</dt>
                  <dd className="font-medium">{variant.data.sku}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Perakende fiyat</dt>
                  <dd className="font-medium tabular">{formatMoney(variant.data.retailPrice)}</dd>
                </div>
              </dl>
            )}
          </SectionCard>

          <SectionCard title="Reçete bilgileri">
            <div className="space-y-4">
              <Field label="Reçete adı" hint="Boşsa ürün adı + boyut kullanılır.">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={variant.data?.displayName ?? 'Örn. Ocean Blue 50 ml'} maxLength={200} />
              </Field>
              <Field label="Maserasyon (dinlendirme) süresi" hint="Dolumdan önce karışımın bekleme süresi.">
                <NumberInput value={maceration} onChange={(v) => setMaceration(v === null ? null : Math.round(v))} decimals={0} min={0} suffix="gün" placeholder="Örn. 14" />
              </Field>
              <Field label="Notlar">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Örn. Eau de Parfum — %20 esans" maxLength={1000} rows={3} />
              </Field>
              <p className="text-xs text-muted-foreground">Kısayol: Ctrl + S ile kaydet.</p>
            </div>
          </SectionCard>
        </div>
      </div>
    </div>
  )
}
