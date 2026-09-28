import type { WarehouseStock } from './catalog'
import type {
  IsoDate, IsoDateTime, MaterialType, PageQuery, ProductionOrderStatus, PurchaseOrderStatus, SaleChannel, StockDocumentType,
  StockMovementType, UnitOfMeasure, WarehouseType,
} from './common'

// ---------------- Üretim ----------------

export interface ProductionPreviewRequest { productVariantId: number; quantity: number; recipeVersionId?: number | null; sourceWarehouseId?: number | null }

export interface RequirementLine {
  materialId: number; materialCode: string; materialName: string; materialType: MaterialType; unit: UnitOfMeasure; perUnit: number
  required: number; available: number; shortage: number; isSufficient: boolean; unitCost: number | null; totalCost: number | null
  consumed: number | null
}

export interface ProductionPreview {
  productVariantId: number; productName: string; sku: string; recipeId: number; recipeVersionId: number; recipeVersionNo: number
  quantity: number; sourceWarehouseId: number; sourceWarehouseName: string; lines: RequirementLine[]; canProduce: boolean
  maxProducible: number; estimatedUnitCost: number | null; estimatedTotalCost: number | null; message: string | null
}

export interface ProductionOrderInput {
  productVariantId: number; quantity: number; recipeVersionId?: number | null; sourceWarehouseId?: number | null
  targetWarehouseId?: number | null; plannedDate?: IsoDate | null; notes?: string | null; completeImmediately?: boolean
}

export interface CompleteProductionInput { producedQuantity?: number | null; expiryDate?: IsoDate | null; notes?: string | null }

export interface ProductionOrderListItem {
  id: number; orderNo: string; productVariantId: number; productName: string; sku: string; plannedQuantity: number
  producedQuantity: number | null; status: ProductionOrderStatus; plannedDate: IsoDate; createdAt: IsoDateTime; completedAt: IsoDateTime | null
  batchNo: string | null; batchId: number | null; recipeVersionNo: number; estimatedUnitCost: number | null; actualUnitCost: number | null
  createdBy: string | null
}

export interface BatchSummary {
  id: number; batchNo: string; quantity: number; wasteQuantity: number; productionDate: IsoDateTime; expiryDate: IsoDate | null
  unitCost: number | null; totalCost: number | null
}

export interface ProductionOrderDetail {
  id: number; orderNo: string; productVariantId: number; productName: string; sku: string; recipeId: number; recipeVersionId: number
  recipeVersionNo: number; macerationDays: number | null; plannedQuantity: number; producedQuantity: number | null; wasteQuantity: number | null
  status: ProductionOrderStatus; sourceWarehouseId: number; sourceWarehouseName: string; targetWarehouseId: number; targetWarehouseName: string
  plannedDate: IsoDate; createdAt: IsoDateTime; startedAt: IsoDateTime | null; completedAt: IsoDateTime | null; cancelledAt: IsoDateTime | null
  notes: string | null; estimatedUnitCost: number | null; estimatedTotalCost: number | null; actualUnitCost: number | null
  actualTotalCost: number | null; createdBy: string | null; completedBy: string | null; canProduceNow: boolean; items: RequirementLine[]
  batch: BatchSummary | null
}

export interface ProductionOrderQuery extends PageQuery { status?: ProductionOrderStatus; productVariantId?: number; from?: IsoDate; to?: IsoDate }

export interface BatchListItem {
  id: number; batchNo: string; productionOrderId: number; orderNo: string; productVariantId: number; productName: string; sku: string
  quantity: number; wasteQuantity: number; productionDate: IsoDateTime; expiryDate: IsoDate | null; recipeVersionNo: number
  unitCost: number | null; totalCost: number | null; producedBy: string | null; remainingInStock: number
}

export interface BatchConsumption {
  materialId: number; materialCode: string; materialName: string; lotNo: string | null; quantity: number; unit: UnitOfMeasure
  unitCost: number | null; totalCost: number | null; supplierName: string | null; lotExpiry: IsoDate | null
}

