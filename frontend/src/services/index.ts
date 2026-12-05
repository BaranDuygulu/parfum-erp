import { api, type QueryParams } from '@/lib/api'
import type { LabelConfig } from '@/lib/label-printing'
import { clientInfo, loadRefreshToken } from '@/lib/native-session'
import type * as T from '@/types'

/**
 * Tüm API çağrıları. Sayfalar bu fonksiyonları React Query ile kullanır:
 *   useQuery({ queryKey: [keys.products, query], queryFn: () => productsApi.list(query) })
 * Değişiklik (mutation) sonrası invalidateBusinessData(queryClient) ile ilgili tüm listeler tazelenir.
 */

const q = (query?: object) => query as QueryParams | undefined

export const keys = {
  me: 'me',
  dashboard: 'dashboard',
  alerts: 'alerts',
  brands: 'brands',
  categories: 'categories',
  products: 'products',
  variants: 'variants',
  materials: 'materials',
  recipes: 'recipes',
  production: 'production',
  batches: 'batches',
  stock: 'stock',
  warehouses: 'warehouses',
  purchasing: 'purchasing',
  sales: 'sales',
  returns: 'returns',
  orders: 'orders',
  customers: 'customers',
  suppliers: 'suppliers',
  accounts: 'accounts',
  payments: 'payments',
  cash: 'cash',
  priceLists: 'priceLists',
  reports: 'reports',
  search: 'search',
  settings: 'settings',
  publicSettings: 'publicSettings',
  users: 'users',
  roles: 'roles',
  audit: 'audit',
  assistant: 'assistant',
  backups: 'backups',
  intermediaries: 'intermediaries',
  portal: 'portal',
  labels: 'labels',
} as const

export const authApi = {
  demoMode: () => api.get<{ demoMode: boolean }>('/auth/demo-mode'),
  login: async (email: string, password: string, rememberMe = true) =>
    api.auth<T.AuthResult>('/auth/login', { email, password, rememberMe, ...(await clientInfo()) }),
  /** Web: çerezdeki anahtar; uygulama: cihazda saklanan anahtar gövdede gönderilir. */
  refresh: async () => {
    const refreshToken = await loadRefreshToken()
    return api.auth<T.AuthResult>('/auth/refresh', refreshToken ? { refreshToken } : undefined)
  },
  logout: async () => {
    const refreshToken = await loadRefreshToken()
    return api.auth<void>('/auth/logout', refreshToken ? { refreshToken } : undefined)
  },
  forgotPassword: (email: string) => api.auth<{ message: string }>('/auth/forgot-password', { email }),
  me: () => api.get<T.AuthUser>('/auth/me'),
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post<T.AuthResult>('/auth/change-password', { currentPassword, newPassword }),
}

export const mobileApi = {
  info: () => api.get<T.MobileInfo>('/mobile/info'),
  connection: () => api.get<T.ConnectionStatus>('/mobile/connection'),
  heartbeat: (input: T.HeartbeatRequest) => api.post<T.HeartbeatResult>('/mobile/heartbeat', input),
}

export const mobileAdminApi = {
  overview: () => api.get<T.MobileOverview>('/mobile/admin'),
  events: (query: { status?: T.MobileSyncStatus; take?: number }) => api.get<T.MobileSyncEvent[]>('/mobile/admin/events', q(query)),
  revokeSession: (id: string) => api.post<void>(`/mobile/admin/sessions/${id}/revoke`),
  setMobileAccess: (userId: number, enabled: boolean) => api.put<void>(`/mobile/admin/users/${userId}/mobile-access`, { enabled }),
  handleResetRequest: (id: number) => api.post<void>(`/mobile/admin/reset-requests/${id}/handled`),
  connection: () => api.get<T.ConnectionStatus>('/mobile/admin/connection'),
  configureCloudflare: (input: { tunnelToken: string; publicUrl: string }) => api.put<T.ConnectionStatus>('/mobile/admin/remote/cloudflare', input),
  disableRemote: () => api.delete<T.ConnectionStatus>('/mobile/admin/remote'),
  setLan: (enabled: boolean) => api.put<T.ConnectionStatus>('/mobile/admin/lan', { enabled }),
  checkRemote: () => api.post<T.RemoteCheckResult>('/mobile/admin/remote/check'),
}

