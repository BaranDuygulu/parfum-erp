import { Network } from '@capacitor/network'
import { Preferences } from '@capacitor/preferences'
import { registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { isNativeApp, normalizeFingerprint, normalizeServerUrl, setApiBase } from '@/lib/platform'
import { mobileApi } from '@/services'

/**
 * Android uygulamasının sunucu bağlantısı. İki adres desteklenir:
 *  - Yerel ağ (mağaza Wi-Fi'ı): https://192.168.x.x:5443 — kendinden imzalı sertifika, SHA-256 parmak iziyle doğrulanır.
 *  - Uzak (internet): Cloudflare Tunnel https adresi — normal (güvenilir) sertifika.
 * Uygulama önce yerel ağı (hızlı, internet gerektirmez), olmazsa uzak adresi dener. Hiçbiri yanıt vermezse "bağlantı yok" gösterilir;
 * bu durumda ana bilgisayar kapalı, internet yok ya da sunucu/tünel çalışmıyor olabilir.
 */

export interface ConnectionConfig {
  lanUrls: string[]
  remoteUrl: string | null
  fingerprint: string | null
}

export type ConnectionMode = 'lan' | 'remote' | 'offline' | 'unconfigured' | 'checking'

export interface ConnectionState {
  mode: ConnectionMode
  baseUrl: string | null
  lastOkAt: string | null
  message: string | null
}

/** Yerel (Java) eklenti: kendinden imzalı yerel ağ sertifikasını parmak iziyle güvenilir kılar ve sertifikayı okur. */
interface AltayliNetPlugin {
  setPins(options: { pins: string[] }): Promise<void>
  probe(options: { url: string }): Promise<{ fingerprint: string | null; trusted: boolean; error?: string }>
}
export const AltayliNet = registerPlugin<AltayliNetPlugin>('AltayliNet')

const STORAGE_KEY = 'altayli.connection.v1'
const empty: ConnectionConfig = { lanUrls: [], remoteUrl: null, fingerprint: null }

let config: ConnectionConfig = empty
let state: ConnectionState = { mode: isNativeApp() ? 'unconfigured' : 'remote', baseUrl: '', lastOkAt: null, message: null }
const listeners = new Set<() => void>()
let checking: Promise<ConnectionState> | null = null

function emit(next: Partial<ConnectionState>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

export function connectionState(): ConnectionState {
  return state
}

export function connectionConfig(): ConnectionConfig {
  return config
}

export function isConfigured(c: ConnectionConfig = config): boolean {
  return c.lanUrls.length > 0 || !!c.remoteUrl
}

export function useConnection(): ConnectionState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

/** Ayarı doğrular: adresler https olmalı; yerel ağ adresi için parmak izi zorunlu. */
export function sanitize(input: Partial<ConnectionConfig>): ConnectionConfig {
  const lanUrls = (input.lanUrls ?? []).map((u) => normalizeServerUrl(u)).filter((u): u is string => !!u)
  const remoteUrl = input.remoteUrl ? normalizeServerUrl(input.remoteUrl) : null
  const fingerprint = normalizeFingerprint(input.fingerprint)
  return { lanUrls: fingerprint ? Array.from(new Set(lanUrls)) : [], remoteUrl, fingerprint }
}

/**
 * Masaüstündeki QR kodun içeriği: altayli://baglan?r=<uzak>&l=<yerel1,yerel2>&fp=<parmak izi>
 * (yalnız adres ve sertifika parmak izi — şifre ya da anahtar içermez).
 */
export function parseConnectionQr(text: string): ConnectionConfig | null {
  try {
    const url = new URL(text.trim())
    if (url.protocol !== 'altayli:') return null
    const p = url.searchParams
    const cfg = sanitize({ remoteUrl: p.get('r'), lanUrls: (p.get('l') ?? '').split(',').filter(Boolean), fingerprint: p.get('fp') })
    return isConfigured(cfg) ? cfg : null
  } catch {
    return null
  }
}

export function buildConnectionQr(c: { remoteUrl?: string | null; lanUrls?: string[]; fingerprint?: string | null }): string {
  const p = new URLSearchParams()
  if (c.remoteUrl) p.set('r', c.remoteUrl)
  if (c.lanUrls?.length && c.fingerprint) {
    p.set('l', c.lanUrls.join(','))
    p.set('fp', c.fingerprint)
  }
  return `altayli://baglan?${p.toString()}`
}

/**
 * Yerel ağ sertifikası: WebView, kendinden imzalı sertifikayı bir resim isteğinde (yerel eklentideki parmak izi denetimiyle)
 * kabul eder ve bu kararı o adres için hatırlar; sonraki API istekleri (fetch) aynı sertifikayla çalışır.
 */
function primeCertificate(base: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image()
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(done, timeoutMs)
    img.onload = done
    img.onerror = done
    img.src = `${base}/brand/altayli-amblem.png?t=${Date.now()}`
  })
}

