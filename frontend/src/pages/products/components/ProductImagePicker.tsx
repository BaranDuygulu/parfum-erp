import { ImagePlus, RotateCcw, Trash2, Upload } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface ImageSelection {
  /** Kaydettikten sonra yüklenecek yeni dosya. */
  file: File | null
  /** Mevcut görsel kaldırılacak mı? */
  removed: boolean
}

const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp']
const MAX_BYTES = 5 * 1024 * 1024

interface ProductImagePickerProps {
  productName: string
  currentUrl: string | null
  value: ImageSelection
  onChange: (value: ImageSelection) => void
  disabled?: boolean
}

/** Ürün görseli seçimi: sürükle-bırak ya da dosya seç, önizleme, kaldır. Yükleme kayıttan sonra yapılır. */
export function ProductImagePicker({ productName, currentUrl, value, onChange, disabled }: ProductImagePickerProps) {
  const inputId = useId()
  const [dragging, setDragging] = useState(false)
  // Önizleme adresi dosya seçilirken oluşturulur; yeni seçimde ve bileşen kalkarken serbest bırakılır.
  const [previewState, setPreviewState] = useState<{ file: File; url: string } | null>(null)
  const urlRef = useRef<string | null>(null)
  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    },
    [],
  )
  const preview = value.file && previewState?.file === value.file ? previewState.url : null

  const shown = preview ?? (!value.removed ? currentUrl : null)

  const pick = (file: File | undefined) => {
    if (!file) return
    if (!ACCEPTED.includes(file.type)) {
      toast.error('Yalnızca PNG, JPG veya WEBP görsel yükleyebilirsiniz.')
      return
    }
    if (file.size > MAX_BYTES) {
      toast.error(`Görsel en fazla 5 MB olabilir (seçilen: ${(file.size / 1024 / 1024).toFixed(1).replace('.', ',')} MB).`)
      return
    }
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    const url = URL.createObjectURL(file)
    urlRef.current = url
    setPreviewState({ file, url })
    onChange({ file, removed: false })
  }

  return (
    <div className="space-y-3">
      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          if (!disabled) pick(e.dataTransfer.files?.[0])
        }}
        className={cn(
          'group relative flex aspect-square w-full cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed bg-surface/60 transition-colors',
          dragging && 'border-gold bg-gold-soft',
          disabled && 'cursor-not-allowed opacity-60',
        )}
      >
        {shown ? (
          <>
            <img src={shown} alt={productName || 'Ürün görseli'} className="size-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-foreground/60 py-2 text-xs font-medium text-background opacity-0 transition-opacity group-hover:opacity-100">
              <Upload className="size-3.5" /> Değiştir
            </span>
          </>
        ) : (
          <span className="flex flex-col items-center gap-2 px-6 text-center text-sm text-muted-foreground">
            <span className="flex size-12 items-center justify-center rounded-full bg-card shadow-soft">
              <ImagePlus className="size-5" />
            </span>
            <span>
              <span className="font-medium text-foreground">Görsel seçin</span> ya da buraya sürükleyin
            </span>
            <span className="text-xs">PNG, JPG veya WEBP · en fazla 5 MB</span>
          </span>
        )}
        <input
          id={inputId}
          type="file"
          accept={ACCEPTED.join(',')}
          className="sr-only"
          disabled={disabled}
          onChange={(e) => {
            pick(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </label>

      {(value.file || value.removed || currentUrl) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="min-w-0 truncate">
            {value.file ? `Yeni: ${value.file.name} — kaydedince yüklenir` : value.removed ? 'Görsel kaydedince kaldırılacak' : 'Mevcut görsel'}
          </span>
          <div className="flex gap-1">
            {(value.file || value.removed) && (
              <Button type="button" variant="ghost" size="xs" onClick={() => onChange({ file: null, removed: false })}>
                <RotateCcw /> Geri al
              </Button>
            )}
            {!value.removed && (value.file || currentUrl) && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="hover:text-danger"
                onClick={() => onChange({ file: null, removed: !!currentUrl })}
              >
                <Trash2 /> Kaldır
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