export const dashboardApi = {
  get: (query: T.DashboardQuery) => api.get<T.Dashboard>('/dashboard', q(query)),
  alerts: () => api.get<T.Alert[]>('/dashboard/alerts'),
}

export const catalogApi = {
  brands: () => api.get<T.Brand[]>('/catalog/brands'),
  createBrand: (input: T.BrandInput) => api.post<T.Brand>('/catalog/brands', input),
  updateBrand: (id: number, input: T.BrandInput) => api.put<T.Brand>(`/catalog/brands/${id}`, input),
  deleteBrand: (id: number) => api.delete(`/catalog/brands/${id}`),
  categories: () => api.get<T.Category[]>('/catalog/categories'),
  createCategory: (input: T.CategoryInput) => api.post<T.Category>('/catalog/categories', input),
  updateCategory: (id: number, input: T.CategoryInput) => api.put<T.Category>(`/catalog/categories/${id}`, input),
  deleteCategory: (id: number) => api.delete(`/catalog/categories/${id}`),
}

export const productsApi = {
  list: (query: T.ProductQuery) => api.get<T.PagedResult<T.ProductListItem>>('/products', q(query)),
  get: (id: number) => api.get<T.ProductDetail>(`/products/${id}`),
  create: (input: T.ProductInput) => api.post<T.ProductDetail>('/products', input),
  update: (id: number, input: T.ProductInput) => api.put<T.ProductDetail>(`/products/${id}`, input),
  delete: (id: number) => api.delete(`/products/${id}`),
  uploadImage: (id: number, file: File) => api.upload<{ url: string }>(`/products/${id}/image`, file),
}

export const variantsApi = {
  lookup: (query: T.VariantQuery) => api.get<T.PagedResult<T.VariantLookup>>('/variants', q(query)),
  get: (id: number) => api.get<T.VariantLookup>(`/variants/${id}`),
  byBarcode: (code: string) => api.get<T.BarcodeLookup>(`/variants/barcode/${encodeURIComponent(code)}`),
  addBarcode: (id: number, input: T.BarcodeInput) => api.post<T.BarcodeDto>(`/variants/${id}/barcodes`, input),
  removeBarcode: (id: number, barcodeId: number) => api.delete(`/variants/${id}/barcodes/${barcodeId}`),
  generateBarcode: (id: number) => api.post<{ barcode: string }>(`/variants/${id}/generate-barcode`),
}

export const materialsApi = {
  list: (query: T.MaterialQuery) => api.get<T.PagedResult<T.MaterialListItem>>('/materials', q(query)),
  get: (id: number) => api.get<T.MaterialDetail>(`/materials/${id}`),
  create: (input: T.MaterialInput) => api.post<T.MaterialDetail>('/materials', input),
  update: (id: number, input: T.MaterialInput) => api.put<T.MaterialDetail>(`/materials/${id}`, input),
  delete: (id: number) => api.delete(`/materials/${id}`),
}

export const recipesApi = {
  list: (search?: string) => api.get<T.RecipeListItem[]>('/recipes', { search }),
  get: (id: number) => api.get<T.RecipeDetail>(`/recipes/${id}`),
  byVariant: (variantId: number) => api.get<{ recipeId: number | null }>(`/recipes/by-variant/${variantId}`),
  create: (input: T.RecipeInput) => api.post<T.RecipeDetail>('/recipes', input),
  addVersion: (id: number, input: T.RecipeVersionInput) => api.post<T.RecipeDetail>(`/recipes/${id}/versions`, input),
  activate: (id: number, versionId: number) => api.post<T.RecipeDetail>(`/recipes/${id}/versions/${versionId}/activate`),
  delete: (id: number) => api.delete(`/recipes/${id}`),
  costPreview: (items: T.RecipeItemInput[], quantity = 1) => api.post<T.RecipeCost>('/recipes/cost-preview', { items, quantity }),
}

