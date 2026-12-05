import type { AuditAction, DatePreset, IsoDate, IsoDateTime, PageQuery, SaleChannel, WholesaleOrderStatus } from './common'

// ---------------- Oturum ----------------

export interface AuthUser {
  id: number; fullName: string; email: string; roles: string[]; roleNames: string[]; permissions: string[]; mustChangePassword: boolean
}
export interface AuthResult {
  accessToken: string; expiresAt: IsoDateTime; user: AuthUser
  /** Yalnız Android uygulamasına gövdede verilir (web'de httpOnly çerez). */
  refreshToken?: string | null; refreshExpiresAt?: IsoDateTime | null; sessionId?: string | null
}

// ---------------- Dashboard ----------------

export type KpiKey =
  | 'revenue' | 'grossProfit' | 'salesCount' | 'wholesaleRevenue' | 'retailRevenue' | 'averageBasket' | 'stockValue' | 'criticalStock'
  | 'pendingReceivables'

export interface Kpi { key: KpiKey; value: number; previous: number | null; changePercent: number | null; hint: string | null }
export interface TrendPoint { date: string; retail: number; wholesale: number; total: number; profit: number | null; count: number }
export interface ChannelSplit { channel: SaleChannel; revenue: number; count: number; profit: number | null }
export interface TopProductRow { productVariantId: number; productId: number; name: string; quantity: number; revenue: number; profit: number | null; marginPercent: number | null }
export interface ProductionPoint { date: string; quantity: number; batchCount: number }
export interface RecentSaleRow { id: number; saleNo: string; channel: SaleChannel; saleDate: IsoDateTime; customerName: string; grandTotal: number; remaining: number }
export interface CriticalStockRow { kind: 'product' | 'material'; itemId: number; productId: number | null; name: string; quantity: number; minStock: number; unit: string; daysOfCover: number | null }
export interface DueRow { saleId: number; saleNo: string; customerId: number; customerName: string; dueDate: IsoDate; remaining: number; daysLeft: number }
export interface PendingOrderRow {
  id: number; orderNo: string; customerName: string; status: WholesaleOrderStatus; orderDate: IsoDateTime; requestedDeliveryDate: IsoDate | null
  grandTotal: number; quantity: number
}
export interface MonthlyTarget { target: number; achieved: number; percent: number; daysLeft: number; projected: number | null }

export type AlertSeverity = 'critical' | 'warning' | 'info' | 'success'
export interface Alert { key: string; severity: AlertSeverity; category: 'stock' | 'finance' | 'sales' | 'production'; title: string; message: string; isForecast: boolean; link: string | null }

export interface Dashboard {
  from: IsoDate; to: IsoDate; previousFrom: IsoDate; previousTo: IsoDate; trendFrom: IsoDate; trendTo: IsoDate; granularity: 'day' | 'month'; kpis: Kpi[]
  monthlyTarget: MonthlyTarget | null; salesTrend: TrendPoint[]; channelSplit: ChannelSplit[]; topProducts: TopProductRow[]
  topProfitProducts: TopProductRow[]; production: ProductionPoint[]; recentSales: RecentSaleRow[]; criticalStocks: CriticalStockRow[]
  upcomingDues: DueRow[]; pendingOrders: PendingOrderRow[]; alerts: Alert[]
}

export interface DashboardQuery { preset: DatePreset; from?: IsoDate; to?: IsoDate }

// ---------------- Raporlar ----------------

export type ReportColumnType = 'Text' | 'Number' | 'Money' | 'Percent' | 'Date' | 'DateTime'
export interface ReportColumn { key: string; header: string; type: ReportColumnType; sum: boolean }
export interface ReportChartPoint { label: string; value: number; value2: number | null }
export interface ReportTable {
  key: string; title: string; subtitle: string | null; columns: ReportColumn[]; rows: Record<string, unknown>[]
  totals: Record<string, unknown> | null; chart: ReportChartPoint[] | null; notes: string[] | null
}
export interface ReportDefinition { key: string; title: string; group: string; description: string; filters: string[]; requiresFinancial: boolean }
export interface ReportQuery {
  preset?: DatePreset; from?: IsoDate; to?: IsoDate; groupBy?: 'day' | 'week' | 'month' | 'year'; channel?: SaleChannel; categoryId?: number
  customerId?: number; productVariantId?: number; supplierId?: number
}

// ---------------- Arama / Asistan ----------------

export interface SearchHit { type: string; id: number; title: string; subtitle: string | null; url: string; badge: string | null }
export interface SearchGroup { type: string; label: string; hits: SearchHit[] }

