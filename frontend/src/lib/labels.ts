import type {
  AccountTransactionType, AuditAction, BackupKind, CashAccountType, CashTransactionCategory, CostChangeReason, CustomerType, FragranceFamily, Gender,
  MaterialKind, MaterialType, PaymentMethod, PriceListType, ProductionOrderStatus, PurchaseOrderStatus, ReturnCondition, SaleChannel,
  SaleStatus, StockDocumentType, StockMovementType, UnitOfMeasure, WarehouseType, WholesaleOrderStatus,
} from '@/types'

/** Durum rozetlerinin ton adları (StatusBadge ile eşleşir). */
export type Tone = 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info' | 'muted'

export const genderLabels: Record<Gender, string> = { Unisex: 'Unisex', Female: 'Kadın', Male: 'Erkek' }

export const backupKindLabels: Record<BackupKind, [string, Tone]> = {
  Automatic: ['Otomatik', 'info'], PreMigration: ['Güncelleme öncesi', 'gold'], Manual: ['Elle', 'neutral'],
  PreRestore: ['Geri yükleme öncesi', 'warning'],
}

export const fragranceFamilyLabels: Record<FragranceFamily, string> = {
  Woody: 'Odunsu', Floral: 'Çiçeksi', Oriental: 'Oryantal / Amber', Citrus: 'Narenciye', Aromatic: 'Aromatik', Gourmand: 'Gurme',
  Leather: 'Deri', Musk: 'Misk', Aquatic: 'Aquatik', Chypre: 'Şipre', Fruity: 'Meyveli',
}

export const unitLabels: Record<UnitOfMeasure, string> = { Piece: 'adet', Milliliter: 'ml', Liter: 'L', Gram: 'g', Kilogram: 'kg' }

export const materialKindLabels: Record<MaterialKind, string> = { Raw: 'Hammadde', Packaging: 'Ambalaj' }

export const materialTypeLabels: Record<MaterialType, string> = {
  Essence: 'Esans', Alcohol: 'Alkol', Fixative: 'Sabitleyici', Solvent: 'Çözücü', Bottle: 'Şişe', Cap: 'Kapak', Pump: 'Pompa', Box: 'Kutu',
  Label: 'Etiket', Other: 'Diğer',
}

export const rawMaterialTypes: MaterialType[] = ['Essence', 'Alcohol', 'Fixative', 'Solvent', 'Other']
export const packagingMaterialTypes: MaterialType[] = ['Bottle', 'Cap', 'Pump', 'Box', 'Label', 'Other']

export const paymentMethodLabels: Record<PaymentMethod, string> = {
  Cash: 'Nakit', Card: 'Kart', BankTransfer: 'Havale / EFT', Check: 'Çek / Senet', Other: 'Diğer', OnAccount: 'Açık hesap',
}

export const channelLabels: Record<SaleChannel, string> = { Retail: 'Perakende', Wholesale: 'Toptan' }

export const saleStatusLabels: Record<SaleStatus, [string, Tone]> = {
  Completed: ['Tamamlandı', 'success'], PartiallyReturned: ['Kısmi iade', 'warning'], Returned: ['İade edildi', 'danger'],
  Cancelled: ['İptal', 'muted'],
}

export const orderStatusLabels: Record<WholesaleOrderStatus, [string, Tone]> = {
  Draft: ['Taslak', 'muted'], Confirmed: ['Onaylandı', 'info'], Preparing: ['Hazırlanıyor', 'warning'], Ready: ['Hazır', 'gold'],
  Shipped: ['Kargolandı', 'neutral'], Delivered: ['Teslim edildi', 'success'], Cancelled: ['İptal', 'danger'],
}

export const productionStatusLabels: Record<ProductionOrderStatus, [string, Tone]> = {
  Planned: ['Planlandı', 'info'], InProgress: ['Üretimde', 'warning'], Completed: ['Tamamlandı', 'success'], Cancelled: ['İptal', 'muted'],
}