export const productionApi = {
  orders: (query: T.ProductionOrderQuery) => api.get<T.PagedResult<T.ProductionOrderListItem>>('/production/orders', q(query)),
  order: (id: number) => api.get<T.ProductionOrderDetail>(`/production/orders/${id}`),
  preview: (input: T.ProductionPreviewRequest) => api.post<T.ProductionPreview>('/production/preview', input),
  create: (input: T.ProductionOrderInput) => api.post<T.ProductionOrderDetail>('/production/orders', input),
  start: (id: number) => api.post<T.ProductionOrderDetail>(`/production/orders/${id}/start`),
  complete: (id: number, input: T.CompleteProductionInput) => api.post<T.ProductionOrderDetail>(`/production/orders/${id}/complete`, input),
  cancel: (id: number, reason?: string) => api.post<T.ProductionOrderDetail>(`/production/orders/${id}/cancel`, { reason }),
  batches: (query: T.BatchQuery) => api.get<T.PagedResult<T.BatchListItem>>('/production/batches', q(query)),
  batch: (id: number) => api.get<T.BatchDetail>(`/production/batches/${id}`),
}

export const stockApi = {
  overview: () => api.get<T.StockOverview>('/stock/overview'),
  list: (query: T.StockQuery) => api.get<T.PagedResult<T.StockItem>>('/stock', q(query)),
  movements: (query: T.MovementQuery) => api.get<T.PagedResult<T.StockMovement>>('/stock/movements', q(query)),
  lots: (query: T.LotQuery) => api.get<T.PagedResult<T.Lot>>('/stock/lots', q(query)),
  documents: (query: T.StockDocumentQuery) => api.get<T.PagedResult<T.StockDocument>>('/stock/documents', q(query)),
  document: (id: number) => api.get<T.StockDocument>(`/stock/documents/${id}`),
  createDocument: (input: T.StockDocumentInput) => api.post<T.StockDocument>('/stock/documents', input),
}


export const purchasingApi = {
  orders: (query: T.PurchaseOrderQuery) => api.get<T.PagedResult<T.PurchaseOrderListItem>>('/purchasing/orders', q(query)),
  order: (id: number) => api.get<T.PurchaseOrderDetail>(`/purchasing/orders/${id}`),
  create: (input: T.PurchaseOrderInput) => api.post<T.PurchaseOrderDetail>('/purchasing/orders', input),
  update: (id: number, input: T.PurchaseOrderInput) => api.put<T.PurchaseOrderDetail>(`/purchasing/orders/${id}`, input),
  place: (id: number) => api.post<T.PurchaseOrderDetail>(`/purchasing/orders/${id}/place`),
  cancel: (id: number) => api.post<T.PurchaseOrderDetail>(`/purchasing/orders/${id}/cancel`),
  receive: (id: number, input: T.ReceiveInput) => api.post<T.ReceiptDetail>(`/purchasing/orders/${id}/receive`, input),
  receipts: (query: T.ReceiptQuery) => api.get<T.PagedResult<T.ReceiptListItem>>('/purchasing/receipts', q(query)),
  receipt: (id: number) => api.get<T.ReceiptDetail>(`/purchasing/receipts/${id}`),
  quickPurchase: (input: T.QuickPurchaseInput) => api.post<T.ReceiptDetail>('/purchasing/receipts', input),
  suggestions: () => api.get<T.PurchaseSuggestion[]>('/purchasing/suggestions'),
}

export const posApi = {
  createSale: (input: T.PosSaleInput) => api.post<T.PosSaleResult>('/pos/sales', input),
  prices: (input: T.PosPriceRequest) => api.post<T.PosPrice[]>('/pos/prices', input),
}

