import type {
  CostChangeReason, FragranceFamily, Gender, IsoDate, IsoDateTime, MaterialKind, MaterialType, PageQuery, PriceListType, StockStatus,
  UnitOfMeasure,
} from './common'

export interface Brand { id: number; name: string; description: string | null; isActive: boolean; productCount: number }
export interface BrandInput { name: string; description?: string | null; isActive: boolean }

export interface Category {
  id: number; name: string; description: string | null; parentId: number | null; parentName: string | null; isActive: boolean; productCount: number
}
export interface CategoryInput { name: string; description?: string | null; parentId?: number | null; isActive: boolean }

export interface VariantSummary {
  id: number; name: string; sku: string; barcode: string | null; volumeMl: number; retailPrice: number; wholesalePrice: number
  unitCost: number | null; stock: number; minStock: number; caseSize: number; isActive: boolean; isSample: boolean; stockStatus: StockStatus
}

export interface ProductListItem {
  id: number; name: string; brandId: number | null; brandName: string | null; categoryId: number | null; categoryName: string | null
  gender: Gender; fragranceFamily: FragranceFamily; imageUrl: string | null; isActive: boolean; totalStock: number
  minRetailPrice: number; maxRetailPrice: number; variants: VariantSummary[]
}

export interface BarcodeDto { id: number; code: string; multiplier: number; description: string | null }
export interface WarehouseStock { warehouseId: number; warehouseName: string; quantity: number }

export interface VariantDetail {
  id: number; name: string; sku: string; barcode: string | null; volumeMl: number; retailPrice: number; wholesalePrice: number
  minWholesaleQuantity: number; unitCost: number | null; vatRate: number; minStock: number; caseSize: number; isSample: boolean
  isActive: boolean; stock: number; stockByWarehouse: WarehouseStock[]; barcodes: BarcodeDto[]; recipeId: number | null
  activeRecipeVersionNo: number | null; recipeUnitCost: number | null; soldLast30Days: number; averageDailySales: number | null
  daysOfCover: number | null; marginPercent: number | null
}

export interface PriceHistoryEntry {
  changedAt: IsoDateTime; variantName: string; priceType: PriceListType; oldPrice: number; newPrice: number; changePercent: number | null
  changedBy: string | null
}

export interface CostHistoryEntry {
  changedAt: IsoDateTime; itemName: string; oldCost: number; newCost: number; changePercent: number | null; reason: CostChangeReason
  documentNo: string | null
}

export interface ProductDetail {
  id: number; name: string; brandId: number | null; brandName: string | null; categoryId: number | null; categoryName: string | null
  gender: Gender; fragranceFamily: FragranceFamily; description: string | null; topNotes: string | null; heartNotes: string | null
  baseNotes: string | null; imageUrl: string | null; isActive: boolean; createdAt: IsoDateTime; variants: VariantDetail[]
  priceHistory: PriceHistoryEntry[]; costHistory: CostHistoryEntry[]
}

export interface VariantInput {
  id?: number | null; name: string; sku: string; barcode?: string | null; volumeMl: number; retailPrice: number; wholesalePrice: number
  minWholesaleQuantity: number; unitCost?: number | null; vatRate: number; minStock: number; caseSize: number; isSample: boolean; isActive: boolean
}

export interface ProductInput {
  name: string; brandId?: number | null; categoryId?: number | null; gender: Gender; fragranceFamily: FragranceFamily
  description?: string | null; topNotes?: string | null; heartNotes?: string | null; baseNotes?: string | null; imageUrl?: string | null
  isActive: boolean; variants: VariantInput[]
}

export interface ProductQuery extends PageQuery { categoryId?: number; brandId?: number; isActive?: boolean; stockStatus?: StockStatus }

export interface VariantLookup {
  id: number; productId: number; productName: string; name: string; displayName: string; sku: string; barcode: string | null
  retailPrice: number; wholesalePrice: number; vatRate: number; caseSize: number; minWholesaleQuantity: number; stock: number
  totalStock: number; unitCost: number | null; imageUrl: string | null; categoryId: number | null; categoryName: string | null
  brandName: string | null; fragranceFamily: FragranceFamily; isActive: boolean
}

export interface VariantQuery extends PageQuery { categoryId?: number; warehouseId?: number; onlyActive?: boolean; inStock?: boolean }

export interface BarcodeLookup { variant: VariantLookup; multiplier: number; code: string }
export interface BarcodeInput { code: string; multiplier: number; description?: string | null }

// ---------------- Malzemeler ----------------

