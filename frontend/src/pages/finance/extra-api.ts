import { accountsApi, paymentsApi } from '@/services'
import type { AccountSummary, AccountType, PagedResult, PaymentListItem, PaymentMethod, PaymentQuery } from '@/types'

/**
 * Finans sayfalarına özgü yardımcı çağrılar. Backend'de özet (toplam / dağılım) uç noktası olmayan listelerde
 * tüm sayfalar sırayla çekilip istemcide toplanır. Güvenlik için en fazla MAX_PAGES × 200 kayıt okunur;
 * sınır aşılırsa sonuç `truncated: true` döner ve ekranda belirtilir.
 */

const PAGE_SIZE = 200
const MAX_PAGES = 25

export interface AllPages<T> {
  items: T[]
  totalCount: number
  truncated: boolean
}

export async function fetchAllPages<T>(fetchPage: (page: number, pageSize: number) => Promise<PagedResult<T>>): Promise<AllPages<T>> {
  const items: T[] = []
  let page = 1
  let totalCount = 0
  for (;;) {
    const result = await fetchPage(page, PAGE_SIZE)
    items.push(...result.items)
    totalCount = result.totalCount
    if (items.length >= totalCount || result.items.length === 0) return { items, totalCount, truncated: false }
    if (page >= MAX_PAGES) return { items, totalCount, truncated: true }
    page++
  }
}

export interface PaymentSummary {
  /** İptal edilmemiş kayıtların toplamı. */
  total: number
  count: number
  unallocated: number
  cancelledCount: number
  cancelledAmount: number
  byMethod: { method: PaymentMethod; amount: number; count: number }[]
  truncated: boolean
}

/** Filtreye uyan tüm tahsilat/ödemeleri okuyup dönem toplamını ve yönteme göre dağılımı hesaplar. */
export async function paymentSummary(query: Omit<PaymentQuery, 'page' | 'pageSize' | 'sortBy' | 'desc' | 'includeCancelled'>): Promise<PaymentSummary> {
  const all = await fetchAllPages((page, pageSize) => paymentsApi.list({ ...query, includeCancelled: true, page, pageSize }))
  const methods = new Map<PaymentMethod, { amount: number; count: number }>()
  let total = 0
  let count = 0
  let unallocated = 0
  let cancelledCount = 0
  let cancelledAmount = 0
  for (const p of all.items as PaymentListItem[]) {
    if (p.isCancelled) {
      cancelledCount++
      cancelledAmount += p.amount
      continue
    }
    total += p.amount
    count++
    unallocated += p.unallocated
    const m = methods.get(p.method) ?? { amount: 0, count: 0 }
    m.amount += p.amount
    m.count++
    methods.set(p.method, m)
  }
  return {
    total,
    count,
    unallocated,
    cancelledCount,
    cancelledAmount,
    byMethod: [...methods.entries()].map(([method, v]) => ({ method, ...v })).sort((a, b) => b.amount - a.amount),
    truncated: all.truncated,
  }
}

export interface AccountTotals {
  /** Müşterilerin bize borcu (artı müşteri bakiyeleri). */
  customerReceivable: number
  /** Müşteri avansları (eksi müşteri bakiyeleri, mutlak). */
  customerAdvance: number
  /** Tedarikçilere borcumuz (artı tedarikçi bakiyeleri). */
  supplierPayable: number
  /** Tedarikçilere verilen avans (eksi tedarikçi bakiyeleri, mutlak). */
  supplierAdvance: number
  /** Vadesi 'yakında' dolacak müşteri alacakları (sistem ayarındaki gün sayısı). */
  dueSoon: number
  customerCount: number
  supplierCount: number
  truncated: boolean
}

async function accountsOf(type: AccountType) {
  return fetchAllPages<AccountSummary>((page, pageSize) => accountsApi.list({ type, nonZeroOnly: true, page, pageSize }))
}

/** Bakiyesi olan tüm cari hesapları okuyup alacak / borç toplamlarını hesaplar. */
export async function accountTotals(): Promise<AccountTotals> {
  const [customers, suppliers] = await Promise.all([accountsOf('Customer'), accountsOf('Supplier')])
  const t: AccountTotals = {
    customerReceivable: 0, customerAdvance: 0, supplierPayable: 0, supplierAdvance: 0, dueSoon: 0,
    customerCount: 0, supplierCount: 0, truncated: customers.truncated || suppliers.truncated,
  }
  for (const a of customers.items) {
    if (a.balance > 0) {
      t.customerReceivable += a.balance
      t.customerCount++
    } else t.customerAdvance += -a.balance
    t.dueSoon += a.dueSoonAmount
  }
  for (const a of suppliers.items) {
    if (a.balance > 0) {
      t.supplierPayable += a.balance
      t.supplierCount++
    } else t.supplierAdvance += -a.balance
  }
  return t
}