export const salesApi = {
  list: (query: T.SaleQuery) => api.get<T.SaleListResult>('/sales', q(query)),
  get: (id: number) => api.get<T.SaleDetail>(`/sales/${id}`),
  cancel: (id: number, reason: string) => api.post<T.SaleDetail>(`/sales/${id}/cancel`, { reason }),
}

export const setupApi = {
  status: () => api.get<T.SetupStatus>('/setup'),
  saveCompany: (input: T.SetupCompany) => api.put<T.SetupStatus>('/setup/company', input),
  saveWarehouse: (input: { name: string; address: string | null }) => api.put<T.SetupStatus>('/setup/warehouse', input),
  /** Temiz kurulum: yönetici hesabı sihirbazdan oluşturulabilir mi (oturum gerekmez). */
  firstRun: () => api.get<{ available: boolean }>('/auth/first-run'),
  /** Temiz kurulum: ilk yönetici hesabını kurulum anahtarıyla oluşturur (tek seferlik). */
  firstAdmin: (input: { token: string; fullName: string; email: string; password: string }) => api.auth<T.AuthResult>('/auth/first-admin', input),
  complete: () => api.post<T.SetupStatus>('/setup/complete'),
}

export const eDocumentsApi = {
  provider: () => api.get<T.EDocumentProviderStatus>('/edocuments/provider'),
  list: (status?: string) => api.get<T.EDocument[]>('/edocuments', { status }),
  forSale: (saleId: number) => api.get<T.SaleEDocument>(`/edocuments/sale/${saleId}`),
  prepare: (saleId: number, documentType?: 'EInvoice' | 'EArchive') => api.post<T.EDocument>(`/edocuments/sale/${saleId}`, { documentType }),
  send: (id: number) => api.post<T.EDocument>(`/edocuments/${id}/send`),
  refresh: (id: number) => api.post<T.EDocument>(`/edocuments/${id}/refresh`),
  cancel: (id: number, reason: string) => api.post<T.EDocument>(`/edocuments/${id}/cancel`, { reason }),
}

export const cardPaymentsApi = {
  terminal: () => api.get<T.CardTerminalStatus>('/card-payments/terminal'),
  charge: (amount: number, clientRequestId: string, installments = 1) =>
    api.post<T.CardTransaction>('/card-payments/charge', { amount, installments, clientRequestId }),
  list: (query: { status?: string; from?: string; to?: string }) => api.get<T.CardTransaction[]>('/card-payments', query),
  markRefunded: (id: number, reference: string) => api.post<T.CardTransaction>(`/card-payments/${id}/refunded`, { reference }),
}

export const returnsApi = {
  list: (query: T.ReturnQuery) => api.get<T.PagedResult<T.ReturnListItem>>('/returns', q(query)),
  get: (id: number) => api.get<T.ReturnDetail>(`/returns/${id}`),
  create: (input: T.ReturnInput) => api.post<T.ReturnDetail>('/returns', input),
}

export const ordersApi = {
  list: (query: T.WholesaleOrderQuery) => api.get<T.WholesaleOrderListResult>('/wholesale-orders', q(query)),
  get: (id: number) => api.get<T.WholesaleOrderDetail>(`/wholesale-orders/${id}`),
  create: (input: T.WholesaleOrderInput) => api.post<T.WholesaleOrderDetail>('/wholesale-orders', input),
  update: (id: number, input: T.WholesaleOrderInput) => api.put<T.WholesaleOrderDetail>(`/wholesale-orders/${id}`, input),
  status: (id: number, status: T.WholesaleOrderStatus) => api.post<T.WholesaleOrderDetail>(`/wholesale-orders/${id}/status`, { status }),
  ship: (id: number, input: T.ShipInput) => api.post<T.WholesaleOrderDetail>(`/wholesale-orders/${id}/ship`, input),
  cancel: (id: number, reason?: string) => api.post<T.WholesaleOrderDetail>(`/wholesale-orders/${id}/cancel`, { reason }),
}

