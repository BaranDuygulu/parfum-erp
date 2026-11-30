import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { ApiError } from '@/lib/api'
import { portalApi } from '@/services'
import type { PortalCollectionInput, PortalSaleInput } from '@/types'

/**
 * Aracı portalının giden kutusu: internet yokken kaydedilen satış ve tahsilatlar telefonda (tarayıcı belleğinde) bekler,
 * bağlantı gelince aynı istek kimliğiyle (clientRequestId) gönderilir. Sunucu aynı kimliği ikinci kez işlemez; bu yüzden
 * tekrar gönderim mükerrer satış oluşturmaz.
 */
export type OutboxItem =
  | { id: string; kind: 'sale'; payload: PortalSaleInput; label: string; createdAt: string; error?: string }
  | { id: string; kind: 'collection'; payload: PortalCollectionInput; label: string; createdAt: string; error?: string }

const KEY = 'altayli.portal.outbox.v1'
const listeners = new Set<() => void>()
let cache: OutboxItem[] | null = null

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
  try {
    localStorage.setItem(KEY, JSON.stringify(items))
  } catch {
    // Depolama kapalıysa bekleyen kayıt yalnız bu sayfa açıkken tutulur.
  }
  listeners.forEach((l) => l())
}

export function enqueue(item: OutboxItem) {
  write([...read().filter((x) => x.id !== item.id), item])
}

export function discard(id: string) {
  write(read().filter((x) => x.id !== id))
}

/** Ağ hatası mı (sunucuya ulaşılamadı), yoksa sunucu işlemi reddetti mi? */
export function isNetworkError(e: unknown) {
  return !(e instanceof ApiError) || e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504
}

let flushing = false

/** Bekleyenleri sırayla gönderir. Sunucu reddederse (stok yetersiz vb.) kayıt hata mesajıyla kalır; kullanıcı siler ya da düzeltir. */
export async function flush(): Promise<{ sent: number; failed: number }> {
  if (flushing) return { sent: 0, failed: 0 }
  flushing = true
  let sent = 0
  let failed = 0
  try {
    for (const item of read()) {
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
  return { sent, failed }
}

export function useOutbox() {
  const items = useSyncExternalStore((l) => {
    listeners.add(l)
    return () => listeners.delete(l)
  }, read)
  const [online, setOnline] = useState(() => navigator.onLine)
  const run = useCallback(() => flush(), [])

  useEffect(() => {
    const up = () => {
      setOnline(true)
      void flush()
    }
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    const timer = window.setInterval(() => void flush(), 30_000)
    void flush()
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
      window.clearInterval(timer)
    }
  }, [])

  return { items, online, flush: run }
}
