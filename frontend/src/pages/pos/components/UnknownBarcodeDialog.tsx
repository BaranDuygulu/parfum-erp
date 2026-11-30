import { useMutation } from '@tanstack/react-query'
import { Link2, Loader2, ScanBarcode } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { VariantPicker } from '@/components/forms/EntityPicker'
import { Field } from '@/components/forms/fields'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { P } from '@/lib/permissions'
import { invalidateBusinessData } from '@/lib/query'
import { variantsApi } from '@/services'
import type { VariantLookup } from '@/types'

/**
 * Tanımsız barkod okutulunca açılır: barkod mevcut bir ürüne bağlanır (ürünün ek barkodu olur) ve ürün sepete eklenir.
 * Yetkisi olmayan kullanıcıya ne yapması gerektiği anlatılır; barkod sessizce yok sayılmaz.
 */
export function UnknownBarcodeDialog({ code, warehouseId, onClose, onLinked }: {
  code: string | null
  warehouseId: number | null
  onClose: () => void
  onLinked: (variant: VariantLookup, multiplier: number) => void
}) {
  const { can } = useAuth()
  const canLink = can(P.ProductsManage)
  const [variant, setVariant] = useState<VariantLookup | null>(null)

  const link = useMutation({
    mutationFn: async () => {
      await variantsApi.addBarcode(variant!.id, { code: code!, multiplier: 1, description: 'Satış ekranında eşleştirildi' })
      return variantsApi.byBarcode(code!, warehouseId)
    },
    onSuccess: async (found) => {
      toast.success(`Barkod ${found.variant.displayName} ürününe bağlandı.`)
      await invalidateBusinessData()
      onLinked(found.variant, found.multiplier)
      setVariant(null)
    },
    onError: (e) => toast.error(errorMessage(e)),
  })

  const close = () => {
    if (link.isPending) return
    setVariant(null)
    onClose()
  }

  return (
    <Dialog open={!!code} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ScanBarcode className="size-5 text-gold" /> Bu barkod tanımlı değil</DialogTitle>
          <DialogDescription>
            Okutulan barkod: <span className="font-mono font-semibold text-foreground">{code}</span>
          </DialogDescription>
        </DialogHeader>

        {canLink ? (
          <div className="space-y-3 text-sm">
            <p>Bu barkod hangi ürüne ait? Ürünü seçin; barkod o ürüne eklenir ve ürün sepete konur. Bir sonraki okutmada doğrudan bulunur.</p>
            <Field label="Ürün">
              <VariantPicker
                warehouseId={warehouseId}
                value={variant?.id ?? null}
                selectedLabel={variant?.displayName}
                onChange={setVariant}
                placeholder="Ürün adı, SKU ya da mevcut barkod ile arayın"
              />
            </Field>
            <p className="text-xs text-muted-foreground">
              Ürün sistemde hiç yoksa önce Ürünler ekranından ekleyin. Çok sayıda eski barkod için Barkod İşlemleri → İçe aktarma kullanın.
            </p>
          </div>
        ) : (
          <Alert>
            <AlertDescription>
              Barkodu bir ürüne bağlama yetkiniz yok. Ürünü listeden adıyla arayıp sepete ekleyebilirsiniz; barkodun tanımlanması için
              yöneticiye bu kodu iletin: <span className="font-mono font-semibold">{code}</span>
            </AlertDescription>
          </Alert>
        )}

        <DialogFooter>
          <Button variant="outline" size="lg" onClick={close} disabled={link.isPending}>Vazgeç</Button>
          {canLink && (
            <Button size="lg" onClick={() => link.mutate()} disabled={!variant || link.isPending}>
              {link.isPending ? <Loader2 className="animate-spin" /> : <Link2 />} Bağla ve sepete ekle
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
