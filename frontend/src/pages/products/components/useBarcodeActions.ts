import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { errorMessage } from '@/lib/api'
import { invalidateBusinessData } from '@/lib/query'
import { variantsApi } from '@/services'
import type { BarcodeInput } from '@/types'

/** Varyant barkod işlemleri (EAN-13 üret, ek barkod ekle/sil); başarıda ürün verisi tazelenir. */
export function useBarcodeActions() {
  const generate = useMutation({
    mutationFn: (variantId: number) => variantsApi.generateBarcode(variantId),
    onSuccess: async (result) => {
      toast.success('EAN-13 barkod üretildi.', { description: result.barcode })
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const add = useMutation({
    mutationFn: ({ variantId, input }: { variantId: number; input: BarcodeInput }) => variantsApi.addBarcode(variantId, input),
    onSuccess: async (barcode) => {
      toast.success('Ek barkod eklendi.', { description: `${barcode.code} · ×${barcode.multiplier}` })
      await invalidateBusinessData()
    },
  })

  const remove = useMutation({
    mutationFn: ({ variantId, barcodeId }: { variantId: number; barcodeId: number }) => variantsApi.removeBarcode(variantId, barcodeId),
    onSuccess: async () => {
      toast.success('Barkod silindi.')
      await invalidateBusinessData()
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  return { generate, add, remove }
}
