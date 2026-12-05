import { useQuery } from '@tanstack/react-query'
import { getApiBase } from '@/lib/platform'
import { mobileAdminApi, mobileApi } from '@/services'

/** Sihirbazın sunucu / mobil adımlarının ortak verisi (gerçek istekler: /health, /api/mobile/info, bağlantı durumu). */
async function health(): Promise<{ ok: boolean; ms: number }> {
  const start = performance.now()
  try {
    const r = await fetch(`${getApiBase()}/health`, { cache: 'no-store' })
    const body = (await r.json()) as { app?: string }
    return { ok: r.ok && body.app === 'ParfumERP', ms: Math.round(performance.now() - start) }
  } catch {
    return { ok: false, ms: Math.round(performance.now() - start) }
  }
}

export function useMobileSetupData() {
  const h = useQuery({ queryKey: ['setup', 'health'], queryFn: health, retry: false })
  const info = useQuery({ queryKey: ['mobile', 'info'], queryFn: mobileApi.info, retry: false })
  const connection = useQuery({ queryKey: ['mobile-admin', 'connection'], queryFn: mobileAdminApi.connection, retry: false, refetchInterval: 10_000 })
  return { h, info, connection }
}
