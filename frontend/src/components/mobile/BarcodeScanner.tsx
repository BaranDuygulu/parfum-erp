import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser'
import { BarcodeFormat, DecodeHintType } from '@zxing/library'
import { CameraOff, Flashlight, Loader2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { isValidEan, PRODUCT_FORMATS } from '@/lib/barcode'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onDetected: (text: string, format: BarcodeFormat) => void
  title?: string
  description?: string
  formats?: BarcodeFormat[]
  /** Kamera açılamazsa elle giriş kutusu gösterilir. */
  allowManual?: boolean
}

/**
 * Kamerayla barkod / QR okuma (telefonun arka kamerası). Uygulamada kamera izni Android tarafından sorulur;
 * izin verilmezse ya da kamera yoksa barkod elle yazılabilir.
 */
export function BarcodeScanner({ open, onOpenChange, onDetected, title = 'Barkod okut', description, formats = PRODUCT_FORMATS, allowManual = true }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting')
  const [error, setError] = useState<string | null>(null)
  const [torch, setTorch] = useState(false)
  const [manual, setManual] = useState('')
  const [torchSupported, setTorchSupported] = useState(false)
  const detectedRef = useRef(onDetected)
  useEffect(() => {
    detectedRef.current = onDetected
  }, [onDetected])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    let last = ''
    let lastAt = 0
    const hints = new Map<DecodeHintType, unknown>([
      [DecodeHintType.POSSIBLE_FORMATS, formats],
      [DecodeHintType.TRY_HARDER, true],
    ])
    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 })
    const start = async () => {
      // Video öğesi iletişim kutusu açıldıktan sonra oluşur.
      await new Promise((r) => setTimeout(r, 50))
      if (cancelled || !videoRef.current) return
      try {
        const controls = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
          videoRef.current,
          (result) => {
            if (!result || cancelled) return
            const text = result.getText().trim()
            const format = result.getBarcodeFormat()
            if ((format === BarcodeFormat.EAN_13 || format === BarcodeFormat.EAN_8) && !isValidEan(text)) return
            // Aynı kod art arda okunursa bir kez işlenir.
            const now = Date.now()
            if (text === last && now - lastAt < 2000) return
            last = text
            lastAt = now
            navigator.vibrate?.(60)
            detectedRef.current(text, format)
          },
        )
        if (cancelled) controls.stop()
        else {
          controlsRef.current = controls
          setTorchSupported(!!controls.switchTorch)
          setStatus('scanning')
        }
      } catch (e) {
        if (cancelled) return
        setStatus('error')
        const name = e instanceof DOMException ? e.name : ''
        setError(
          name === 'NotAllowedError'
            ? 'Kamera izni verilmedi. Telefon ayarlarından uygulamaya kamera izni verin ya da barkodu elle yazın.'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'Kamera bulunamadı. Barkodu elle yazabilirsiniz.'
              : !window.isSecureContext
                ? 'Kamera yalnız güvenli (https) bağlantıda açılabilir. Barkodu elle yazabilirsiniz.'
                : 'Kamera açılamadı. Barkodu elle yazabilirsiniz.',
        )
      }
    }
    void start()
    return () => {
      cancelled = true
      controlsRef.current?.stop()
      controlsRef.current = null
      setTorch(false)
      setTorchSupported(false)
      setStatus('starting')
      setError(null)
    }
  }, [open, formats])

  const toggleTorch = async () => {
    const controls = controlsRef.current
    if (!controls?.switchTorch) return
    try {
      await controls.switchTorch(!torch)
      setTorch(!torch)
    } catch {
      /* fener desteklenmiyor */
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md gap-3 p-4">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description ?? 'Barkodu çerçevenin ortasına getirin; okununca otomatik eklenir.'}</DialogDescription>
        </DialogHeader>
        <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-black">
          <video ref={videoRef} className="size-full object-cover" muted playsInline />
          {status === 'scanning' && <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-danger/80 shadow-[0_0_8px_rgba(255,0,0,0.7)]" />}
          {status === 'starting' && (
            <div className="absolute inset-0 flex items-center justify-center text-white"><Loader2 className="size-6 animate-spin" /> <span className="ml-2 text-sm">Kamera açılıyor…</span></div>
          )}
          {status === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-white">
              <CameraOff className="size-8" />
              {error}
            </div>
          )}
          {status === 'scanning' && torchSupported && (
            <Button size="icon" variant="secondary" className="absolute right-2 bottom-2" onClick={() => void toggleTorch()} aria-label="Fener">
              <Flashlight className={torch ? 'text-gold' : ''} />
            </Button>
          )}
        </div>
        {allowManual && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const code = manual.trim()
              if (!code) return
              setManual('')
              detectedRef.current(code, BarcodeFormat.CODE_128)
            }}
          >
            <Input value={manual} onChange={(e) => setManual(e.target.value)} inputMode="numeric" placeholder="Barkodu elle yazın" className="h-11" />
            <Button type="submit" className="h-11">Ekle</Button>
          </form>
        )}
        <Button variant="outline" onClick={() => onOpenChange(false)}><X /> Kapat</Button>
      </DialogContent>
    </Dialog>
  )
}