export interface ToolTable { columns: string[]; rows: string[][] }
export interface AssistantAnswer {
  answer: string; engine: string; intent: string | null; tables: ToolTable[]; sources: string[]; link: string | null; suggestions: string[]
}
export interface AssistantInfo { engine: string; languageModelConfigured: boolean; examples: string[] }

// ---------------- Ayarlar ----------------

export interface SetupCompany {
  companyName: string; companyLegalName: string | null; companyTaxNumber: string | null; companyTaxOffice: string | null
  companyAddress: string | null; companyPhone: string | null; companyEmail: string | null; posReceiptFooter: string | null
}
export interface SetupWarehouse { id: number; code: string; name: string; address: string | null }
export interface SetupStatus {
  completed: boolean; company: SetupCompany; adminMustChangePassword: boolean; warehouse: SetupWarehouse | null; adminName: string; adminEmail: string
}
export interface PublicSettings {
  companyName: string; companyLogoUrl: string | null; currency: string; vatRates: number[]; defaultVatRate: number
  posReceiptFooter: string | null; posDefaultPaymentMethod: string; posPrintReceipt: boolean; defaultCaseSize: number; theme: 'system' | 'light' | 'dark'
  companyPhone: string | null; companyAddress: string | null; companyTaxOffice: string | null; companyTaxNumber: string | null; companyLegalName: string | null
  expiryWarningDays: number; productShelfLifeMonths: number; dueSoonDays: number
  /** Üretim, hammadde, asistan gibi gelişmiş modüller menüde görünsün mü. */
  showAdvancedModules: boolean
  /** İlk kurulum sihirbazı tamamlandı mı. */
  setupCompleted: boolean
}

export interface SystemSettings {
  companyName: string; companyLegalName: string | null; companyLogoUrl: string | null; companyPhone: string | null; companyEmail: string | null
  companyAddress: string | null; companyTaxOffice: string | null; companyTaxNumber: string | null; companyWebsite: string | null
  currency: string; vatRates: string; defaultVatRate: number; defaultRetailPriceListId: number | null; defaultWholesalePriceListId: number | null
  criticalDaysThreshold: number; forecastWindowDays: number; expiryWarningDays: number; productShelfLifeMonths: number; dueSoonDays: number
  cashAccountForCash: number | null; cashAccountForCard: number | null; cashAccountForTransfer: number | null
  posReceiptFooter: string | null; posDefaultPaymentMethod: string; posPrintReceipt: boolean
  wholesalePaymentTermDays: number; defaultCaseSize: number
  barcodePrefix: string; monthlySalesTarget: number; theme: 'system' | 'light' | 'dark'
  showAdvancedModules: boolean
}

export interface IntegrationLog { id: number; createdAt: IsoDateTime; provider: string; operation: string; reference: string | null; isSandbox: boolean; success: boolean; summary: string | null }

// ---------------- Kullanıcılar / roller / denetim ----------------

export interface User {
  id: number; email: string; fullName: string; phone: string | null; isActive: boolean; mustChangePassword: boolean; isSeedUser: boolean
  lastLoginAt: IsoDateTime | null; createdAt: IsoDateTime; roleIds: number[]; roleNames: string[]; isLocked: boolean
}
export interface UserInput { email: string; fullName: string; phone?: string | null; isActive: boolean; roleIds: number[]; password?: string | null }
export interface Role { id: number; name: string; displayName: string; description: string | null; isSystem: boolean; userCount: number; permissions: string[] }
export interface RoleInput { displayName: string; description?: string | null; permissions: string[] }
export interface PermissionInfo { code: string; group: string; description: string }
export interface PermissionGroup { group: string; permissions: PermissionInfo[] }

export interface AuditLog {
  id: number; createdAt: IsoDateTime; userId: number | null; userName: string | null; action: AuditAction; entityType: string | null
  entityId: string | null; description: string; oldValues: string | null; newValues: string | null; ipAddress: string | null
}
export interface AuditQuery extends PageQuery { userId?: number; action?: AuditAction; entityType?: string; from?: IsoDate; to?: IsoDate }

// ---------------- Yedekleme ----------------

