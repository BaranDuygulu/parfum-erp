import { QueryClient } from '@tanstack/react-query'
import { ApiError } from '@/lib/api'
import { keys } from '@/services'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Yetki / doğrulama / bulunamadı hatalarında tekrar denemenin anlamı yok.
        if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
        return failureCount < 2
      },
    },
    mutations: { retry: false },
  },
})

/**
 * Bir iş işlemi (satış, üretim, tahsilat...) birden çok ekranı etkiler: stok, cari, dashboard, raporlar.
 * Bu yüzden yazma işlemlerinden sonra tüm iş verisi sorguları tazelenir (React Query yalnızca görünür olanları yeniden çeker).
 */
export function invalidateBusinessData(client = queryClient) {
  const roots = [
    keys.dashboard, keys.alerts, keys.brands, keys.categories, keys.products, keys.variants, keys.materials, keys.recipes, keys.production, keys.batches, keys.stock,
    keys.warehouses, keys.purchasing, keys.sales, keys.returns, keys.orders, keys.customers, keys.suppliers, keys.accounts, keys.payments,
    keys.cash, keys.priceLists, keys.reports, keys.audit, keys.intermediaries, keys.portal,
  ]
  return Promise.all(roots.map((root) => client.invalidateQueries({ queryKey: [root] })))
}
