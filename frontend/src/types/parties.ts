import type {
  AccountTransactionType, AccountType, CashAccountType, CashTransactionCategory, CustomerType, IsoDate, IsoDateTime, PageQuery, PaymentDirection,
  PaymentMethod, SaleChannel, SaleStatus, UnitOfMeasure,
} from './common'

// ---------------- Müşteriler ----------------

export interface CustomerListItem {
  id: number; code: string; type: CustomerType; displayName: string; companyName: string | null; firstName: string | null; lastName: string | null
  phone: string | null; email: string | null; city: string | null; priceListName: string | null; paymentTermDays: number; balance: number
  overdueAmount: number; totalRevenue: number; orderCount: number; lastPurchaseAt: IsoDateTime | null; segment: string; isActive: boolean
}

export interface CustomerInput {
  type: CustomerType; firstName?: string | null; lastName?: string | null; companyName?: string | null; phone?: string | null
  email?: string | null; address?: string | null; city?: string | null; district?: string | null; taxNumber?: string | null
  taxOffice?: string | null; priceListId?: number | null; paymentTermDays?: number | null; creditLimit: number; notes?: string | null; isActive: boolean
}

export interface TopProduct { productVariantId: number; displayName: string; quantity: number; revenue: number; productId: number | null }

export interface OpenInvoice {
  saleId: number; saleNo: string; channel: SaleChannel; saleDate: IsoDateTime; dueDate: IsoDate | null; grandTotal: number; paidAmount: number
  remaining: number; daysOverdue: number | null; orderNo: string | null
}

export interface RecentSale { id: number; saleNo: string; channel: SaleChannel; saleDate: IsoDateTime; grandTotal: number; remaining: number; status: SaleStatus }
export interface RecentPayment {
  id: number; paymentNo: string; paymentDate: IsoDateTime; amount: number; method: PaymentMethod; isCreditNote: boolean; isCancelled: boolean
}

export interface CustomerAnalytics {
  totalRevenue: number; totalPaid: number; balance: number; overdueAmount: number; dueSoonAmount: number; orderCount: number
  averageOrder: number; firstPurchaseAt: IsoDateTime | null; lastPurchaseAt: IsoDateTime | null; daysSinceLastPurchase: number | null
  topProductName: string | null; grossProfit: number | null; segment: string; creditLimit: number; creditAvailable: number | null
}

export interface MonthlyAmount { month: string; amount: number }

export interface CustomerDetail {
  id: number; code: string; type: CustomerType; displayName: string; firstName: string | null; lastName: string | null; companyName: string | null
  phone: string | null; email: string | null; address: string | null; city: string | null; district: string | null; taxNumber: string | null
  taxOffice: string | null; priceListId: number | null; priceListName: string | null; paymentTermDays: number; creditLimit: number
  notes: string | null; isActive: boolean; createdAt: IsoDateTime; analytics: CustomerAnalytics; topProducts: TopProduct[]
  recentSales: RecentSale[]; recentPayments: RecentPayment[]; openInvoices: OpenInvoice[]; monthlyRevenue: MonthlyAmount[]
  specialPriceCount: number
}

export interface CustomerQuery extends PageQuery { type?: CustomerType; isActive?: boolean; withBalanceOnly?: boolean; overdueOnly?: boolean }

// ---------------- Tedarikçiler ----------------

export interface SupplierListItem {
  id: number; code: string; companyName: string; contactName: string | null; phone: string | null; email: string | null; city: string | null
  paymentTermDays: number; balance: number; totalPurchases: number; lastPurchaseAt: IsoDateTime | null; materialCount: number; isActive: boolean
}

export interface SupplierInput {
  companyName: string; contactName?: string | null; phone?: string | null; email?: string | null; address?: string | null; city?: string | null
  taxNumber?: string | null; taxOffice?: string | null; paymentTermDays: number; notes?: string | null; isActive: boolean
}

export interface SupplierMaterial { materialId: number; code: string; name: string; lastPrice: number; unit: UnitOfMeasure; lastPurchaseAt: IsoDateTime }
export interface SupplierReceipt { id: number; receiptNo: string; receiptDate: IsoDateTime; supplierInvoiceNo: string | null; grandTotal: number; dueDate: IsoDate | null }

export interface SupplierDetail {
  id: number; code: string; companyName: string; contactName: string | null; phone: string | null; email: string | null; address: string | null
  city: string | null; taxNumber: string | null; taxOffice: string | null; paymentTermDays: number; notes: string | null; isActive: boolean
  balance: number; totalPurchases: number; totalPaid: number; receiptCount: number; openOrderCount: number; materials: SupplierMaterial[]
  recentReceipts: SupplierReceipt[]; recentPayments: RecentPayment[]
}