export const pricingApi = {
  lists: () => api.get<T.PriceList[]>('/price-lists'),
  list: (id: number) => api.get<T.PriceListDetail>(`/price-lists/${id}`),
  create: (input: T.PriceListInput) => api.post<T.PriceList>('/price-lists', input),
  update: (id: number, input: T.PriceListInput) => api.put<T.PriceList>(`/price-lists/${id}`, input),
  delete: (id: number) => api.delete(`/price-lists/${id}`),
  setTiers: (id: number, variantId: number, tiers: T.TierInput[]) =>
    api.put<T.PriceListVariant>(`/price-lists/${id}/variants/${variantId}/tiers`, tiers),
  bulkTiers: (id: number, input: T.BulkTierRequest) => api.post<{ updatedVariants: number }>(`/price-lists/${id}/bulk-tiers`, input),
  quote: (input: T.QuoteRequest) => api.post<T.QuoteResult>('/pricing/quote', input),
  specialPrices: (customerId: number) => api.get<T.SpecialPrice[]>(`/customers/${customerId}/special-prices`),
  setSpecialPrice: (customerId: number, variantId: number, input: T.SpecialPriceInput) =>
    api.put<T.SpecialPrice>(`/customers/${customerId}/special-prices/${variantId}`, input),
  removeSpecialPrice: (customerId: number, variantId: number) => api.delete(`/customers/${customerId}/special-prices/${variantId}`),
}

export const customersApi = {
  list: (query: T.CustomerQuery) => api.get<T.PagedResult<T.CustomerListItem>>('/customers', q(query)),
  get: (id: number) => api.get<T.CustomerDetail>(`/customers/${id}`),
  create: (input: T.CustomerInput) => api.post<T.CustomerDetail>('/customers', input),
  update: (id: number, input: T.CustomerInput) => api.put<T.CustomerDetail>(`/customers/${id}`, input),
  delete: (id: number) => api.delete(`/customers/${id}`),
  statement: (id: number, from?: string, to?: string) => api.get<T.Statement>(`/customers/${id}/statement`, { from, to }),
  openInvoices: (id: number) => api.get<T.OpenInvoice[]>(`/customers/${id}/open-invoices`),
}

export const suppliersApi = {
  list: (query: T.SupplierQuery) => api.get<T.PagedResult<T.SupplierListItem>>('/suppliers', q(query)),
  get: (id: number) => api.get<T.SupplierDetail>(`/suppliers/${id}`),
  create: (input: T.SupplierInput) => api.post<T.SupplierDetail>('/suppliers', input),
  update: (id: number, input: T.SupplierInput) => api.put<T.SupplierDetail>(`/suppliers/${id}`, input),
  delete: (id: number) => api.delete(`/suppliers/${id}`),
  statement: (id: number, from?: string, to?: string) => api.get<T.Statement>(`/suppliers/${id}/statement`, { from, to }),
}

export const accountsApi = {
  list: (query: T.AccountQuery) => api.get<T.PagedResult<T.AccountSummary>>('/accounts', q(query)),
  aging: () => api.get<T.AgingBucket[]>('/accounts/aging'),
  transactions: (query: T.AccountTransactionQuery) => api.get<T.PagedResult<T.AccountTransactionRow>>('/accounts/transactions', q(query)),
}

export const paymentsApi = {
  list: (query: T.PaymentQuery) => api.get<T.PagedResult<T.PaymentListItem>>('/payments', q(query)),
  get: (id: number) => api.get<T.PaymentDetail>(`/payments/${id}`),
  collect: (input: T.CollectionInput) => api.post<T.PaymentDetail>('/payments/collections', input),
  paySupplier: (input: T.SupplierPaymentInput) => api.post<T.PaymentDetail>('/payments/supplier-payments', input),
  cancel: (id: number) => api.post<T.PaymentDetail>(`/payments/${id}/cancel`),
}