export const purchaseStatusLabels: Record<PurchaseOrderStatus, [string, Tone]> = {
  Draft: ['Taslak', 'muted'], Ordered: ['Sipariş verildi', 'info'], PartiallyReceived: ['Kısmi teslim', 'warning'],
  Received: ['Teslim alındı', 'success'], Cancelled: ['İptal', 'danger'],
}

export const movementTypeLabels: Record<StockMovementType, string> = {
  Opening: 'Açılış', Purchase: 'Satın alma', ProductionOutput: 'Üretim girişi', ProductionConsumption: 'Üretim tüketimi',
  RetailSale: 'Perakende satış', WholesaleSale: 'Toptan satış', SaleReturn: 'Satış iadesi', Waste: 'Fire', Sample: 'Numune', Gift: 'Hediye',
  // TransferIn/Out: yalnız 2.0 öncesi geçmiş kayıtlar ve tek depoya geçişteki birleştirme hareketleri (yeni transfer yapılamaz).
  AdjustmentIn: 'Sayım fazlası', AdjustmentOut: 'Sayım eksiği', TransferIn: 'Eski transfer girişi (arşiv)', TransferOut: 'Eski transfer çıkışı (arşiv)',
}

export const stockDocumentTypeLabels: Record<StockDocumentType, string> = {
  Waste: 'Fire', Sample: 'Numune', Gift: 'Hediye / ücretsiz ürün', Adjustment: 'Sayım düzeltme', Transfer: 'Eski depo transferi (arşiv)',
  Opening: 'Açılış stoğu',
}

export const customerTypeLabels: Record<CustomerType, string> = { Retail: 'Perakende', Wholesale: 'Toptan' }

export const accountTransactionTypeLabels: Record<AccountTransactionType, string> = {
  OpeningBalance: 'Açılış bakiyesi', Sale: 'Satış', Collection: 'Tahsilat', SaleReturn: 'İade', Refund: 'Para iadesi', Purchase: 'Alış',
  SupplierPayment: 'Ödeme', Adjustment: 'Düzeltme',
}

export const cashAccountTypeLabels: Record<CashAccountType, string> = { Cash: 'Nakit kasa', Bank: 'Banka', PosTerminal: 'POS (kart)' }

export const cashCategoryLabels: Record<CashTransactionCategory, string> = {
  Opening: 'Açılış', RetailSale: 'Perakende satış', Collection: 'Tahsilat', SupplierPayment: 'Tedarikçi ödemesi', Refund: 'İade ödemesi',
  Expense: 'Gider', OtherIncome: 'Diğer gelir', Transfer: 'Virman',
}

export const priceListTypeLabels: Record<PriceListType, string> = { Retail: 'Perakende', Wholesale: 'Toptan' }
export const warehouseTypeLabels: Record<WarehouseType, string> = { Main: 'Ana depo', Store: 'Mağaza', Production: 'Üretim' }
export const returnConditionLabels: Record<ReturnCondition, string> = { Resellable: 'Sağlam (stoğa al)', Damaged: 'Hasarlı (stoğa girmez)' }
export const costReasonLabels: Record<CostChangeReason, string> = { Purchase: 'Satın alma', Production: 'Üretim', Manual: 'Elle', Opening: 'Açılış' }

export const auditActionLabels: Record<AuditAction, [string, Tone]> = {
  Create: ['Oluşturma', 'success'], Update: ['Güncelleme', 'info'], Delete: ['Silme', 'danger'], Login: ['Giriş', 'neutral'],
  LoginFailed: ['Hatalı giriş', 'warning'], Logout: ['Çıkış', 'muted'], PasswordChange: ['Şifre değişikliği', 'gold'], Business: ['İşlem', 'neutral'],
}

export const stockStatusLabels: Record<'ok' | 'low' | 'out', [string, Tone]> = {
  ok: ['Yeterli', 'success'], low: ['Kritik', 'warning'], out: ['Tükendi', 'danger'],
}
