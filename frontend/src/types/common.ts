// Backend enum'larının JSON karşılıkları (JsonStringEnumConverter → isimler).

export type Gender = 'Unisex' | 'Female' | 'Male'
export type FragranceFamily =
  | 'Woody' | 'Floral' | 'Oriental' | 'Citrus' | 'Aromatic' | 'Gourmand' | 'Leather' | 'Musk' | 'Aquatic' | 'Chypre' | 'Fruity'
export type UnitOfMeasure = 'Piece' | 'Milliliter' | 'Liter' | 'Gram' | 'Kilogram'
export type MaterialKind = 'Raw' | 'Packaging'
export type MaterialType = 'Essence' | 'Alcohol' | 'Fixative' | 'Solvent' | 'Bottle' | 'Cap' | 'Pump' | 'Box' | 'Label' | 'Other'
export type PriceListType = 'Retail' | 'Wholesale'
export type WarehouseType = 'Main' | 'Store' | 'Production'
export type StockMovementType =
  | 'Opening' | 'Purchase' | 'ProductionOutput' | 'ProductionConsumption' | 'RetailSale' | 'WholesaleSale' | 'SaleReturn'
  | 'Waste' | 'Sample' | 'Gift' | 'AdjustmentIn' | 'AdjustmentOut' | 'TransferIn' | 'TransferOut'
export type StockDocumentType = 'Waste' | 'Sample' | 'Gift' | 'Adjustment' | 'Transfer' | 'Opening'
export type ProductionOrderStatus = 'Planned' | 'InProgress' | 'Completed' | 'Cancelled'
export type SaleChannel = 'Retail' | 'Wholesale'
export type SaleStatus = 'Completed' | 'PartiallyReturned' | 'Returned' | 'Cancelled'
export type PaymentMethod = 'Cash' | 'Card' | 'BankTransfer' | 'Check' | 'Other' | 'OnAccount'
export type WholesaleOrderStatus = 'Draft' | 'Confirmed' | 'Preparing' | 'Ready' | 'Shipped' | 'Delivered' | 'Cancelled'
export type CustomerType = 'Retail' | 'Wholesale'
export type AccountType = 'Customer' | 'Supplier'
export type AccountTransactionType =
  | 'OpeningBalance' | 'Sale' | 'Collection' | 'SaleReturn' | 'Refund' | 'Purchase' | 'SupplierPayment' | 'Adjustment'
export type PaymentDirection = 'Incoming' | 'Outgoing'
export type CashAccountType = 'Cash' | 'Bank' | 'PosTerminal'
export type CashTransactionCategory =
  | 'Opening' | 'RetailSale' | 'Collection' | 'SupplierPayment' | 'Refund' | 'Expense' | 'OtherIncome' | 'Transfer'
export type PurchaseOrderStatus = 'Draft' | 'Ordered' | 'PartiallyReceived' | 'Received' | 'Cancelled'
export type ReturnCondition = 'Resellable' | 'Damaged'
export type AuditAction = 'Create' | 'Update' | 'Delete' | 'Login' | 'LoginFailed' | 'Logout' | 'PasswordChange' | 'Business'
export type CostChangeReason = 'Purchase' | 'Production' | 'Manual' | 'Opening'
export type DatePreset =
  | 'Today' | 'Yesterday' | 'ThisWeek' | 'LastWeek' | 'ThisMonth' | 'LastMonth' | 'Last30Days' | 'ThisYear' | 'Custom'
export type StockStatus = 'ok' | 'low' | 'out'

/** ISO tarih (yyyy-MM-dd) — backend DateOnly */
export type IsoDate = string
/** ISO tarih-saat (UTC, "Z" sonekli) */
export type IsoDateTime = string

export interface PagedResult<T> {
  items: T[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

export interface PageQuery {
  page?: number
  pageSize?: number
  search?: string
  sortBy?: string
  desc?: boolean
}
