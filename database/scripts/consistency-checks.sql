-- Parfüm ERP — veri tutarlılık kontrolleri
-- Her sorgu 0 satır döndürmelidir. (sqlcmd veya SSMS/Azure Data Studio ile çalıştırın)
-- Aynı dosya backend/src/ParfumErp.Infrastructure/Backups/consistency-checks.sql olarak programa gömülüdür (yedek geri yükleme testi).
-- İkisini birlikte güncelleyin; birim testi iki dosyanın aynı olduğunu kontrol eder.
SET NOCOUNT ON;

PRINT '1) Lot kalanlarının toplamı depo bakiyesine eşit olmalı';
SELECT s.WarehouseId, s.ProductVariantId, s.MaterialId, s.Quantity AS Bakiye, ISNULL(l.Kalan, 0) AS LotToplami
FROM Stock s
OUTER APPLY (SELECT SUM(RemainingQuantity) AS Kalan FROM StockLots l
             WHERE l.WarehouseId = s.WarehouseId
               AND ISNULL(l.ProductVariantId, -1) = ISNULL(s.ProductVariantId, -1)
               AND ISNULL(l.MaterialId, -1) = ISNULL(s.MaterialId, -1)) l
WHERE ABS(s.Quantity - ISNULL(l.Kalan, 0)) > 0.0005;

PRINT '2) Son stok hareketinin "sonraki stok" değeri bakiyeye eşit olmalı';
WITH last AS (
    SELECT m.*, ROW_NUMBER() OVER (PARTITION BY m.WarehouseId, m.ProductVariantId, m.MaterialId ORDER BY m.Id DESC) rn
    FROM StockMovements m)
SELECT l.WarehouseId, l.ProductVariantId, l.MaterialId, l.QuantityAfter, s.Quantity
FROM last l
JOIN Stock s ON s.WarehouseId = l.WarehouseId AND ISNULL(s.ProductVariantId, -1) = ISNULL(l.ProductVariantId, -1)
            AND ISNULL(s.MaterialId, -1) = ISNULL(l.MaterialId, -1)
WHERE l.rn = 1 AND ABS(l.QuantityAfter - s.Quantity) > 0.0005;

PRINT '3) Stok hareketlerinin toplamı bakiyeye eşit olmalı';
SELECT s.WarehouseId, s.ProductVariantId, s.MaterialId, s.Quantity, m.Toplam
FROM Stock s
OUTER APPLY (SELECT SUM(Quantity) AS Toplam FROM StockMovements m
             WHERE m.WarehouseId = s.WarehouseId AND ISNULL(m.ProductVariantId, -1) = ISNULL(s.ProductVariantId, -1)
               AND ISNULL(m.MaterialId, -1) = ISNULL(s.MaterialId, -1)) m
WHERE ABS(s.Quantity - ISNULL(m.Toplam, 0)) > 0.0005;

PRINT '4) Cari bakiye = hareketlerin toplamı';
SELECT a.Id, a.Type, a.Balance,
       CASE WHEN a.Type = 'Customer' THEN SUM(t.Debit - t.Credit) ELSE SUM(t.Credit - t.Debit) END AS Hesaplanan
FROM Accounts a LEFT JOIN AccountTransactions t ON t.AccountId = a.Id
GROUP BY a.Id, a.Type, a.Balance
HAVING ABS(a.Balance - ISNULL(CASE WHEN a.Type = 'Customer' THEN SUM(t.Debit - t.Credit) ELSE SUM(t.Credit - t.Debit) END, 0)) > 0.005;

PRINT '5) Müşteri bakiyesi = açık belgeler − dağıtılmamış alacaklar';
SELECT a.CustomerId, a.Balance, ISNULL(o.Acik, 0) AS AcikBelgeler, ISNULL(p.Dagitilmamis, 0) AS DagitilmamisAlacak
FROM Accounts a
OUTER APPLY (SELECT SUM(GrandTotal - PaidAmount) AS Acik FROM Sales s WHERE s.CustomerId = a.CustomerId AND s.Status <> 'Cancelled') o
OUTER APPLY (SELECT SUM(UnallocatedAmount) AS Dagitilmamis FROM Payments p
             WHERE p.CustomerId = a.CustomerId AND p.Direction = 'Incoming' AND p.IsCancelled = 0) p