export interface BatchDistribution { saleId: number; saleNo: string; saleDate: IsoDateTime; channel: SaleChannel; customerName: string; quantity: number }

export interface BatchDetail {
  batch: BatchListItem; recipeId: number; notes: string | null; consumptions: BatchConsumption[]; distribution: BatchDistribution[]
  stockByWarehouse: WarehouseStock[]
}

export interface BatchQuery extends PageQuery { productVariantId?: number; from?: IsoDate; to?: IsoDate }

// ---------------- Stok ----------------

export interface Warehouse {
  id: number; code: string; name: string; type: WarehouseType; address: string | null; isActive: boolean; itemCount: number; stockValue: number | null
}
export interface WarehouseInput { code: string; name: string; type: WarehouseType; address?: string | null; isActive: boolean }

export type StockKind = 'product' | 'material'

export interface StockItem {
  kind: StockKind; itemId: number; productId: number | null; code: string; name: string; group: string | null; unit: UnitOfMeasure; quantity: number; minStock: number
  status: 'ok' | 'low' | 'out'; byWarehouse: { warehouseId: number; warehouseName: string; quantity: number }[]; unitCost: number | null
  stockValue: number | null; averageDailyUsage: number | null; daysOfCover: number | null; openOrderQuantity: number; nearestExpiry: IsoDate | null
}

export interface StockOverview {
  productStockValue: number | null; materialStockValue: number | null; productSkuCount: number; materialCount: number; lowCount: number
  outCount: number; expiringLotCount: number
}

export interface StockQuery extends PageQuery { kind?: 'product' | 'material' | 'raw' | 'packaging'; warehouseId?: number; status?: 'ok' | 'low' | 'out' | 'critical' }

export interface StockMovement {
  id: number; createdAt: IsoDateTime; kind: StockKind; itemId: number; itemName: string; itemCode: string | null; unit: UnitOfMeasure
  warehouseId: number; warehouseName: string; type: StockMovementType; quantity: number; quantityBefore: number; quantityAfter: number
  unitCost: number | null; totalCost: number | null; lotNo: string | null; sourceType: string; sourceId: number | null; documentNo: string | null
  note: string | null; createdBy: string | null; productId: number | null
}

export interface MovementQuery extends PageQuery {
  productVariantId?: number; materialId?: number; warehouseId?: number; type?: StockMovementType; kind?: StockKind; from?: IsoDate; to?: IsoDate
}

export interface Lot {
  id: number; kind: StockKind; itemId: number; itemName: string; unit: UnitOfMeasure; lotNo: string; warehouseId: number; warehouseName: string
  initialQuantity: number; remainingQuantity: number; unitCost: number | null; expiryDate: IsoDate | null; daysToExpiry: number | null
  supplierName: string | null; productionBatchId: number | null; receivedAt: IsoDateTime
}

export interface LotQuery extends PageQuery {
  kind?: StockKind; productVariantId?: number; materialId?: number; warehouseId?: number; expiringWithinDays?: number; includeEmpty?: boolean
}

export interface StockDocumentLineInput {
  productVariantId?: number | null; materialId?: number | null; quantity: number; lotId?: number | null; unitCost?: number | null
  lotNo?: string | null; expiryDate?: IsoDate | null
}

export interface StockDocumentInput {
  type: StockDocumentType; warehouseId: number; targetWarehouseId?: number | null; customerId?: number | null; reason?: string | null
  note?: string | null; lines: StockDocumentLineInput[]
}

export interface StockDocumentLine {
  id: number; kind: StockKind; itemId: number; itemName: string; unit: UnitOfMeasure; quantity: number; unitCost: number | null
  totalCost: number | null; lotNo: string | null
}

export interface StockDocument {
  id: number; documentNo: string; type: StockDocumentType; documentDate: IsoDateTime; warehouseId: number; warehouseName: string
  targetWarehouseId: number | null; targetWarehouseName: string | null; customerId: number | null; customerName: string | null
  reason: string | null; note: string | null; totalCost: number | null; lineCount: number; createdBy: string | null; lines: StockDocumentLine[]
}

