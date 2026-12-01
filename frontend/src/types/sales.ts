import type {
  IsoDate, IsoDateTime, PageQuery, PaymentMethod, PriceListType, ReturnCondition, SaleChannel, SaleStatus, WholesaleOrderStatus,
} from './common'

// ---------------- POS ----------------

export interface PosLineInput { productVariantId: number; quantity: number; unitPrice?: number | null; discountPercent: number; isGift?: boolean }
/** Kart: manuel modda `cardConfirmed` (cihazda onaylandı), terminal modunda `cardTransactionId` (onaylı terminal işlemi) gerekir. */
export interface PosPaymentInput {
  method: PaymentMethod; amount: number; reference?: string | null; cardConfirmed?: boolean; cardTransactionId?: number | null
}
export type EDocumentStatus = 'Draft' | 'Sent' | 'Accepted' | 'Rejected' | 'Failed' | 'Cancelled'
export interface EDocument {
  id: number; saleId: number; saleNo: string; documentType: 'EInvoice' | 'EArchive'; status: EDocumentStatus; statusLabel: string
  ettn: string; provider: string; providerDocumentId: string | null; documentNo: string | null; receiverName: string
  receiverTaxNumber: string | null; grandTotal: number; attempts: number; createdAt: string; lastAttemptAt: string | null
  sentAt: string | null; acceptedAt: string | null; lastError: string | null; cancelReason: string | null
}
export interface EDocumentProviderStatus { name: string; isConfigured: boolean; description: string }
export interface SaleEDocument {
  provider: EDocumentProviderStatus; document: EDocument | null; suggestedType: 'EInvoice' | 'EArchive'; missingInfo: string[]; canPrepare: boolean
}
export interface CardTerminalStatus { name: string; isConfigured: boolean; mode: 'Manual' | 'Terminal'; description: string }
export type CardPaymentStatus = 'Pending' | 'Approved' | 'Declined' | 'Failed' | 'ManuallyConfirmed' | 'RefundPending' | 'Refunded'
export interface CardTransaction {
  id: number; createdAt: string; mode: 'Manual' | 'Terminal'; status: CardPaymentStatus; statusLabel: string; amount: number
  installments: number; provider: string; authCode: string | null; providerTransactionId: string | null; message: string | null
  saleId: number | null; saleNo: string | null; refundReference: string | null; refundedAt: string | null
}
export interface PosSaleInput {
  warehouseId?: number | null; customerId?: number | null; lines: PosLineInput[]; payments: PosPaymentInput[]
  cartDiscountAmount?: number; cartDiscountPercent?: number; notes?: string | null; clientRequestId?: string | null
}
export interface PosSaleResult { sale: SaleDetail; changeAmount: number }
export interface PosPriceRequest { customerId?: number | null; variantIds: number[] }
export interface PosPrice { productVariantId: number; unitPrice: number; source: string }

// ---------------- Satışlar ----------------

export interface SaleLot { stockLotId: number; lotNo: string; quantity: number }

export interface SaleItem {
  id: number; productVariantId: number; productName: string; sku: string; quantity: number; caseSize: number; unitPrice: number
  discountPercent: number; discountAmount: number; vatRate: number; netAmount: number; vatAmount: number; lineTotal: number
  unitCost: number | null; costTotal: number | null; grossProfit: number | null; isGift: boolean; priceSource: string | null
  returnedQuantity: number; lots: SaleLot[]
  /** Satış anındaki referans fiyat (elle değiştirildiyse unitPrice'tan farklıdır; 2.0 öncesi satışlarda null). */
  referencePrice: number | null
}

export interface SalePayment { method: PaymentMethod; amount: number; cashAccountName: string | null; reference: string | null }
export interface SaleAllocation { paymentId: number; paymentNo: string; paymentDate: IsoDateTime; amount: number; isCreditNote: boolean }
export interface SaleReturnSummary { id: number; returnNo: string; returnDate: IsoDateTime; grandTotal: number; refundMethod: PaymentMethod }

