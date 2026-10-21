import { z } from 'zod'
import { formatNumber } from '@/lib/format'
import { fragranceFamilyLabels } from '@/lib/labels'
import type { FragranceFamily, Gender, ProductDetail, ProductInput } from '@/types'
import { isThirteenDigits, isValidEan13 } from './ean13'

export const genders: Gender[] = ['Unisex', 'Female', 'Male']
export const fragranceFamilies = Object.keys(fragranceFamilyLabels) as FragranceFamily[]

interface NumberRules {
  required: string
  min?: number
  minMessage?: string
  max?: number
  maxMessage?: string
  int?: boolean
}

/** NumberInput null döndürebildiği için sayı alanları null kabul eder; zorunluluk burada denetlenir. */
const numberField = (rules: NumberRules) =>
  z.number().nullable().superRefine((value, ctx) => {
    if (value === null) {
      ctx.addIssue({ code: 'custom', message: rules.required })
      return
    }
    if (rules.int && !Number.isInteger(value)) ctx.addIssue({ code: 'custom', message: 'Tam sayı girin.' })
    if (rules.min !== undefined && value < rules.min) ctx.addIssue({ code: 'custom', message: rules.minMessage ?? rules.required })
    if (rules.max !== undefined && value > rules.max) ctx.addIssue({ code: 'custom', message: rules.maxMessage ?? rules.required })
  })

const variantSchema = z.object({
  /** Sunucudaki varyant kimliği (yeni satırda null). */
  variantId: z.number().nullable(),
  name: z.string().trim().max(100, 'Varyant adı en fazla 100 karakter olabilir.'),
  sku: z
    .string()
    .trim()
    .max(40, 'SKU en fazla 40 karakter olabilir.')
    .regex(/^[A-Za-z0-9._-]*$/, 'SKU yalnızca harf, rakam, nokta, tire ve alt çizgi içerebilir.'),
  barcode: z
    .string()
    .trim()
    .max(40, 'Barkod en fazla 40 karakter olabilir.')
    .refine((b) => !isThirteenDigits(b) || isValidEan13(b), 'EAN-13 barkodun kontrol hanesi hatalı.'),
  volumeMl: numberField({ required: 'Hacmi girin.', min: 0, minMessage: 'Hacim negatif olamaz.' }),
  retailPrice: numberField({ required: 'Perakende fiyatı girin.', min: 0, minMessage: 'Perakende fiyatı negatif olamaz.' }),
  wholesalePrice: numberField({ required: 'Toptan fiyatı girin.', min: 0, minMessage: 'Toptan fiyatı negatif olamaz.' }),
  minWholesaleQuantity: numberField({ required: 'Minimum toptan adedini girin.', int: true, min: 1, minMessage: 'Minimum toptan miktarı en az 1 olmalı.' }),
  unitCost: z.number().min(0, 'Maliyet negatif olamaz.').nullable(),
  vatRate: numberField({ required: 'KDV oranını seçin.', min: 0, max: 100, minMessage: 'KDV oranı 0–100 arasında olmalı.', maxMessage: 'KDV oranı 0–100 arasında olmalı.' }),
  minStock: numberField({ required: 'Kritik stok seviyesini girin (yoksa 0).', min: 0, minMessage: 'Kritik stok negatif olamaz.' }),
  /** Yalnızca yeni ürün oluştururken başlangıç stoğu almak için kullanılır; ürün API'sine gönderilmez. */
  initialStock: numberField({ required: 'Başlangıç stoğunu girin (yoksa 0).', int: true, min: 0, minMessage: 'Başlangıç stoğu negatif olamaz.' }),
  caseSize: numberField({ required: 'Koli içi adedi girin.', int: true, min: 1, minMessage: 'Koli içi adet en az 1 olmalı.' }),
  isSample: z.boolean(),
  isActive: z.boolean(),
})

