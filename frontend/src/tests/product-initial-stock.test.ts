import { describe, expect, it } from 'vitest'
import { emptyProduct, formToInput, productSchema } from '@/pages/products/components/product-form'

function validProduct(initialStock: number) {
  const value = emptyProduct({ vatRate: 20, caseSize: 24 })
  value.name = 'Ocean Blue'
  value.fragranceFamily = 'Aquatic'
  value.variants[0] = {
    ...value.variants[0],
    name: '100 ml',
    sku: 'OB-100',
    volumeMl: 100,
    retailPrice: 799,
    wholesalePrice: 550,
    unitCost: 218,
    minWholesaleQuantity: 1,
    minStock: 5,
    initialStock,
  }
  return value
}

describe('parfüm oluştururken başlangıç stoğu', () => {
  it('pozitif tam sayı başlangıç stoğunu kabul eder', () => {
    expect(productSchema.safeParse(validProduct(24)).success).toBe(true)
  })

  it('negatif ve kesirli stok miktarını reddeder', () => {
    expect(productSchema.safeParse(validProduct(-1)).success).toBe(false)
    expect(productSchema.safeParse(validProduct(1.5)).success).toBe(false)
  })

  it('başlangıç stoğu miktarını ürün API DTO’suna karıştırmaz', () => {
    const parsed = productSchema.parse(validProduct(24))
    const input = formToInput(parsed, null, true)
    expect(input.variants[0]).not.toHaveProperty('initialStock')
    expect(input.variants[0].sku).toBe('OB-100')
  })
})
