import type { PaymentMethod, SaleDetail, SaleItem } from '@/types'

const cashRefundMethods: PaymentMethod[] = ['Cash', 'Card', 'BankTransfer']

/**
 * İade şekli seçenekleri — sunucu kuralıyla aynı (ReturnService):
 * ödenmemiş bakiye varsa yalnız cari alacak; müşterisiz satışta cari alacak olmaz.
 */
export function allowedRefundMethods(sale: Pick<SaleDetail, 'remainingAmount' | 'customerId'>): PaymentMethod[] {
  if (sale.remainingAmount > 0) return sale.customerId ? ['OnAccount'] : []
  return sale.customerId ? [...cashRefundMethods, 'OnAccount'] : cashRefundMethods
}

/** Satırın iade edilebilir kalan adedi. */
export function returnableQuantity(item: Pick<SaleItem, 'quantity' | 'returnedQuantity'>): number {
  return Math.max(0, item.quantity - item.returnedQuantity)
}

/** Satıştan iade alınabilir mi (durum + kalan adet). */
export function canReturnSale(sale: Pick<SaleDetail, 'status' | 'items'>): boolean {
  return sale.status !== 'Cancelled' && sale.status !== 'Returned' && sale.items.some((i) => returnableQuantity(i) > 0)
}

/** Perakende satış iptal edilebilir mi (sunucudaki kuralla aynı): tamamlanmış, iadesiz, sonradan tahsilat dağıtılmamış POS satışı. */
export function canCancelSale(sale: SaleDetail): boolean {
  return sale.channel === 'Retail' && sale.status === 'Completed' && sale.returnedAmount === 0 && sale.allocations.length === 0
}

/** 2.0 öncesi demo e-Arşiv numaraları (DMO…) resmî fatura değildir; ekranda böyle işaretlenir (veri değiştirilmez). */
export function isDemoInvoiceNo(invoiceNo: string | null | undefined) {
  return !!invoiceNo && invoiceNo.startsWith('DMO')
}
