using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ParfumErp.Infrastructure.Persistence.Migrations
{
    /// <summary>
    /// Tek depoya geçiş. Şema değişmez; yalnız veri birleştirilir ve hiçbir kayıt silinmez:
    /// <list type="number">
    /// <item>Merkez depo seçilir (aktif, silinmemiş, önce "Main" türü, sonra en küçük Id).</item>
    /// <item>Ön kontrol: ek depolarda bakiye = lot kalanları toplamı olmalı; değilse geçiş durur (THROW → işlem geri alınır,
    /// güncelleme öncesi yedek zaten alınmıştır).</item>
    /// <item>Ek depolardaki her dolu lot için lot bazında "Tek depoya geçiş" hareket çifti yazılır: eski depodan çıkış (TransferOut),
    /// merkez depoya giriş (TransferIn). Bakiyeler buna göre güncellenir; eski depoların bakiyesi 0 olur.</item>
    /// <item>Tüm lotlar (boşalmış olanlar dahil) merkez depoya taşınır: lot numarası, SKT, maliyet ve satış/iade bağlantıları korunur.</item>
    /// <item>Açık toptan sipariş, satın alma ve üretim emirleri merkez depoya yönlendirilir; aracıların depo seçimi kaldırılır.</item>
    /// <item>Ek depolar pasife alınır (silinmez); geçmiş hareketler, satışlar ve belgeler eski depo adlarıyla kalır.</item>
    /// </list>
    /// Geri alma (Down) yoktur: hareket geçmişi ve geçiş kayıtları korunur.
    /// </summary>
    public partial class SingleWarehouse : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.Sql(MergeSql);

        /// <summary>Birleştirme betiği. Testlerden de çalıştırılır; tekrar çalıştırmak güvenlidir (ek depoda stok yoksa yalnız pasife alır).</summary>
        public const string MergeSql = """
                SET NOCOUNT ON;
                DECLARE @central int = (SELECT TOP 1 Id FROM Warehouses WHERE IsActive = 1 AND IsDeleted = 0
                                        ORDER BY CASE WHEN [Type] = 'Main' THEN 0 ELSE 1 END, Id);
                IF @central IS NULL
                    SET @central = (SELECT TOP 1 Id FROM Warehouses WHERE IsDeleted = 0 ORDER BY CASE WHEN [Type] = 'Main' THEN 0 ELSE 1 END, Id);

                -- Boş veritabanı (yeni kurulum: depo kurulum verisiyle sonra oluşur) → yapılacak bir şey yok.
                IF @central IS NOT NULL
                BEGIN
                    UPDATE Warehouses SET IsActive = 1 WHERE Id = @central;

                    -- 1) Ön kontrol: ek depolarda bakiye ile lot kalanları tutarlı olmalı.
                    IF EXISTS (
                        SELECT 1
                        FROM (SELECT WarehouseId, ProductVariantId, MaterialId, Quantity FROM Stock WHERE WarehouseId <> @central) s
                        FULL OUTER JOIN (SELECT WarehouseId, ProductVariantId, MaterialId, SUM(RemainingQuantity) AS Kalan
                                         FROM StockLots WHERE WarehouseId <> @central
                                         GROUP BY WarehouseId, ProductVariantId, MaterialId) l
                          ON l.WarehouseId = s.WarehouseId AND ISNULL(l.ProductVariantId, -1) = ISNULL(s.ProductVariantId, -1)
                         AND ISNULL(l.MaterialId, -1) = ISNULL(s.MaterialId, -1)
                        WHERE ABS(ISNULL(s.Quantity, 0) - ISNULL(l.Kalan, 0)) > 0.0005)
                        THROW 51001, N'Tek depoya geçiş durduruldu: ek depolardaki stok bakiyesi lot kalanlarıyla uyuşmuyor. Veriler değiştirilmedi; destek alın.', 1;

                    -- 2) Lot bazında taşıma hareketleri.
                    DECLARE @now datetime2 = SYSUTCDATETIME();
                    DECLARE @lot int, @wh int, @pv int, @mat int, @qty decimal(18, 4), @cost decimal(18, 4), @lotNo nvarchar(60), @whName nvarchar(200);
                    DECLARE @before decimal(18, 4), @centralName nvarchar(200) = (SELECT Name FROM Warehouses WHERE Id = @central);

                    DECLARE lots CURSOR LOCAL FAST_FORWARD FOR
                        SELECT l.Id, l.WarehouseId, l.ProductVariantId, l.MaterialId, l.RemainingQuantity, l.UnitCost, l.LotNo, w.Name
                        FROM StockLots l JOIN Warehouses w ON w.Id = l.WarehouseId
                        WHERE l.WarehouseId <> @central AND l.RemainingQuantity > 0
                        ORDER BY l.WarehouseId, l.ProductVariantId, l.MaterialId, l.Id;
                    OPEN lots;
                    FETCH NEXT FROM lots INTO @lot, @wh, @pv, @mat, @qty, @cost, @lotNo, @whName;
                    WHILE @@FETCH_STATUS = 0
                    BEGIN
                        -- Eski depodan çıkış
                        SELECT @before = Quantity FROM Stock
                        WHERE WarehouseId = @wh AND ISNULL(ProductVariantId, -1) = ISNULL(@pv, -1) AND ISNULL(MaterialId, -1) = ISNULL(@mat, -1);
                        INSERT INTO StockMovements (CreatedAt, CreatedById, WarehouseId, ProductVariantId, MaterialId, StockLotId, [Type], Quantity,
                                                    QuantityBefore, QuantityAfter, UnitCost, TotalCost, SourceType, SourceId, DocumentNo, Note)
                        VALUES (@now, NULL, @wh, @pv, @mat, @lot, 'TransferOut', -@qty, @before, @before - @qty, @cost, ROUND(@qty * @cost, 2),
                                'SingleWarehouseMigration', NULL, 'TEK-DEPO', LEFT(N'Tek depoya geçiş: ' + @whName + N' → ' + @centralName + N' (lot ' + @lotNo + N')', 500));
                        UPDATE Stock SET Quantity = Quantity - @qty, UpdatedAt = @now
                        WHERE WarehouseId = @wh AND ISNULL(ProductVariantId, -1) = ISNULL(@pv, -1) AND ISNULL(MaterialId, -1) = ISNULL(@mat, -1);

                        -- Merkez depoya giriş
                        IF NOT EXISTS (SELECT 1 FROM Stock WHERE WarehouseId = @central
                                       AND ISNULL(ProductVariantId, -1) = ISNULL(@pv, -1) AND ISNULL(MaterialId, -1) = ISNULL(@mat, -1))
                            INSERT INTO Stock (WarehouseId, ProductVariantId, MaterialId, Quantity, UpdatedAt) VALUES (@central, @pv, @mat, 0, @now);
                        SELECT @before = Quantity FROM Stock
                        WHERE WarehouseId = @central AND ISNULL(ProductVariantId, -1) = ISNULL(@pv, -1) AND ISNULL(MaterialId, -1) = ISNULL(@mat, -1);
                        INSERT INTO StockMovements (CreatedAt, CreatedById, WarehouseId, ProductVariantId, MaterialId, StockLotId, [Type], Quantity,
                                                    QuantityBefore, QuantityAfter, UnitCost, TotalCost, SourceType, SourceId, DocumentNo, Note)
                        VALUES (@now, NULL, @central, @pv, @mat, @lot, 'TransferIn', @qty, @before, @before + @qty, @cost, ROUND(@qty * @cost, 2),
                                'SingleWarehouseMigration', NULL, 'TEK-DEPO', LEFT(N'Tek depoya geçiş: ' + @whName + N' → ' + @centralName + N' (lot ' + @lotNo + N')', 500));
                        UPDATE Stock SET Quantity = Quantity + @qty, UpdatedAt = @now
                        WHERE WarehouseId = @central AND ISNULL(ProductVariantId, -1) = ISNULL(@pv, -1) AND ISNULL(MaterialId, -1) = ISNULL(@mat, -1);

                        FETCH NEXT FROM lots INTO @lot, @wh, @pv, @mat, @qty, @cost, @lotNo, @whName;
                    END
                    CLOSE lots;
                    DEALLOCATE lots;

                    -- 3) Tüm lotlar merkez depoya (boşalmış lotlar dahil; iade edilen ürün aynı lota merkezde döner).
                    UPDATE StockLots SET WarehouseId = @central WHERE WarehouseId <> @central;

                    -- 4) Son kontrol: ek depolarda bakiye kalmamalı.
                    IF EXISTS (SELECT 1 FROM Stock WHERE WarehouseId <> @central AND ABS(Quantity) > 0.0005)
                        THROW 51002, N'Tek depoya geçiş durduruldu: ek depolarda bakiye kaldı. Veriler değiştirilmedi; destek alın.', 1;

                    -- 5) Açık belgeler ve ayarlar merkez depoya.
                    UPDATE WholesaleOrders SET WarehouseId = @central
                    WHERE WarehouseId <> @central AND Status IN ('Draft', 'Confirmed', 'Preparing', 'Ready');
                    UPDATE PurchaseOrders SET WarehouseId = @central
                    WHERE WarehouseId <> @central AND Status IN ('Draft', 'Ordered', 'PartiallyReceived');
                    UPDATE ProductionOrders SET SourceWarehouseId = @central, TargetWarehouseId = @central
                    WHERE (SourceWarehouseId <> @central OR TargetWarehouseId <> @central) AND Status IN ('Planned', 'InProgress');
                    -- Kolon sonraki RemoveIntermediaryWarehouse migration'ında kaldırılır; birleştirme yeniden çalıştırılırsa hata vermesin.
                    IF COL_LENGTH('Intermediaries', 'WarehouseId') IS NOT NULL
                        EXEC(N'UPDATE Intermediaries SET WarehouseId = NULL WHERE WarehouseId IS NOT NULL');
                    UPDATE Settings SET [Value] = CAST(@central AS nvarchar(20)), UpdatedAt = @now
                    WHERE [Key] IN ('pos.warehouseId', 'wholesale.warehouseId', 'production.sourceWarehouseId',
                                    'production.targetWarehouseId', 'purchasing.warehouseId');

                    -- 6) Ek depolar pasif (silinmez: geçmiş kayıtlar eski depo adlarını göstermeye devam eder).
                    UPDATE Warehouses SET IsActive = 0 WHERE Id <> @central AND IsActive = 1;
                END
                """;

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Bilinçli olarak boş: stok geçmişi ve geçiş hareketleri korunur; gerekirse güncelleme öncesi yedekten dönülür.
        }
    }
}