export interface SaleDetail {
  id: number; saleNo: string; channel: SaleChannel; status: SaleStatus; saleDate: IsoDateTime; customerId: number | null; customerName: string
  customerPhone: string | null; warehouseId: number; warehouseName: string; wholesaleOrderId: number | null; orderNo: string | null
  pricesIncludeVat: boolean; grossAmount: number; discountTotal: number; netTotal: number; vatTotal: number; grandTotal: number
  costTotal: number | null; grossProfit: number | null; marginPercent: number | null; paidAmount: number; remainingAmount: number
  returnedAmount: number; dueDate: IsoDate | null; invoiceNo: string | null; notes: string | null; createdBy: string | null
  items: SaleItem[]; payments: SalePayment[]; allocations: SaleAllocation[]; returns: SaleReturnSummary[]
}

export interface SaleListItem {
  id: number; saleNo: string; channel: SaleChannel; status: SaleStatus; saleDate: IsoDateTime; customerId: number | null; customerName: string
  itemCount: number; totalQuantity: number; netTotal: number; grandTotal: number; grossProfit: number | null; paidAmount: number
  remainingAmount: number; dueDate: IsoDate | null; isOverdue: boolean; paymentSummary: string | null; orderNo: string | null; createdBy: string | null
}

export interface SalesSummary { count: number; grandTotal: number; netTotal: number; grossProfit: number | null; remaining: number; quantity: number }

export interface SaleListResult {
  page: { items: SaleListItem[]; totalCount: number; page: number; pageSize: number; totalPages: number }
  summary: SalesSummary
}

export interface SaleQuery extends PageQuery {
  channel?: SaleChannel; customerId?: number; from?: IsoDate; to?: IsoDate; status?: SaleStatus; paymentStatus?: 'paid' | 'open' | 'overdue'
  productVariantId?: number
}

// ---------------- İadeler ----------------

export interface ReturnLineInput { saleItemId: number; quantity: number; condition: ReturnCondition }
export interface ReturnInput { saleId: number; lines: ReturnLineInput[]; refundMethod: PaymentMethod; reason: string; notes?: string | null }

export interface ReturnItem {
  id: number; saleItemId: number; productVariantId: number; productName: string; quantity: number; condition: ReturnCondition
  netAmount: number; vatAmount: number; lineTotal: number; unitCost: number | null
}

export interface ReturnDetail {
  id: number; returnNo: string; saleId: number; saleNo: string; channel: SaleChannel; customerId: number | null; customerName: string
  warehouseName: string; returnDate: IsoDateTime; reason: string; refundMethod: PaymentMethod; cashAccountName: string | null
  netTotal: number; vatTotal: number; grandTotal: number; restockedCost: number | null; damagedCost: number | null; notes: string | null
  createdBy: string | null; items: ReturnItem[]
}

export interface ReturnListItem {
  id: number; returnNo: string; returnDate: IsoDateTime; saleId: number; saleNo: string; channel: SaleChannel; customerName: string
  quantity: number; grandTotal: number; refundMethod: PaymentMethod; reason: string; createdBy: string | null
}

export interface ReturnQuery extends PageQuery { from?: IsoDate; to?: IsoDate; channel?: SaleChannel }

// ---------------- Toptan sipariş ----------------

export interface WholesaleLineInput {
  productVariantId: number; quantity?: number | null; cases?: number | null; looseUnits?: number | null; unitPrice?: number | null
  discountPercent: number; isGift?: boolean
}

export interface QuickPaymentInput { amount: number; method: PaymentMethod; cashAccountId?: number | null }

export interface WholesaleOrderInput {
  customerId: number; warehouseId?: number | null; priceListId?: number | null; requestedDeliveryDate?: IsoDate | null
  paymentTermDays?: number | null; shippingAddress?: string | null; shippingCompany?: string | null; notes?: string | null
  lines: WholesaleLineInput[]; confirm: boolean; shipNow?: boolean; payment?: QuickPaymentInput | null
}

export interface ShipInput { lines?: { orderItemId: number; quantity: number }[] | null; shippingCompany?: string | null; trackingNumber?: string | null; createShipment: boolean }

export interface WholesaleOrderItem {
  id: number; productVariantId: number; productName: string; sku: string; quantity: number; caseSize: number; cases: number; looseUnits: number
  quantityLabel: string; unitPrice: number; priceSource: string | null; discountPercent: number; discountAmount: number; vatRate: number
  netAmount: number; vatAmount: number; lineTotal: number; shippedQuantity: number; remainingQuantity: number; availableStock: number
  isGift: boolean; unitCost: number | null; estimatedProfit: number | null
}

export interface OrderShipment {
  saleId: number; saleNo: string; saleDate: IsoDateTime; quantity: number; grandTotal: number; paidAmount: number; remaining: number
  dueDate: IsoDate | null; invoiceNo: string | null
}