export const cashApi = {
  overview: () => api.get<T.CashOverview>('/cash/overview'),
  accounts: () => api.get<T.CashAccount[]>('/cash/accounts'),
  createAccount: (input: T.CashAccountInput) => api.post<T.CashAccount>('/cash/accounts', input),
  updateAccount: (id: number, input: T.CashAccountInput) => api.put<T.CashAccount>(`/cash/accounts/${id}`, input),
  transactions: (query: T.CashTransactionQuery) => api.get<T.PagedResult<T.CashTransaction>>('/cash/transactions', q(query)),
  addEntry: (input: T.CashEntryInput) => api.post<T.CashTransaction>('/cash/entries', input),
  transfer: (input: T.CashTransferInput) => api.post<T.CashTransaction[]>('/cash/transfers', input),
  reverse: (id: number) => api.post<T.CashTransaction>(`/cash/transactions/${id}/reverse`),
}

export const reportsApi = {
  list: () => api.get<T.ReportDefinition[]>('/reports'),
  run: (key: string, query: T.ReportQuery) => api.get<T.ReportTable>(`/reports/${key}`, q(query)),
  export: (key: string, query: T.ReportQuery, format: 'xlsx' | 'pdf') =>
    api.download(`/reports/${key}/export`, { ...(query as QueryParams), format }, `${key}.${format}`),
}

export const searchApi = {
  search: (text: string, signal?: AbortSignal) => api.get<T.SearchGroup[]>('/search', { q: text }, signal),
}

export const assistantApi = {
  ask: (question: string) => api.post<T.AssistantAnswer>('/assistant/ask', { question }),
  info: () => api.get<T.AssistantInfo>('/assistant/info'),
}

export const settingsApi = {
  public: () => api.get<T.PublicSettings>('/settings/public'),
  get: () => api.get<T.SystemSettings>('/settings'),
  update: (input: T.SystemSettings) => api.put<T.SystemSettings>('/settings', input),
  uploadLogo: (file: File) => api.upload<{ url: string }>('/settings/logo', file),
  integrationLogs: (take = 100) => api.get<T.IntegrationLog[]>('/settings/integration-logs', { take }),
}

export const backupsApi = {
  overview: () => api.get<T.BackupOverview>('/backups'),
  create: (note: string | null) => api.post<T.BackupInfo>('/backups', { note }),
  verify: (id: string) => api.post<T.BackupInfo>(`/backups/${encodeURIComponent(id)}/verify`),
  restore: (id: string, confirmation: string) => api.post<T.RestoreResult>(`/backups/${encodeURIComponent(id)}/restore`, { confirmation }),
  updateSettings: (input: T.BackupSettings) => api.put<T.BackupSettings>('/backups/settings', input),
  testFolder: (folder: string) => api.post<T.CopyFolderTestResult>('/backups/settings/test-folder', { folder }),
}

export const barcodeImportApi = {
  parse: (file: File) => api.upload<T.ParsedFile>('/barcodes/import/parse', file),
  validate: (rows: T.ImportRowInput[]) => api.post<T.ImportValidateResult>('/barcodes/import/validate', { rows }),
  commit: (fileName: string | null, rows: T.ImportRowInput[]) => api.post<T.ImportCommitResult>('/barcodes/import/commit', { fileName, rows }),
}

export const labelsApi = {
  config: () => api.get<LabelConfig>('/labels/config'),
  saveConfig: (config: LabelConfig) => api.put<LabelConfig>('/labels/config', config),
  log: (log: { templateName: string; printerName: string | null; mode: string; requested: number; sent: number; result: string; detail: string | null }) =>
    api.post<void>('/labels/print-log', log),
}