export type BackupKind = 'Automatic' | 'PreMigration' | 'Manual' | 'PreRestore'
export interface BackupSettings { copyFolders: string[]; keepAutomatic: number }
export interface BackupCopyStatus { folder: string; success: boolean; message: string | null; copiedAt: IsoDateTime | null }
export interface BackupRestoreTest {
  testedAt: IsoDateTime; success: boolean; integrityOk: boolean; checksRun: number; violations: string[]; lastMigration: string | null
  message: string | null
}
export interface BackupInfo {
  id: string; fileName: string; kind: BackupKind; createdAt: IsoDateTime; sizeBytes: number; sha256: string; databaseName: string
  appVersion: string | null; lastMigration: string | null; note: string | null; createdBy: string | null; verified: boolean
  verifiedAt: IsoDateTime | null; restoreTest: BackupRestoreTest | null; copies: BackupCopyStatus[]; location: string; isInPrimaryFolder: boolean
}
export interface BackupOverview {
  enabled: boolean; directory: string | null; settings: BackupSettings; automaticIntervalHours: number; lastSuccessfulAt: IsoDateTime | null
  lastAutomaticAt: IsoDateTime | null; nextAutomaticAt: IsoDateTime | null; lastError: string | null; lastErrorAt: IsoDateTime | null
  isBusy: boolean; suggestedCloudFolder: string | null; backups: BackupInfo[]
}
export interface RestoreResult {
  restoredBackupId: string; safetyBackupId: string; restoredAt: IsoDateTime; test: BackupRestoreTest; migrationsApplied: boolean
  preMigrationBackupId: string | null
}
export interface CopyFolderTestResult { success: boolean; message: string; sameDiskAsPrimary: boolean; looksLikeCloudFolder: boolean }

// ---------------- Aracı satıcılar ----------------

/** Ana işletme cirosu (mainRevenue) ile aracı cirosu (endTurnover) ayrı alanlardır; asla toplanmaz. */
export interface IntermediaryFigures {
  salesCount: number; mainRevenue: number; endTurnover: number; intermediaryMargin: number; intermediaryCollections: number
}
export interface IntermediaryListItem {
  id: number; name: string; phone: string | null; email: string | null; isActive: boolean; customerId: number; loginEmail: string | null
  balance: number; thisMonth: IntermediaryFigures; thisMonthMainProfit: number | null
}
export interface IntermediarySaleLine {
  productVariantId: number; productName: string; sku: string; quantity: number; referencePrice: number; purchaseUnitPrice: number
  endUnitPrice: number; purchaseTotal: number; endTotal: number; vatRate: number; endVatAmount: number; barcode: string | null
}
export interface IntermediarySale {
  id: number; saleNo: string; saleDate: IsoDateTime; status: 'Completed' | 'Cancelled'; customerId: number | null; customerName: string | null
  /** Yalnız eski (birleşik akış) kayıtlarda dolu; yeni akışta aracının satışı ana işletme belgesi oluşturmaz. */
  mainSaleId: number | null; mainSaleNo: string | null; endTotal: number; purchaseTotal: number; margin: number; mainGrandTotal: number | null
  notes: string | null
  lines: IntermediarySaleLine[]
  /** endTotal KDV hariçtir; endGrandTotal son müşterinin ödediği KDV dahil toplam. */
  pricesIncludeVat: boolean; endVatTotal: number; endGrandTotal: number; cancelledAt: IsoDateTime | null; cancelReason: string | null
}
export interface IntermediaryCollection {
  id: number; collectedAt: IsoDateTime; amount: number; method: string; customerName: string | null; saleNo: string | null; notes: string | null
}
export interface IntermediaryDetail {
  id: number; name: string; phone: string | null; email: string | null; notes: string | null; isActive: boolean; customerId: number
  customerCode: string; paymentTermDays: number; creditLimit: number; loginEmail: string | null
  loginMustChangePassword: boolean; balance: number; thisMonth: IntermediaryFigures; allTime: IntermediaryFigures
  thisMonthMainProfit: number | null; allTimeMainProfit: number | null; recentSales: IntermediarySale[]; recentCollections: IntermediaryCollection[]
  holdings: IntermediaryHolding[]; recentPurchases: IntermediaryPurchaseSummary[]
}
/** Aracının elindeki stok: ana işletmeden aldığı (iadeler düşülmüş) − kendi müşterilerine sattığı. */
export interface IntermediaryHolding {
  productVariantId: number; productName: string; sku: string; barcode: string | null; imageUrl: string | null; referencePrice: number
  purchased: number; sold: number; onHand: number; averagePurchasePrice: number; vatRate: number
  /** Satışa uygun miktar (rezervasyon yok; elindeki miktar, eksiye düşmez). */
  available: number
}
export interface IntermediaryStockMovement {
  date: IsoDateTime; kind: 'purchase' | 'purchaseCancelled' | 'returnToMain' | 'endSale' | 'endSaleCancelled'; kindLabel: string
  documentNo: string; quantity: number; balance: number; unitPrice: number | null; counterpartyName: string | null
  mainSaleId: number | null; intermediarySaleId: number | null
}
export interface IntermediaryPurchaseSummary {
  saleId: number; saleNo: string; saleDate: IsoDateTime; quantity: number; netTotal: number; grandTotal: number; pricesIncludeVat: boolean; status: string
}
/** Satıcı 1 → Satıcı 2: birim fiyat elle girilir. */
export interface IntermediaryPurchaseInput {
  clientRequestId: string; pricesIncludeVat: boolean; notes?: string | null
  lines: { productVariantId: number; quantity: number; unitPrice: number }[]
}
export interface IntermediaryInput {
  name: string; phone: string | null; email: string | null; notes: string | null; isActive: boolean
  paymentTermDays: number; creditLimit: number; loginEmail: string | null; loginPassword: string | null
}
export interface ChannelSplit {
  from: IsoDate; to: IsoDate; totalRevenue: number; directRevenue: number; intermediaryRevenue: number; totalGrossProfit: number | null
  directGrossProfit: number | null; intermediaryGrossProfit: number | null; intermediaryEndTurnover: number; intermediaryMargin: number
}
export interface PortalSummary { intermediaryId: number; name: string; debtToMain: number; today: IntermediaryFigures; thisMonth: IntermediaryFigures }
export interface PortalProduct {
  productVariantId: number; productName: string; sku: string; barcode: string | null; imageUrl: string | null; referencePrice: number
  purchasePrice: number; purchasePriceIncludesVat: boolean; available: number; vatRate: number
}
export interface PortalCustomer { id: number; name: string; phone: string | null; notes: string | null; createdAt: IsoDateTime }
export interface PortalSaleInput {
  clientRequestId: string; customerId: number | null; lines: { productVariantId: number; quantity: number; endUnitPrice: number }[]
  notes: string | null; collection: { amount: number; method: string } | null
  /** Girilen son müşteri fiyatları KDV dahil mi? */
  pricesIncludeVat?: boolean
}
export interface PortalCollectionInput {
  clientRequestId: string; customerId: number | null; saleId: number | null; amount: number; method: string; notes: string | null
}
export interface PortalReport {
  from: IsoDate; to: IsoDate; groupBy: 'day' | 'month'; total: IntermediaryFigures; debtToMain: number
  rows: { period: string; figures: IntermediaryFigures }[]
}
// ---------------- Mobil uygulama / uzak erişim ----------------