export interface OrderPayment { paymentId: number; paymentNo: string; paymentDate: IsoDateTime; amount: number; method: PaymentMethod; isCreditNote: boolean }

export interface WholesaleOrderDetail {
  id: number; orderNo: string; customerId: number; customerName: string; customerPhone: string | null; customerBalance: number
  customerCreditLimit: number; status: WholesaleOrderStatus; orderDate: IsoDateTime; requestedDeliveryDate: IsoDate | null
  priceListId: number | null; priceListName: string | null; pricesIncludeVat: boolean; warehouseId: number; warehouseName: string
  paymentTermDays: number; grossAmount: number; discountTotal: number; netTotal: number; vatTotal: number; grandTotal: number
  shippedTotal: number; paidAmount: number; remainingAmount: number; dueDate: IsoDate | null; estimatedCost: number | null
  estimatedProfit: number | null; shippingCompany: string | null; trackingNumber: string | null; shippingAddress: string | null
  confirmedAt: IsoDateTime | null; shippedAt: IsoDateTime | null; deliveredAt: IsoDateTime | null; cancelledAt: IsoDateTime | null
  cancelReason: string | null; notes: string | null; createdBy: string | null; totalQuantity: number; totalCases: number; canEdit: boolean
  canShip: boolean; isPartiallyShipped: boolean; allowedTransitions: WholesaleOrderStatus[]; items: WholesaleOrderItem[]
  shipments: OrderShipment[]; payments: OrderPayment[]
}

export interface WholesaleOrderListItem {
  id: number; orderNo: string; customerId: number; customerName: string; status: WholesaleOrderStatus; orderDate: IsoDateTime
  requestedDeliveryDate: IsoDate | null; itemCount: number; totalQuantity: number; grandTotal: number; shippedQuantity: number
  paidAmount: number; remainingAmount: number; dueDate: IsoDate | null; isOverdue: boolean; isPartiallyShipped: boolean; trackingNumber: string | null
}

export interface OrderStatusCount { status: WholesaleOrderStatus; count: number; amount: number }

export interface WholesaleOrderListResult {
  page: { items: WholesaleOrderListItem[]; totalCount: number; page: number; pageSize: number; totalPages: number }
  statusCounts: OrderStatusCount[]
}

export interface WholesaleOrderQuery extends PageQuery { status?: WholesaleOrderStatus; openOnly?: boolean; customerId?: number; from?: IsoDate; to?: IsoDate }

// ---------------- Fiyatlandırma ----------------

export interface PriceList {
  id: number; name: string; type: PriceListType; pricesIncludeVat: boolean; isDefault: boolean; isActive: boolean; description: string | null
  variantCount: number; tierCount: number; customerCount: number
}
export interface PriceListInput { name: string; type: PriceListType; pricesIncludeVat: boolean; isDefault: boolean; isActive: boolean; description?: string | null }
export interface Tier { id: number; minQuantity: number; unitPrice: number; range: string }
export interface PriceListVariant {
  productVariantId: number; displayName: string; sku: string; retailPrice: number; wholesalePrice: number; unitCost: number | null
  vatRate: number; tiers: Tier[]
}
export interface PriceListDetail { header: PriceList; variants: PriceListVariant[] }
export interface TierInput { minQuantity: number; unitPrice: number }
export interface BulkTierRequest { rules: { minQuantity: number; discountPercent: number }[]; basis: 'Wholesale' | 'RetailNet'; roundTo: number; productVariantIds?: number[] | null }

export interface SpecialPrice {
  id: number; productVariantId: number; displayName: string; sku: string; unitPrice: number; listPrice: number; discountPercent: number | null
  validUntil: IsoDate | null; note: string | null; isExpired: boolean
}
export interface SpecialPriceInput { unitPrice: number; validUntil?: IsoDate | null; note?: string | null }

export interface QuoteRequest { customerId?: number | null; priceListId?: number | null; lines: { productVariantId: number; quantity: number }[] }
export interface QuoteLine {
  productVariantId: number; quantity: number; unitPrice: number; source: string; tierRange: string | null; tiers: Tier[]
  nextTierQuantity: number | null; nextTierPrice: number | null
}
export interface QuoteResult { priceListId: number | null; priceListName: string | null; pricesIncludeVat: boolean; lines: QuoteLine[] }