export interface MaterialListItem {
  id: number; code: string; name: string; kind: MaterialKind; type: MaterialType; unit: UnitOfMeasure; unitCost: number | null
  lastPurchasePrice: number | null; stock: number; minStock: number; stockStatus: StockStatus; stockValue: number | null
  defaultSupplierId: number | null; defaultSupplierName: string | null; nearestExpiry: IsoDate | null; isActive: boolean
}

export interface MaterialLot {
  id: number; lotNo: string; warehouseId: number; warehouseName: string; initialQuantity: number; remainingQuantity: number
  unitCost: number | null; expiryDate: IsoDate | null; isExpired: boolean; daysToExpiry: number | null; supplierName: string | null
  receivedAt: IsoDateTime
}

export interface MaterialUsage { recipeId: number; productName: string; variantName: string; quantity: number; unit: UnitOfMeasure; activeVersion: boolean }

export interface MaterialDetail {
  id: number; code: string; name: string; kind: MaterialKind; type: MaterialType; unit: UnitOfMeasure; unitCost: number | null
  lastPurchasePrice: number | null; minStock: number; density: number | null; shelfLifeDays: number | null; defaultSupplierId: number | null
  defaultSupplierName: string | null; description: string | null; isActive: boolean; stock: number; usableStock: number; stockStatus: StockStatus
  consumedLast30Days: number; averageDailyUsage: number | null; daysOfCover: number | null; lots: MaterialLot[]; usedIn: MaterialUsage[]
  costHistory: CostHistoryEntry[]
}

export interface MaterialInput {
  code?: string | null; name: string; kind?: MaterialKind | null; type: MaterialType; unit: UnitOfMeasure; unitCost?: number | null
  minStock: number; density?: number | null; shelfLifeDays?: number | null; defaultSupplierId?: number | null; description?: string | null
  isActive: boolean
}

export interface MaterialQuery extends PageQuery { kind?: MaterialKind; type?: MaterialType; criticalOnly?: boolean; isActive?: boolean }

// ---------------- Reçeteler ----------------

export interface RecipeItemInput { materialId: number; quantity: number; unit: UnitOfMeasure; note?: string | null }
export interface RecipeInput { productVariantId: number; name?: string | null; notes?: string | null; macerationDays?: number | null; items: RecipeItemInput[] }
export interface RecipeVersionInput { notes?: string | null; macerationDays?: number | null; activate: boolean; items: RecipeItemInput[] }

export interface RecipeCostLine {
  materialId: number; materialCode: string; materialName: string; materialType: MaterialType; quantity: number; unit: UnitOfMeasure
  quantityInMaterialUnit: number; materialUnit: UnitOfMeasure; unitCost: number | null; lineCost: number | null; sharePercent: number | null
  note: string | null
}

export interface RecipeCost { lines: RecipeCostLine[]; unitCost: number | null; quantity: number; totalCost: number | null }

export interface RecipeListItem {
  id: number; productVariantId: number; productName: string; variantName: string; sku: string; name: string; activeVersionNo: number | null
  versionCount: number; itemCount: number; unitCost: number | null; productUnitCost: number | null; retailPrice: number; updatedAt: IsoDateTime
}

export interface RecipeVersion {
  id: number; versionNo: number; isActive: boolean; notes: string | null; macerationDays: number | null; createdAt: IsoDateTime
  createdBy: string | null; usedInProductionCount: number; cost: RecipeCost
}

export interface RecipeDetail {
  id: number; productVariantId: number; productName: string; variantName: string; sku: string; volumeMl: number; retailPrice: number
  wholesalePrice: number; vatRate: number; name: string; notes: string | null; activeVersionId: number | null; versions: RecipeVersion[]
}

// ---------------- Barkod içe aktarma ----------------

export type ImportRowStatus = 'Ready' | 'AlreadyLinked' | 'Conflict' | 'NoMatch' | 'Invalid' | 'Duplicate'
export interface ParsedFile { headers: string[]; rows: string[][]; totalRows: number; warning: string | null }
export interface ImportRowInput { rowNo: number; barcode: string | null; sku: string | null; productName: string | null; productVariantId: number | null; multiplier: number | null }
export interface ImportCandidate { productVariantId: number; displayName: string; sku: string; barcode: string | null }
export interface ImportRowResult {
  rowNo: number; barcode: string; status: ImportRowStatus; productVariantId: number | null; productName: string | null; matchedBy: string | null
  message: string | null; warning: string | null; multiplier: number; candidates: ImportCandidate[]
}
export interface ImportValidateResult {
  rows: ImportRowResult[]; ready: number; alreadyLinked: number; conflict: number; noMatch: number; invalid: number; duplicate: number
}
export interface ImportCommitResult { added: number; setAsPrimary: number; skipped: number; rows: ImportRowResult[] }