import { Capacitor } from '@capacitor/core'

/**
 * Çalışma ortamı: tarayıcı / masaüstü penceresi (sunucuyla aynı adres) ya da Android uygulaması (sunucu adresi bağlantı ayarından gelir).
 * Android'de API istekleri yerel ağ (mağaza Wi-Fi'ı, https + parmak izi) ya da uzak adres (Cloudflare, https) üzerinden yapılır.
 */
export const isNativeApp = (): boolean => Capacitor.isNativePlatform()

let apiBase = ''

/** API'nin kök adresi: web'de '' (aynı adres), uygulamada seçilen sunucu (ör. https://erp.alanadiniz.com). */
export function getApiBase(): string {
  return apiBase
}

export function setApiBase(base: string) {
  apiBase = base.replace(/\/+$/, '')
}

/** Sunucudaki göreli dosya adresini (ör. /uploads/products/a.webp) uygulamada tam adrese çevirir. */
export function assetUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined
  if (/^(https?:|data:|blob:)/i.test(path)) return path
  return `${apiBase}${path.startsWith('/') ? '' : '/'}${path}`
}

/** Adresi normalleştirir: boşluk/sondaki / temizlenir, şema yoksa https eklenir. Geçersizse null. */
export function normalizeServerUrl(input: string): string | null {
  let text = input.trim()
  if (!text) return null
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:') return null // uygulama yalnız güvenli bağlantı kullanır
    if (!url.hostname) return null
    return `${url.protocol}//${url.host}`
  } catch {
    return null
  }
}

/** Sertifika parmak izi: ayraç ve boşluklar atılır, büyük harf (64 onaltılık karakter). */
export function normalizeFingerprint(input: string | null | undefined): string | null {
  const hex = (input ?? '').replace(/[^0-9a-f]/gi, '').toUpperCase()
  return hex.length === 64 ? hex : null
}

/** Parmak izini okunur gruplar hâlinde gösterir: AB12 CD34 … */
export function formatFingerprint(fp: string | null | undefined): string {
  return (fp ?? '').replace(/(.{4})/g, '$1 ').trim()
}