export interface StockDocumentQuery extends PageQuery { type?: StockDocumentType; from?: IsoDate; to?: IsoDate }

// ---------------- Satın alma ----------------

export interface PurchaseLineInput { materialId: number; quantity: number; unitPrice: number; vatRate: number }
export interface PurchaseOrderInput {
  supplierId: number; warehouseId?: number | null; expectedDate?: IsoDate | null; notes?: string | null; placeOrder: boolean; lines: PurchaseLineInput[]
}
export interface ReceiveLineInput {
  orderItemId?: number | null; materialId?: number | null; quantity: number; unitPrice?: number | null; vatRate?: number | null
  lotNo?: string | null; expiryDate?: IsoDate | null
}
export interface ReceiveInput { supplierInvoiceNo?: string | null; dueDate?: IsoDate | null; notes?: string | null; lines: ReceiveLineInput[] }
export interface QuickPurchaseInput {
  supplierId: number; warehouseId?: number | null; supplierInvoiceNo?: string | null; dueDate?: IsoDate | null; notes?: string | null
  lines: ReceiveLineInput[]
}

export interface PurchaseOrderItem {
  id: number; materialId: number; materialCode: string; materialName: string; unit: UnitOfMeasure; quantity: number; unitPrice: number
  vatRate: number; netAmount: number; vatAmount: number; lineTotal: number; receivedQuantity: number; remainingQuantity: number
  shelfLifeDays: number | null
}

export interface ReceiptSummary { id: number; receiptNo: string; receiptDate: IsoDateTime; supplierInvoiceNo: string | null; grandTotal: number }

export interface PurchaseOrderDetail {
  id: number; orderNo: string; supplierId: number; supplierName: string; warehouseId: number; warehouseName: string; status: PurchaseOrderStatus
  orderDate: IsoDateTime; expectedDate: IsoDate | null; netTotal: number; vatTotal: number; grandTotal: number; notes: string | null
  createdBy: string | null; canEdit: boolean; canReceive: boolean; items: PurchaseOrderItem[]; receipts: ReceiptSummary[]
}

export interface PurchaseOrderListItem {
  id: number; orderNo: string; supplierId: number; supplierName: string; status: PurchaseOrderStatus; orderDate: IsoDateTime
  expectedDate: IsoDate | null; itemCount: number; grandTotal: number; receivedPercent: number; isLate: boolean
}

export interface ReceiptItem {
  id: number; materialId: number; materialCode: string; materialName: string; unit: UnitOfMeasure; quantity: number; unitPrice: number
  vatRate: number; lineTotal: number; lotNo: string; expiryDate: IsoDate | null
}

export interface ReceiptDetail {
  id: number; receiptNo: string; purchaseOrderId: number | null; orderNo: string | null; supplierId: number; supplierName: string
  warehouseName: string; receiptDate: IsoDateTime; supplierInvoiceNo: string | null; dueDate: IsoDate | null; netTotal: number
  vatTotal: number; grandTotal: number; notes: string | null; createdBy: string | null; items: ReceiptItem[]
}

export interface ReceiptListItem {
  id: number; receiptNo: string; receiptDate: IsoDateTime; supplierId: number; supplierName: string; orderNo: string | null
  supplierInvoiceNo: string | null; itemCount: number; grandTotal: number; dueDate: IsoDate | null; materials: string
  purchaseOrderId: number | null
}

export interface PurchaseSuggestion {
  materialId: number; code: string; name: string; type: MaterialType; unit: UnitOfMeasure; stock: number; minStock: number
  averageDailyUsage: number | null; daysOfCover: number | null; suggestedQuantity: number; supplierId: number | null; supplierName: string | null
  lastPrice: number | null; reason: string
}

export interface PurchaseOrderQuery extends PageQuery { status?: PurchaseOrderStatus; supplierId?: number; openOnly?: boolean }
export interface ReceiptQuery extends PageQuery { supplierId?: number; materialId?: number; from?: IsoDate; to?: IsoDate }
