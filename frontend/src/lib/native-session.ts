import { App } from '@capacitor/app'
import { Preferences } from '@capacitor/preferences'
import { isNativeApp } from '@/lib/platform'

/**
 * Android uygulamasının oturum bilgisi. Web'de yenileme anahtarı httpOnly çerezdedir; uygulamada çerez yerine
 * sunucunun gövdede verdiği yenileme anahtarı saklanır:
 *  - "Beni hatırla" açıksa cihazda (uygulamanın özel deposu, yedeklemeye dahil edilmez),
 *  - kapalıysa yalnız bellekte (uygulama kapanınca oturum biter).
 * Telefon kaybolursa yönetici masaüstünden bu cihazın oturumunu kapatabilir; anahtar sunucuda geçersiz olur.
 */

const KEY = 'altayli.session.v1'
let memoryToken: string | null = null
let remember = true

export interface ClientInfo {
  client: 'android' | 'web'
  deviceName: string | null
  appVersion: string | null
}

let cachedInfo: ClientInfo | null = null

export async function clientInfo(): Promise<ClientInfo> {
  if (!isNativeApp()) return { client: 'web', deviceName: null, appVersion: null }
  if (cachedInfo) return cachedInfo
  let appVersion: string | null = null
  try {
    const info = await App.getInfo()
    appVersion = `${info.version} (${info.build})`
  } catch {
    /* sürüm okunamadı */
  }
  // Ör. "Mozilla/5.0 (Linux; Android 14; SM-A546E Build/...)" → "SM-A546E · Android 14"
  const ua = navigator.userAgent
  const match = /Android\s+([\d.]+);\s*([^;)]+?)(?:\s+Build\/|\))/i.exec(ua)
  const deviceName = match ? `${match[2].trim()} · Android ${match[1]}` : 'Android'
  cachedInfo = { client: 'android', deviceName: deviceName.slice(0, 120), appVersion }
  return cachedInfo
}

export async function loadRefreshToken(): Promise<string | null> {
  if (!isNativeApp()) return null
  if (memoryToken) return memoryToken
  const { value } = await Preferences.get({ key: KEY })
  memoryToken = value
  return value
}

export async function storeRefreshToken(token: string | null | undefined, rememberMe?: boolean) {
  if (!isNativeApp()) return
  if (rememberMe !== undefined) remember = rememberMe
  memoryToken = token ?? null
  if (token && remember) await Preferences.set({ key: KEY, value: token })
  else await Preferences.remove({ key: KEY })
}

export async function clearRefreshToken() {
  memoryToken = null
  if (isNativeApp()) await Preferences.remove({ key: KEY })
}