WHERE a.CustomerId IS NOT NULL AND ABS(a.Balance - (ISNULL(o.Acik, 0) - ISNULL(p.Dagitilmamis, 0))) > 0.005;

PRINT '6) Kasa/banka bakiyesi = hareketlerin toplamı';
SELECT c.Id, c.Name, c.Balance, SUM(t.Amount) AS Hesaplanan
FROM CashAccounts c LEFT JOIN CashTransactions t ON t.CashAccountId = c.Id
GROUP BY c.Id, c.Name, c.Balance
HAVING ABS(c.Balance - ISNULL(SUM(t.Amount), 0)) > 0.005;

PRINT '7) Satışta ödenen = POS ödemeleri + dağıtılan tahsilatlar';
SELECT s.Id, s.SaleNo, s.PaidAmount, ISNULL(sp.Pos, 0) AS Pos, ISNULL(pa.Dagitim, 0) AS Dagitim
FROM Sales s
OUTER APPLY (SELECT SUM(Amount) AS Pos FROM SalePayments x WHERE x.SaleId = s.Id AND x.Method <> 'OnAccount') sp
OUTER APPLY (SELECT SUM(Amount) AS Dagitim FROM PaymentAllocations y WHERE y.SaleId = s.Id) pa
WHERE ABS(s.PaidAmount - (ISNULL(sp.Pos, 0) + ISNULL(pa.Dagitim, 0))) > 0.005 OR s.PaidAmount > s.GrandTotal + 0.005;

PRINT '8) Tahsilat tutarı = dağıtılan + dağıtılmamış';
SELECT p.Id, p.PaymentNo, p.Amount, p.UnallocatedAmount, ISNULL(SUM(a.Amount), 0) AS Dagitilan
FROM Payments p LEFT JOIN PaymentAllocations a ON a.PaymentId = p.Id
WHERE p.Direction = 'Incoming' AND p.IsCancelled = 0
GROUP BY p.Id, p.PaymentNo, p.Amount, p.UnallocatedAmount
HAVING ABS(p.Amount - p.UnallocatedAmount - ISNULL(SUM(a.Amount), 0)) > 0.005;

PRINT '9) Satış kalemi toplamları başlıkla uyumlu';
SELECT s.Id, s.SaleNo, s.GrandTotal, SUM(i.LineTotal) AS Kalemler, s.CostTotal, SUM(i.CostTotal) AS KalemMaliyet
FROM Sales s JOIN SaleItems i ON i.SaleId = s.Id
GROUP BY s.Id, s.SaleNo, s.GrandTotal, s.CostTotal
HAVING ABS(s.GrandTotal - SUM(i.LineTotal)) > 0.005 OR ABS(s.CostTotal - SUM(i.CostTotal)) > 0.005;

PRINT '10) Satış kalemi miktarı = düşülen lot miktarları';
SELECT i.Id, i.Quantity, SUM(l.Quantity) AS LotMiktar
FROM SaleItems i JOIN SaleItemLots l ON l.SaleItemId = i.Id
GROUP BY i.Id, i.Quantity
HAVING ABS(i.Quantity - SUM(l.Quantity)) > 0.0005;

PRINT '11) Üretim partisi maliyeti = tüketim satırlarının toplamı';
SELECT b.BatchNo, b.TotalCost, SUM(c.TotalCost) AS Tuketim
FROM ProductionBatches b JOIN ProductionConsumptions c ON c.ProductionBatchId = b.Id
GROUP BY b.BatchNo, b.TotalCost
HAVING ABS(b.TotalCost - SUM(c.TotalCost)) > 0.01;

PRINT 'Kontroller tamamlandı.';