export const productSchema = z
  .object({
    name: z.string().trim().min(1, 'Ürün adı zorunludur.').max(200, 'Ürün adı en fazla 200 karakter olabilir.'),
    brandId: z.number().nullable(),
    categoryId: z.number().nullable(),
    gender: z.enum(['Unisex', 'Female', 'Male']),
    fragranceFamily: z
      .enum(fragranceFamilies as [FragranceFamily, ...FragranceFamily[]])
      .nullable()
      .refine((v) => v !== null, 'Koku ailesini seçin.'),
    description: z.string().trim().max(2000, 'Açıklama en fazla 2000 karakter olabilir.'),
    topNotes: z.string().trim().max(500, 'En fazla 500 karakter.'),
    heartNotes: z.string().trim().max(500, 'En fazla 500 karakter.'),
    baseNotes: z.string().trim().max(500, 'En fazla 500 karakter.'),
    isActive: z.boolean(),
    variants: z.array(variantSchema).min(1, 'En az bir varyant (örn. 100 ml) tanımlanmalı.'),
  })
  .superRefine((values, ctx) => {
    const skus = new Map<string, number>()
    const barcodes = new Map<string, number>()
    values.variants.forEach((v, index) => {
      const sku = effectiveSku(values.name, v).toUpperCase()
      if (!sku && v.volumeMl !== null) {
        ctx.addIssue({ code: 'custom', path: ['variants', index, 'sku'], message: 'SKU girin (ürün adından öneri üretilemedi).' })
      } else if (sku) {
        if (skus.has(sku)) ctx.addIssue({ code: 'custom', path: ['variants', index, 'sku'], message: 'Aynı SKU iki varyantta kullanılamaz.' })
        else skus.set(sku, index)
      }
      const barcode = v.barcode.trim()
      if (barcode) {
        if (barcodes.has(barcode)) ctx.addIssue({ code: 'custom', path: ['variants', index, 'barcode'], message: 'Aynı barkod iki varyantta kullanılamaz.' })
        else barcodes.set(barcode, index)
      }
    })
  })

/** Formun ham değerleri (seçilmemiş alanlar null olabilir). */
export type ProductFormInput = z.input<typeof productSchema>
/** Doğrulamadan geçmiş değerler. */
export type ProductFormValues = z.output<typeof productSchema>
export type VariantFormValues = ProductFormInput['variants'][number]

const TR_ASCII: Record<string, string> = { Ç: 'C', Ğ: 'G', İ: 'I', Ö: 'O', Ş: 'S', Ü: 'U', Â: 'A', Î: 'I', Û: 'U' }