export interface SupplierQuery extends PageQuery { isActive?: boolean }

// ---------------- Cari ----------------

export interface StatementLine {
  id: number; date: IsoDateTime; type: AccountTransactionType; documentNo: string | null; description: string; debit: number; credit: number
  balance: number; dueDate: IsoDate | null; sourceType: string | null; sourceId: number | null
}

export interface Statement {
  partyName: string; accountType: AccountType; from: IsoDate; to: IsoDate; openingBalance: number; totalDebit: number; totalCredit: number
  closingBalance: number; lines: StatementLine[]
}

export interface AccountSummary {
  accountId: number; type: AccountType; partyId: number; partyCode: string; partyName: string; customerType: CustomerType | null
  phone: string | null; balance: number; overdueAmount: number; dueSoonAmount: number; oldestDueDate: IsoDate | null; lastTransactionAt: IsoDateTime | null
}

export interface AgingBucket { label: string; amount: number; count: number }

export interface AccountTransactionRow {
  id: number; date: IsoDateTime; accountType: AccountType; partyId: number; partyName: string; type: AccountTransactionType
  documentNo: string | null; description: string; debit: number; credit: number; balanceAfter: number; dueDate: IsoDate | null
  sourceType: string | null; sourceId: number | null
}

export interface AccountQuery extends PageQuery { type?: AccountType; nonZeroOnly?: boolean; overdueOnly?: boolean }
export interface AccountTransactionQuery extends PageQuery {
  accountType?: AccountType; customerId?: number; supplierId?: number; type?: AccountTransactionType; from?: IsoDate; to?: IsoDate
}

// ---------------- Tahsilat / ödeme ----------------

export interface CollectionInput {
  customerId: number; amount: number; method: PaymentMethod; cashAccountId?: number | null; paymentDate?: IsoDate | null
  description?: string | null; wholesaleOrderId?: number | null; allocations?: { saleId: number; amount: number }[] | null
}

export interface SupplierPaymentInput {
  supplierId: number; amount: number; method: PaymentMethod; cashAccountId?: number | null; paymentDate?: IsoDate | null; description?: string | null
}

export interface PaymentListItem {
  id: number; paymentNo: string; direction: PaymentDirection; partyId: number; partyName: string; amount: number; method: PaymentMethod
  cashAccountName: string | null; paymentDate: IsoDateTime; description: string | null; orderNo: string | null; allocated: number
  unallocated: number; isCreditNote: boolean; isCancelled: boolean; createdBy: string | null
}

export interface PaymentDetail {
  payment: PaymentListItem; partyBalance: number
  allocations: { saleId: number; saleNo: string; saleDate: IsoDateTime; dueDate: IsoDate | null; amount: number }[]
}

export interface PaymentQuery extends PageQuery {
  direction?: PaymentDirection; customerId?: number; supplierId?: number; method?: PaymentMethod; from?: IsoDate; to?: IsoDate
  includeCreditNotes?: boolean; includeCancelled?: boolean
}

// ---------------- Kasa ----------------

export interface CashAccount {
  id: number; name: string; type: CashAccountType; iban: string | null; currency: string; balance: number; isActive: boolean
  todayIn: number; todayOut: number; lastTransactionAt: IsoDateTime | null
}
export interface CashAccountInput { name: string; type: CashAccountType; iban?: string | null; isActive: boolean; openingBalance?: number | null }

export interface CashTransaction {
  id: number; date: IsoDateTime; cashAccountId: number; cashAccountName: string; amount: number; balanceAfter: number
  category: CashTransactionCategory; expenseCategory: string | null; documentNo: string | null; description: string; sourceType: string | null
  sourceId: number | null; createdBy: string | null; canReverse: boolean
}

export interface CashEntryInput {
  cashAccountId: number; isIncome: boolean; amount: number; expenseCategory?: string | null; description: string; date?: IsoDate | null
}
export interface CashTransferInput { fromAccountId: number; toAccountId: number; amount: number; description?: string | null }

export interface CashOverview {
  accounts: CashAccount[]; totalBalance: number; last14Days: { date: string; in: number; out: number }[]
  expensesThisMonth: { category: string; amount: number }[]; expenseCategories: string[]
}

export interface CashTransactionQuery extends PageQuery { cashAccountId?: number; category?: CashTransactionCategory; from?: IsoDate; to?: IsoDate }