export interface ApkInfo { versionCode: number; versionName: string; url: string; sha256: string | null; size: number | null }
export interface MobileInfo { app: string; serverVersion: string; apk: ApkInfo | null; publicUrl: string | null }
export type TunnelState = 'off' | 'starting' | 'connected' | 'error' | 'not-configured'
export interface ConnectionStatus {
  lanEnabled: boolean; lanUrls: string[]; lanFingerprint: string | null; remoteConfigured: boolean; publicUrl: string | null
  tunnelState: TunnelState | string; tunnelMessage: string | null; canConfigure: boolean; restartRequired: boolean
}
export interface HeartbeatRequest { pending: number; failed: number; appVersion?: string | null; deviceName?: string | null }
export interface HeartbeatResult { serverTime: IsoDateTime; mobileAccessEnabled: boolean }
export type MobileSyncStatus = 'Success' | 'Duplicate' | 'Rejected'
export interface MobileSession {
  id: string; userId: number; userName: string; email: string; roles: string[]; client: string; deviceName: string | null; appVersion: string | null
  createdAt: IsoDateTime; lastSeenAt: IsoDateTime; lastSyncAt: IsoDateTime | null; pendingOperations: number; failedOperations: number
  lastIp: string | null; active: boolean; revokedAt: IsoDateTime | null; revokedReason: string | null; mobileAccessEnabled: boolean
}
export interface MobileSyncEvent {
  id: number; createdAt: IsoDateTime; userName: string; client: string; kind: string; clientRequestId: string | null
  status: MobileSyncStatus; message: string | null; documentNo: string | null
}
export interface PasswordResetRequestItem { id: number; createdAt: IsoDateTime; email: string; userId: number | null; userName: string | null; ipAddress: string | null }
export interface MobileUserAccess {
  id: number; fullName: string; email: string; roles: string[]; isActive: boolean; mobileAccessEnabled: boolean
  lastMobileSeenAt: IsoDateTime | null; activeMobileSessions: number
}
export interface MobileOverview {
  activeMobileSessions: number; onlineLast5Minutes: number; pendingOperations: number; failedOperations: number
  successLast7Days: number; duplicateLast7Days: number; rejectedLast7Days: number; mobileSalesToday: number
  sessions: MobileSession[]; recentEvents: MobileSyncEvent[]; resetRequests: PasswordResetRequestItem[]; users: MobileUserAccess[]
}
export interface RemoteCheckResult { ok: boolean; url: string; statusCode: number | null; message: string; elapsedMs: number }
