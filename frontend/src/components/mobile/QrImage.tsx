import QRCode from 'qrcode'
import { useEffect, useState } from 'react'

/** Metni QR kod görseline çevirir (cihazda üretilir; dışarıya gönderilmez). */
export function QrImage({ value, size = 220, className }: { value: string; size?: number; className?: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    QRCode.toDataURL(value, { width: size, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(null))
    return () => {
      alive = false
    }
  }, [value, size])
  if (!src) return <div className={className} style={{ width: size, height: size }} />
  return <img src={src} width={size} height={size} alt="QR kod" className={className} />
}
