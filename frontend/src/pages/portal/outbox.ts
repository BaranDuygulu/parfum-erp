import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError } from '@/lib/api'
import { checkConnection, connectionState, useConnection } from '@/lib/connection'
import { clientInfo } from '@/lib/native-session'
import { isNativeApp } from '@/lib/platform'
import { mobileApi, portalApi } from '@/services'
import type { PortalCollectionInput, PortalSaleInput } from '@/types'

/**
 * Aracı portalının giden kutusu: internet yokken kaydedilen satış ve tahsilatlar telefonda (tarayıcı belleğinde) bekler,
 * bağlantı gelince aynı istek kimliğiyle (clientRequestId) gönderilir. Sunucu aynı kimliği ikinci kez işlemez; bu yüzden
 * tekrar gönderim mükerrer satış oluşturmaz.
 */
export type OutboxItem =
  | { id: string; kind: 'sale'; payload: PortalSaleInput; label: string; createdAt: string; error?: string; ownerId?: number }
  | { id: string; kind: 'collection'; payload: PortalCollectionInput; label: string; createdAt: string; error?: string; ownerId?: number }

const KEY = 'altayli.portal.outbox.v1'
const listeners = new Set<() => void>()
let cache: OutboxItem[] | null = null
// Aynı telefonda farklı aracı hesabıyla giriş yapılırsa her hesap yalnız kendi bekleyen kayıtlarını görür ve gönderir.
let owner: number | null = null
let mineCache: OutboxItem[] | null = null

function mine(): OutboxItem[] {
  mineCache ??= read().filter((x) => x.ownerId === undefined || x.ownerId === owner)
  return mineCache
}

export function setOutboxOwner(userId: number | null) {
  if (owner === userId) return
  // Portal kabuğu çizilirken (alt sayfalardan önce) çağrılır; dinleyicileri tetiklemeden önbelleği sıfırlamak yeterli.
  owner = userId
  mineCache = null
}

function read(): OutboxItem[] {
  if (cache) return cache
  try {
    cache = JSON.parse(localStorage.getItem(KEY) ?? '[]') as OutboxItem[]
  } catch {
    cache = []
  }
  return cache
}

function write(items: OutboxItem[]) {
  cache = items
  mineCache = null
  try {
    localStorage.setItem(KEY, JSON.stringify(items))
  } catch {
    // Depolama kapalıysa bekleyen kayıt yalnız bu sayfa açıkken tutulur.
  }
  listeners.forEach((l) => l())
}

export function enqueue(item: OutboxItem) {
  write([...read().filter((x) => x.id !== item.id), { ...item, ownerId: item.ownerId ?? owner ?? undefined }])
}

export function discard(id: string) {
  write(read().filter((x) => x.id !== id))
}

/** Ağ hatası mı (sunucuya ulaşılamadı), yoksa sunucu işlemi reddetti mi? */
export function isNetworkError(e: unknown) {
  // 401: oturum yenilenemedi (kullanıcı tekrar giriş yapınca gönderilir) — kayıt reddedilmiş sayılmaz.
  return !(e instanceof ApiError) || e.status === 0 || e.status === 401 || e.status === 502 || e.status === 503 || e.status === 504
}

const SYNC_KEY = 'altayli.portal.lastSync.v1'

/** Son başarılı eşitleme (gönderim ya da sunucuyla yoklama) zamanı. */
export function lastSyncAt(): string | null {
  try {
    return localStorage.getItem(SYNC_KEY)
  } catch {
    return null
  }
}

function markSynced() {
  try {
    localStorage.setItem(SYNC_KEY, new Date().toISOString())
  } catch {
    /* depolama kapalı */
  }
  listeners.forEach((l) => l())
}

/** Sunucuya bekleyen / hatalı kayıt sayısını bildirir (yönetici masaüstünde telefonları görür). */
export async function heartbeat() {
  const items = mine()
  const failed = items.filter((x) => x.error).length
  const info = await clientInfo()
  await mobileApi.heartbeat({ pending: items.length - failed, failed, appVersion: info.appVersion, deviceName: info.deviceName })
  markSynced()
}

let flushing = false

/** Bekleyenleri sırayla gönderir. Sunucu reddederse (stok yetersiz vb.) kayıt hata mesajıyla kalır; kullanıcı siler ya da düzeltir. */
export async function flush(): Promise<{ sent: number; failed: number }> {
  if (flushing) return { sent: 0, failed: 0 }
  flushing = true
  let sent = 0
  let failed = 0
  try {
    if (mine().length === 0) return { sent, failed }
    // Uygulamada: sunucu adresi (yerel ağ / uzak) seçilmemişse önce bağlantı denenir.
    if (isNativeApp() && connectionState().mode !== 'lan' && connectionState().mode !== 'remote') {
      const s = await checkConnection()
      if (s.mode !== 'lan' && s.mode !== 'remote') return { sent, failed }
    }
    for (const item of mine()) {
      try {
        if (item.kind === 'sale') await portalApi.createSale(item.payload)
        else await portalApi.createCollection(item.payload)
        discard(item.id)
        sent++
      } catch (e) {
        if (isNetworkError(e)) break
        failed++
        write(read().map((x) => (x.id === item.id ? { ...x, error: e instanceof Error ? e.message : 'Gönderilemedi' } : x)))
      }
    }
  } finally {
    flushing = false
  }
  if (sent > 0) {
    markSynced()
    void heartbeat().catch(() => {})
  }
  return { sent, failed }
}

export function useOutbox() {
  const items = useSyncExternalStore((l) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }, mine)
  const synced = useSyncExternalStore((l) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }, lastSyncAt)
  const connection = useConnection()
  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine)
  // Uygulamada "çevrimiçi" = sunucuya (yerel ağ ya da uzak) ulaşılıyor; tarayıcıda işletim sisteminin bağlantı bilgisi.
  const online = isNativeApp() ? connection.mode === 'lan' || connection.mode === 'remote' || connection.mode === 'checking' : browserOnline
  const run = useCallback(() => flush(), [])

  // Bağlantı geri gelince (ör. mağaza Wi-Fi'ına dönüş) bekleyenler hemen gönderilir.
  useEffect(() => {
    if (online) void flush()
  }, [online])

  useEffect(() => {
    const up = () => {
      setBrowserOnline(true)
      void flush()
    }
    const down = () => setBrowserOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    const timer = window.setInterval(() => void flush(), 30_000)
    // Yoklama: yöneticinin masaüstünde telefonun son görülme / bekleyen kayıt bilgisi güncel kalsın.
    const beat = window.setInterval(() => void heartbeat().catch(() => {}), 60_000)
    void flush()
    void heartbeat().catch(() => {})
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
      window.clearInterval(timer)
      window.clearInterval(beat)
    }
  }, [])

  return { items, online, flush: run, lastSyncAt: synced, connection }
}