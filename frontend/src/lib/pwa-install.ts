/**
 * Telefona yükleme (PWA). Android Chrome, sayfa yüklenince bir kez "beforeinstallprompt" olayı gönderir; bu olay saklanırsa
 * "Telefona yükle" düğmesi Chrome'un kendi yükleme penceresini açabilir. Olay, sayfa açılır açılmaz yakalanmalıdır (main.tsx).
 * APK ya da mağaza yoktur: yüklenen uygulama, programın kendi adresini tam ekran açan bir kısayoldur.
 */

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

export function captureInstallPrompt() {
  if (typeof window === 'undefined') return
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // Chrome'un kendi küçük çubuğu yerine bizim düğmemiz kullanılır.
    deferred = e as InstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferred = null
    notify()
  })
}

export function subscribeInstall(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Chrome yükleme penceresini şu an açabilir mi? */
export const canPromptInstall = () => deferred !== null

/** Chrome'un yükleme penceresini açar. Sonuç: kullanıcı yükledi mi? */
export async function promptInstall(): Promise<boolean> {
  if (!deferred) return false
  const event = deferred
  deferred = null
  await event.prompt()
  const choice = await event.userChoice
  if (choice.outcome === 'accepted') installed = true
  notify()
  return choice.outcome === 'accepted'
}

/** Uygulama ana ekrandan (yüklü hâliyle) mi açıldı ya da az önce yüklendi mi? */
export const isInstalled = () =>
  installed || window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true

export const isAndroid = () => /android/i.test(navigator.userAgent)
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
export const isMobile = () => isAndroid() || isIos()
/** Telefona yükleme yalnız güvenli (https) adreste mümkündür; 127.0.0.1 / localhost yalnız bu bilgisayardır. */
export const isSecureAddress = () => window.isSecureContext && !/^(127\.|localhost$|\[::1\]$)/.test(window.location.hostname)
/**
 * Aracıya gönderilecek "telefona yükle" bağlantısı. Yalnız https ile başlayan bir sunucu adresinden üretilir (telefona yükleme
 * güvenli adres ister); geçersizse null. Sondaki "/" ve boşluklar temizlenir, adresin kendi yolu atılır.
 */
export function phoneInstallLink(base: string): string | null {
  const match = /^\s*(https:\/\/[^\s/?#]+)/i.exec(base)
  return match ? `${match[1]}/telefona-yukle` : null
}

export const isLocalAddress = () => /^(127\.|localhost$|\[::1\]$)/.test(window.location.hostname)