/** Ürün adından SKU öneki: "Ocean Blue" → "OB", "Nour" → "NOU". */
export function skuPrefix(productName: string): string {
  const words = productName
    .toLocaleUpperCase('tr-TR')
    .replace(/[ÇĞİÖŞÜÂÎÛ]/g, (ch) => TR_ASCII[ch] ?? ch)
    .replace(/[^A-Z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return ''
  if (words.length === 1) return words[0].slice(0, 3)
  return words.slice(0, 3).map((w) => w[0]).join('')
}

/** SKU önerisi: "OB-100" (numune için "OB-100-N"). Ürün adı ya da hacim yoksa boş. */
export function suggestSku(productName: string, volumeMl: number | null, isSample: boolean): string {
  const prefix = skuPrefix(productName)
  if (!prefix || volumeMl === null) return ''
  return `${prefix}-${String(volumeMl)}${isSample ? '-N' : ''}`
}

export function effectiveSku(productName: string, v: Pick<VariantFormValues, 'sku' | 'volumeMl' | 'isSample'>): string {
  return v.sku.trim() || suggestSku(productName, v.volumeMl, v.isSample)
}

/** Varyant adı boşsa hacimden: "100 ml". */
export function suggestVariantName(volumeMl: number | null): string {
  return volumeMl === null ? '' : `${formatNumber(volumeMl, 1)} ml`
}

export function newVariant(defaults: { vatRate: number; caseSize: number }, volumeMl: number | null = null): VariantFormValues {
  return {
    variantId: null,
    name: '',
    sku: '',
    barcode: '',
    volumeMl,
    retailPrice: null,
    wholesalePrice: null,
    minWholesaleQuantity: 1,
    unitCost: null,
    vatRate: defaults.vatRate,
    minStock: 0,
    initialStock: 0,
    caseSize: defaults.caseSize,
    isSample: false,
    isActive: true,
  }
}

export function emptyProduct(defaults: { vatRate: number; caseSize: number }): ProductFormInput {
  return {
    name: '',
    brandId: null,
    categoryId: null,
    gender: 'Unisex',
    fragranceFamily: null,
    description: '',
    topNotes: '',
    heartNotes: '',
    baseNotes: '',
    isActive: true,
    variants: [newVariant(defaults)],
  }
}

export function productToForm(p: ProductDetail): ProductFormInput {
  return {
    name: p.name,
    brandId: p.brandId,
    categoryId: p.categoryId,
    gender: p.gender,
    fragranceFamily: p.fragranceFamily,
    description: p.description ?? '',
    topNotes: p.topNotes ?? '',
    heartNotes: p.heartNotes ?? '',
    baseNotes: p.baseNotes ?? '',
    isActive: p.isActive,
    variants: p.variants.map((v) => ({
      variantId: v.id,
      name: v.name,
      sku: v.sku,
      barcode: v.barcode ?? '',
      volumeMl: v.volumeMl,
      retailPrice: v.retailPrice,
      wholesalePrice: v.wholesalePrice,
      minWholesaleQuantity: v.minWholesaleQuantity,
      unitCost: v.unitCost,
      vatRate: v.vatRate,
      minStock: v.minStock,
      initialStock: 0,
      caseSize: v.caseSize,
      isSample: v.isSample,
      isActive: v.isActive,
    })),
  }
}

const orNull = (text: string) => (text.trim() ? text.trim() : null)

export function formToInput(values: ProductFormValues, imageUrl: string | null, canEditCost: boolean): ProductInput {
  return {
    name: values.name.trim(),
    brandId: values.brandId,
    categoryId: values.categoryId,
    gender: values.gender,
    fragranceFamily: values.fragranceFamily,
    description: orNull(values.description),
    topNotes: orNull(values.topNotes),
    heartNotes: orNull(values.heartNotes),
    baseNotes: orNull(values.baseNotes),
    imageUrl,
    isActive: values.isActive,
    variants: values.variants.map((v) => ({
      id: v.variantId,
      name: v.name.trim() || suggestVariantName(v.volumeMl),
      sku: effectiveSku(values.name, v).toUpperCase(),
      barcode: orNull(v.barcode),
      volumeMl: v.volumeMl ?? 0,
      retailPrice: v.retailPrice ?? 0,
      wholesalePrice: v.wholesalePrice ?? 0,
      minWholesaleQuantity: v.minWholesaleQuantity ?? 1,
      // Maliyet yalnızca maliyet görebilen kullanıcıda gönderilir; aksi hâlde sunucu mevcut maliyeti korur.
      unitCost: canEditCost ? v.unitCost : null,
      vatRate: v.vatRate ?? 0,
      minStock: v.minStock ?? 0,
      caseSize: v.caseSize ?? 1,
      isSample: v.isSample,
      isActive: v.isActive,
    })),
  }
}

/** KDV dahil fiyattan net fiyat ve (maliyet biliniyorsa) marj. Sunucu MarginMath ile aynı formül. */
export function marginPreview(retailPrice: number | null, vatRate: number | null, unitCost: number | null) {
  if (retailPrice === null || retailPrice <= 0) return null
  const net = Math.round((retailPrice / (1 + (vatRate ?? 0) / 100)) * 100) / 100
  const margin = unitCost !== null && net > 0 ? ((net - unitCost) / net) * 100 : null
  return { net, margin }
}