async function healthy(base: string, timeoutMs: number, lan = false): Promise<boolean> {
  if (lan) await primeCertificate(base, Math.min(timeoutMs, 2500))
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${base}/health`, { signal: controller.signal, cache: 'no-store' })
    if (!response.ok) return false
    const body = (await response.json()) as { app?: string }
    return body.app === 'ParfumERP'
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/** Ulaşılabilir adresi seçer: önce yerel ağ (2 sn), sonra uzak (8 sn). */
export function checkConnection(): Promise<ConnectionState> {
  if (!isNativeApp()) return Promise.resolve(state)
  checking ??= (async () => {
    if (!isConfigured()) {
      emit({ mode: 'unconfigured', baseUrl: null, message: 'Sunucu bağlantısı ayarlanmadı.' })
      return state
    }
    emit({ mode: state.baseUrl ? state.mode : 'checking' })
    for (const lan of config.lanUrls) {
      if (await healthy(lan, 2500, true)) {
        setApiBase(lan)
        emit({ mode: 'lan', baseUrl: lan, lastOkAt: new Date().toISOString(), message: null })
        return state
      }
    }
    if (config.remoteUrl && (await healthy(config.remoteUrl, 8000))) {
      setApiBase(config.remoteUrl)
      emit({ mode: 'remote', baseUrl: config.remoteUrl, lastOkAt: new Date().toISOString(), message: null })
      return state
    }
    const net = await Network.getStatus().catch(() => ({ connected: true }))
    emit({
      mode: 'offline',
      message: net.connected
        ? 'Sunucuya ulaşılamıyor. Ana bilgisayar kapalı olabilir, programın sunucusu ya da uzak erişim (tünel) çalışmıyor olabilir.'
        : 'İnternet / Wi-Fi bağlantısı yok.',
    })
    return state
  })().finally(() => {
    checking = null
  })
  return checking
}

/** Uygulama açılışında: kayıtlı ayarı yükler, sertifika parmak izini yerel eklentiye verir ve bağlantıyı seçer. */
export async function initConnection(): Promise<void> {
  if (!isNativeApp()) return
  const { value } = await Preferences.get({ key: STORAGE_KEY })
  if (value) {
    try {
      config = sanitize(JSON.parse(value) as ConnectionConfig)
    } catch {
      config = empty
    }
  }
  await AltayliNet.setPins({ pins: config.fingerprint ? [config.fingerprint] : [] }).catch(() => {})
  // Ağ değişince (Wi-Fi ↔ mobil veri) en uygun adres yeniden seçilir.
  void Network.addListener('networkStatusChange', () => void checkConnection())
  await checkConnection()
}

export async function saveConnection(next: ConnectionConfig): Promise<ConnectionState> {
  config = sanitize(next)
  await Preferences.set({ key: STORAGE_KEY, value: JSON.stringify(config) })
  await AltayliNet.setPins({ pins: config.fingerprint ? [config.fingerprint] : [] }).catch(() => {})
  return checkConnection()
}

/** Sunucunun bildirdiği güncel adresleri (yerel ağ IP'si değişmiş olabilir) kaydeder. Parmak izi değişmişse otomatik kabul edilmez. */
export async function mergeServerConnection(server: { lanUrls: string[]; lanFingerprint: string | null; publicUrl: string | null }) {
  if (!isNativeApp()) return
  const fp = normalizeFingerprint(server.lanFingerprint)
  const sameCert = !config.fingerprint || !fp || fp === config.fingerprint
  const next = sanitize({
    remoteUrl: server.publicUrl ?? config.remoteUrl,
    lanUrls: sameCert && fp ? server.lanUrls : config.lanUrls,
    fingerprint: sameCert ? (fp ?? config.fingerprint) : config.fingerprint,
  })
  if (JSON.stringify(next) !== JSON.stringify(config)) {
    config = next
    await Preferences.set({ key: STORAGE_KEY, value: JSON.stringify(config) })
    await AltayliNet.setPins({ pins: config.fingerprint ? [config.fingerprint] : [] }).catch(() => {})
  }
}

/** Oturum açıldıktan sonra: sunucunun güncel yerel ağ / uzak adreslerini alır (IP değişmiş olabilir). */
export async function syncServerConnection(): Promise<void> {
  if (!isNativeApp()) return
  try {
    const server = await mobileApi.connection()
    await mergeServerConnection(server)
  } catch {
    /* sunucu eski sürüm ya da çevrimdışı */
  }
}