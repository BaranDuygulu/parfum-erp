import type { AccountType } from '@/types'

/**
 * Cari bakiye işaretinin anlamı (backend AccountLedger ile aynı kural):
 * - Müşteri: bakiye = borç − alacak. Artı → müşteri bize borçlu (alacağımız). Eksi → müşterinin avansı / bizdeki alacağı.
 * - Tedarikçi: bakiye = alacak − borç. Artı → tedarikçiye borçluyuz. Eksi → tedarikçiye avans verdik (alacağımız).
 */
export type BalanceSide = 'receivable' | 'payable' | 'zero'

export function balanceSide(type: AccountType, balance: number): BalanceSide {
  if (Math.abs(balance) < 0.005) return 'zero'
  if (type === 'Customer') return balance > 0 ? 'receivable' : 'payable'
  return balance > 0 ? 'payable' : 'receivable'
}

export function balanceLabel(type: AccountType, balance: number): string {
  const side = balanceSide(type, balance)
  if (side === 'zero') return 'Hesap kapalı'
  if (type === 'Customer') return side === 'receivable' ? 'Müşteri bize borçlu' : 'Müşterinin avansı var'
  return side === 'payable' ? 'Tedarikçiye borçluyuz' : 'Tedarikçide avansımız var'
}

/** Kısa etiket (tablo hücresi altı): "alacağımız" / "borcumuz" / "kapalı". */
export function balanceShortLabel(type: AccountType, balance: number): string {
  const side = balanceSide(type, balance)
  if (side === 'zero') return 'kapalı'
  if (side === 'receivable') return type === 'Customer' ? 'alacağımız' : 'avans (alacağımız)'
  return type === 'Customer' ? 'avans (borcumuz)' : 'borcumuz'
}

/** Bakiyeyi "bizim alacağımız" ve "bizim borcumuz" sütunlarına ayırır. */
export function splitBalance(type: AccountType, balance: number): { receivable: number; payable: number } {
  const side = balanceSide(type, balance)
  const abs = Math.abs(balance)
  return { receivable: side === 'receivable' ? abs : 0, payable: side === 'payable' ? abs : 0 }
}

export const partyTypeLabels: Record<AccountType, string> = { Customer: 'Müşteri', Supplier: 'Tedarikçi' }

export function partyLink(type: AccountType, partyId: number) {
  return type === 'Customer' ? `/customers/${partyId}` : `/suppliers/${partyId}`
}

/** "TR00 0006 4000 0011 2345 6789 01" → "TR00 •••• •••• 8901" (ekranda maskeli gösterim). */
export function maskIban(iban: string | null): string | null {
  if (!iban) return null
  const compact = iban.replace(/\s+/g, '')
  if (compact.length <= 8) return iban
  return `${compact.slice(0, 4)} •••• •••• ${compact.slice(-4)}`
}