export const intermediariesApi = {
  list: () => api.get<T.IntermediaryListItem[]>('/intermediaries'),
  get: (id: number) => api.get<T.IntermediaryDetail>(`/intermediaries/${id}`),
  sales: (id: number, from?: string, to?: string) => api.get<T.IntermediarySale[]>(`/intermediaries/${id}/sales`, { from, to }),
  create: (input: T.IntermediaryInput) => api.post<T.IntermediaryDetail>('/intermediaries', input),
  update: (id: number, input: T.IntermediaryInput) => api.put<T.IntermediaryDetail>(`/intermediaries/${id}`, input),
  channelSplit: (from?: string, to?: string) => api.get<T.ChannelSplit>('/intermediaries/channel-split', { from, to }),
  /** 1. adım: ana işletmeden aracıya satış (fiyat elle; stok burada düşer). */
  sellTo: (id: number, input: T.IntermediaryPurchaseInput) => api.post<T.SaleDetail>(`/intermediaries/${id}/purchases`, input),
  /** 2. adım aracı adına: aracının kendi müşterisine satışı (ana işletmeye yansımaz). */
  stockHistory: (id: number, variantId: number) => api.get<T.IntermediaryStockMovement[]>(`/intermediaries/${id}/stock/${variantId}/history`),
  cancelEndSale: (id: number, saleId: number, reason: string) =>
    api.post<T.IntermediarySale>(`/intermediaries/${id}/end-sales/${saleId}/cancel`, { reason }),
  recordEndSale: (id: number, input: T.PortalSaleInput) => api.post<T.IntermediarySale>(`/intermediaries/${id}/end-sales`, input),
}

/** Aracı satıcı portalı: yalnız oturumdaki aracının kendi kayıtları. */
export const portalApi = {
  summary: () => api.get<T.PortalSummary>('/portal/summary'),
  products: (search?: string) => api.get<T.PortalProduct[]>('/portal/products', { search }),
  customers: (search?: string) => api.get<T.PortalCustomer[]>('/portal/customers', { search }),
  createCustomer: (input: { name: string; phone: string | null; notes: string | null }) => api.post<T.PortalCustomer>('/portal/customers', input),
  sales: (from?: string, to?: string) => api.get<T.IntermediarySale[]>('/portal/sales', { from, to }),
  createSale: (input: T.PortalSaleInput) => api.post<T.IntermediarySale>('/portal/sales', input),
  collections: () => api.get<T.IntermediaryCollection[]>('/portal/collections'),
  createCollection: (input: T.PortalCollectionInput) => api.post<T.IntermediaryCollection>('/portal/collections', input),
  report: (groupBy: 'day' | 'month', from?: string, to?: string) => api.get<T.PortalReport>('/portal/report', { groupBy, from, to }),
  /** Elimdeki ürünler (yalnız kendi kayıtları). */
  stock: () => api.get<T.IntermediaryHolding[]>('/portal/stock'),
  stockHistory: (variantId: number) => api.get<T.IntermediaryStockMovement[]>(`/portal/stock/${variantId}/history`),
  cancelSale: (id: number, reason: string) => api.post<T.IntermediarySale>(`/portal/sales/${id}/cancel`, { reason }),
}

export const usersApi = {
  list: () => api.get<T.User[]>('/users'),
  create: (input: T.UserInput) => api.post<T.User>('/users', input),
  update: (id: number, input: T.UserInput) => api.put<T.User>(`/users/${id}`, input),
  delete: (id: number) => api.delete(`/users/${id}`),
  resetPassword: (id: number, newPassword: string) => api.post<void>(`/users/${id}/reset-password`, { newPassword }),
  roles: () => api.get<T.Role[]>('/roles'),
  permissions: () => api.get<T.PermissionGroup[]>('/roles/permissions'),
  createRole: (input: T.RoleInput) => api.post<T.Role>('/roles', input),
  updateRole: (id: number, input: T.RoleInput) => api.put<T.Role>(`/roles/${id}`, input),
  deleteRole: (id: number) => api.delete(`/roles/${id}`),
  audit: (query: T.AuditQuery) => api.get<T.PagedResult<T.AuditLog>>('/audit-logs', q(query)),
}
