using Microsoft.EntityFrameworkCore;
using ParfumErp.Api.Security;
using ParfumErp.Application.Abstractions;
using ParfumErp.Application.Common;
using ParfumErp.Application.Features.Catalog;
using ParfumErp.Application.Features.Finance;
using ParfumErp.Application.Features.Inventory;
using ParfumErp.Application.Features.Materials;
using ParfumErp.Application.Features.Parties;
using ParfumErp.Application.Features.Pricing;
using ParfumErp.Application.Features.Production;
using ParfumErp.Application.Features.Purchasing;
using ParfumErp.Application.Features.Recipes;
using ParfumErp.Application.Features.Sales;
using ParfumErp.Application.Features.Settings;
using ParfumErp.Application.Features.Wholesale;
using ParfumErp.Domain.Calculations;
using ParfumErp.Domain.Common;
using ParfumErp.Domain.Enums;
using ParfumErp.Domain.Identity;
using ParfumErp.Infrastructure.Persistence;
using static ParfumErp.Api.Seeding.DemoCatalog;

namespace ParfumErp.Api.Seeding;

/// <summary>
/// Demo işletme geçmişi üreticisi. Veriyi doğrudan tabloya yazmaz: son ~6 ayı gün gün simüle ederek gerçek iş
/// servislerini çağırır (alım → üretim → transfer → POS → toptan sipariş/sevk → tahsilat → iade → fire → ödeme).
/// Böylece stok, lot, maliyet, cari, kasa ve kâr birbiriyle birebir tutarlıdır. Rastgelelik sabit tohumludur (tekrar üretilebilir).
/// </summary>
public sealed class DemoDataSeeder(
    AppDbContext db,
    AppTimeProvider time,
    BusinessClock clock,
    CatalogService catalog,
    MaterialService materials,
    RecipeService recipes,
    SupplierService suppliers,
    CustomerService customers,
    PricingService pricing,
    PurchasingService purchasing,
    ProductionService production,
    PosService pos,
    WholesaleOrderService wholesale,
    PaymentService payments,
    ReturnService returns,
    StockService stock,
    CashService cash,
    CashLedger cashLedger,
    InventoryEngine inventory,
    ILogger<DemoDataSeeder> logger)
{
    private const int SimulationDays = 182;
    private readonly Random _rng = new(20260928);
    private DateTime _realNowUtc;
    private DateOnly _today;

    // Kimlikler
    private readonly Dictionary<string, int> _users = [];
    private readonly Dictionary<string, int> _suppliers = [];
    private readonly Dictionary<string, int> _materials = [];
    private readonly Dictionary<string, decimal> _materialPrice = [];
    private readonly Dictionary<string, DemoCatalog.MaterialDef> _materialDefs = [];
    private readonly List<VariantInfo> _variants = [];
    private readonly List<(int Id, CustomerDef Def)> _wholesaleCustomers = [];
    private readonly List<(int Id, CustomerDef Def)> _retailCustomers = [];
    private int _merkez, _magaza, _kasa, _pos, _banka, _bayiList, _standardList;

    // Zamanlanmış işler
    private readonly List<PendingPurchase> _pendingPurchases = [];
    private readonly List<PendingShipment> _pendingShipments = [];
    private readonly List<(DateOnly Day, int OrderId)> _pendingDeliveries = [];
    private readonly List<ScheduledCollection> _collections = [];
    private readonly List<(DateOnly Day, int SupplierId, decimal Amount, string ReceiptNo)> _supplierPayments = [];
    private readonly List<(DateOnly Day, int SaleId, int SaleItemId, PaymentMethod Method)> _retailReturns = [];

    private sealed record VariantInfo(int Id, int ProductId, ProductDef Product, int Size, string Sku, decimal Retail, int CaseSize);

    private sealed record PendingPurchase(DateOnly ReceiveDay, int OrderId, bool Partial);

    private sealed record PendingShipment(DateOnly ShipDay, int OrderId, bool Partial, int Attempt = 0);

    private sealed record ScheduledCollection(DateOnly Day, int CustomerId, int SaleId, decimal Fraction);

    public async Task RunAsync(CancellationToken ct)
    {
        _realNowUtc = DateTime.UtcNow;
        _today = clock.Today;
        var start = _today.AddDays(-SimulationDays);

        using var auditScope = AuditScope.Suppress();
        await LoadReferencesAsync(ct);

        await At(start.AddDays(-2), 9, 0, "admin", () => CreateMasterDataAsync(ct));
        await At(start.AddDays(-1), 10, 0, "warehouse", () => OpeningPurchasesAsync(start.AddDays(-1), ct));
        await At(start, 8, 0, "production", () => OpeningProductionAsync(start, ct));

        for (var day = start; day <= _today; day = day.AddDays(1))
        {
            await SimulateDayAsync(day, ct);
            // Haftada bir ilerleme kaydı (masaüstü kurulumu bununla ilerleme çubuğunu günceller).
            if (day.DayOfWeek == DayOfWeek.Monday || day == _today)
            {
                logger.LogInformation("Demo simülasyonu: {Day:yyyy-MM-dd} tamamlandı", day);
            }
        }

        await FinalTouchesAsync(ct);
    }

    // ------------------------------------------------------------------ çerçeve

    private async Task At(DateOnly day, int hour, int minute, string userKey, Func<Task> action)
    {
        var utc = clock.LocalToUtc(day, new TimeOnly(hour, minute));
        if (utc > _realNowUtc)
        {
            return;
        }

        using (time.Freeze(utc))
        using (CurrentUser.Impersonate(_users[userKey], DisplayName(userKey), Permissions.All.Select(p => p.Code)))
        {
            try
            {
                await action();
            }
            catch (BusinessRuleException ex)
            {
                // Simülasyonda nadir iş kuralı çakışması (ör. stok yetmedi) olursa o adım atlanır; gerçek sistemde de kullanıcıya bu mesaj gösterilir.
                logger.LogDebug("Demo adımı atlandı ({Day:yyyy-MM-dd} {Hour}:{Minute}): {Message}", day, hour, minute, ex.Message);
            }
            finally
            {
                db.ChangeTracker.Clear();
            }
        }
    }

    private static string DisplayName(string key) => key switch
    {
        "cashier" => "Kasiyer Elif Yılmaz",
        "warehouse" => "Depo Murat Kaya",
        "production" => "Üretim Selin Aydın",
        "accounting" => "Muhasebe Can Demir",
        _ => "Admin Yönetici",
    };

    private async Task LoadReferencesAsync(CancellationToken ct)
    {
        var users = await db.Users.AsNoTracking().ToDictionaryAsync(u => u.Email, u => u.Id, ct);
        _users["admin"] = users["admin@example.com"];
        _users["cashier"] = users["cashier@example.com"];
        _users["warehouse"] = users["warehouse@example.com"];
        _users["production"] = users["production@example.com"];
        _users["accounting"] = users["accounting@example.com"];

        _merkez = await db.Warehouses.Where(w => w.Type == WarehouseType.Main).Select(w => w.Id).FirstAsync(ct);
        _magaza = await db.Warehouses.Where(w => w.Type == WarehouseType.Store).Select(w => w.Id).FirstAsync(ct);
        _kasa = await db.CashAccounts.Where(a => a.Type == CashAccountType.Cash).Select(a => a.Id).FirstAsync(ct);
        _pos = await db.CashAccounts.Where(a => a.Type == CashAccountType.PosTerminal).Select(a => a.Id).FirstAsync(ct);
        _banka = await db.CashAccounts.Where(a => a.Type == CashAccountType.Bank).Select(a => a.Id).FirstAsync(ct);
        _standardList = await db.PriceLists.Where(p => p.Type == PriceListType.Wholesale && p.IsDefault).Select(p => p.Id).FirstAsync(ct);
        _bayiList = await db.PriceLists.Where(p => p.Type == PriceListType.Wholesale && !p.IsDefault).Select(p => p.Id).FirstAsync(ct);
    }

    private T Pick<T>(IReadOnlyList<T> items, Func<T, int> weight)
    {
        var total = items.Sum(weight);
        var roll = _rng.Next(total);
        foreach (var item in items)
        {
            roll -= weight(item);
            if (roll < 0)
            {
                return item;
            }
        }

        return items[^1];
    }

    private bool Chance(double p) => _rng.NextDouble() < p;

    // ------------------------------------------------------------------ ana veri

    private async Task CreateMasterDataAsync(CancellationToken ct)
    {
        var brandIds = new Dictionary<string, int>();
        foreach (var (name, desc) in new[]
                 {
                     ("Essence Atelier", "Ana marka — günlük ve imza kokular."),
                     ("Nour Collection", "Çiçeksi ve gurme kadın koleksiyonu."),
                     ("Privé Extrait", "Yüksek konsantrasyonlu premium seri."),
                 })
        {
            brandIds[name] = (await catalog.SaveBrandAsync(null, new BrandInput(name, desc), ct)).Id;
        }

        var categoryIds = new Dictionary<string, int>();
        foreach (var (name, desc) in new[]
                 {
                     (Edp, "%18–22 esans oranı, 6–8 saat kalıcılık."),
                     (Edt, "%10–14 esans oranı, hafif ve ferah."),
                     (Extrait, "%25–30 esans oranı, en yüksek kalıcılık."),
                     ("Numune / Tester", "Mağaza testerları ve numune şişeler."),
                 })
        {
            categoryIds[name] = (await catalog.SaveCategoryAsync(null, new CategoryInput(name, desc, null), ct)).Id;
        }

        foreach (var s in Suppliers)
        {
            var created = await suppliers.SaveAsync(null, new SupplierInput(s.Name, s.Contact, s.Phone,
                $"siparis@{Slug(s.Name)}.example", $"{s.City} Organize Sanayi Bölgesi", s.City, s.TaxNo, s.TaxOffice, s.Term, null), ct);
            _suppliers[s.Key] = created.Id;
        }

        // Malzemeler: temel hammadde + ambalaj + her parfümün kendi esansı
        var materialDefs = BaseMaterials.Concat(Products.Select(p => new MaterialDef($"ess:{p.Code}", $"{p.Name} Esansı", MaterialType.Essence,
            UnitOfMeasure.Kilogram, p.EssencePricePerKg, 1.5m, 6m, p.EssencePricePerKg >= 5000 ? "essence2" : "essence", 540,
            Density: 0.93m + (p.Code[0] % 5) / 100m))).ToList();
        foreach (var m in materialDefs)
        {
            var created = await materials.SaveAsync(null, new MaterialInput(null, m.Name, null, m.Type, m.Unit, null, m.MinStock, m.Density,
                m.ShelfLifeDays, _suppliers[m.Supplier], null), ct);
            _materials[m.Key] = created.Id;
            _materialPrice[m.Key] = m.Price;
            _materialDefs[m.Key] = m;
        }

        // Ürünler, varyantlar, barkodlar
        foreach (var p in Products)
        {
            var sizes = p.HasThirty ? new[] { 30, 50, 100 } : [50, 100];
            var variants = sizes.Select(size =>
            {
                var retail = size switch
                {
                    100 => p.Retail100,
                    50 => Math.Round(p.Retail100 * 0.62m / 10) * 10 - 1,
                    _ => Math.Round(p.Retail100 * 0.45m / 10) * 10 - 1,
                };
                var wholesalePrice = Math.Round(retail / 1.2m * 0.826m / 5) * 5;
                return new VariantInput(null, $"{size} ml", $"{p.Code}-{size}", null, size, retail, wholesalePrice, 6, null, 20,
                    size == 100 ? 40 : size == 50 ? 30 : 20, size == 100 ? 24 : size == 50 ? 36 : 48);
            }).ToList();

            var product = await catalog.CreateProductAsync(new ProductInput(p.Name, brandIds[p.Brand], categoryIds[p.Category], p.Gender, p.Family,
                p.Description, p.Top, p.Heart, p.Base, null, true, variants), ct);

            foreach (var v in product.Variants)
            {
                await catalog.GenerateBarcodeAsync(v.Id, ct);
                if (v.VolumeMl == 100)
                {
                    // Koli barkodu: okutulunca 24 adet eklenir.
                    await catalog.AddBarcodeAsync(v.Id, new BarcodeInput(Ean13.Generate("8690009", v.Id), v.CaseSize, $"Koli barkodu ({v.CaseSize} adet)"), ct);
                }

                _variants.Add(new VariantInfo(v.Id, product.Id, p, (int)v.VolumeMl, v.Sku, v.RetailPrice, v.CaseSize));

                // Reçete: konsantrasyona göre esans / alkol / sabitleyici + boyuta göre ambalaj
                var (essPct, alcPct, fixPct, dpgPct) = p.Category switch
                {
                    Extrait => (0.28m, 0.67m, 0.05m, 0m),
                    Edt => (0.12m, 0.83m, 0.03m, 0.02m),
                    _ => (0.20m, 0.75m, 0.05m, 0m),
                };
                var size = v.VolumeMl;
                var items = new List<RecipeItemInput>
                {
                    new(_materials[$"ess:{p.Code}"], size * essPct, UnitOfMeasure.Milliliter, "Esans"),
                    new(_materials["alcohol"], size * alcPct, UnitOfMeasure.Milliliter, null),
                    new(_materials["fixative"], size * fixPct, UnitOfMeasure.Milliliter, null),
                };
                if (dpgPct > 0)
                {
                    items.Add(new(_materials["dpg"], size * dpgPct, UnitOfMeasure.Milliliter, null));
                }

                items.Add(new(_materials[$"bottle{size:0}"], 1, UnitOfMeasure.Piece, null));
                items.Add(new(_materials["pump"], 1, UnitOfMeasure.Piece, null));
                items.Add(new(_materials[$"cap{size:0}"], 1, UnitOfMeasure.Piece, null));
                items.Add(new(_materials[$"box{size:0}"], 1, UnitOfMeasure.Piece, null));
                items.Add(new(_materials["label"], 1, UnitOfMeasure.Piece, null));
                await recipes.CreateAsync(new RecipeInput(v.Id, null, $"{p.Category} — {size:0} ml dolum", p.Category == Extrait ? 28 : 14, items), ct);
            }
        }

        // Fiyat kademeleri (toptan taban fiyatından; kullanıcı ekrandan değiştirebilir)
        await pricing.ApplyBulkTiersAsync(_standardList, new BulkTierRequest(
        [
            new(1, -21), new(10, -18), new(50, 0), new(100, 9), new(250, 18),
        ], "Wholesale", 5, null), ct);
        await pricing.ApplyBulkTiersAsync(_bayiList, new BulkTierRequest(
        [
            new(1, -15), new(10, -12), new(50, 5), new(100, 13), new(250, 22),
        ], "Wholesale", 5, null), ct);

        // Müşteriler
        foreach (var c in Wholesale)
        {
            var created = await customers.SaveAsync(null, new CustomerInput(CustomerType.Wholesale, null, null, c.Company, c.Phone, c.Email,
                $"{c.District} Mah. Ticaret Cad. No:{_rng.Next(1, 120)}", c.City, c.District, c.TaxNo, c.TaxOffice,
                c.Bayi ? _bayiList : null, c.Term, c.CreditLimit, null), ct);
            _wholesaleCustomers.Add((created.Id, c));
        }

        foreach (var c in Retail)
        {
            var created = await customers.SaveAsync(null, new CustomerInput(CustomerType.Retail, c.First, c.Last, null, c.Phone, c.Email,
                null, c.City, c.District, null, null, null, c.Term, c.CreditLimit, null), ct);
            _retailCustomers.Add((created.Id, c));
        }

        // ABC Kozmetik'e özel anlaşmalı fiyatlar (spesifikasyondaki örnek)
        var abc = _wholesaleCustomers[0].Id;
        await pricing.SetSpecialPriceAsync(abc, VariantId("OB", 100), new SpecialPriceInput(500, null, "2026 yıllık anlaşma"), ct);
        await pricing.SetSpecialPriceAsync(abc, VariantId("BO", 100), new SpecialPriceInput(480, null, "2026 yıllık anlaşma"), ct);
        await pricing.SetSpecialPriceAsync(abc, VariantId("VD", 100), new SpecialPriceInput(530, null, "2026 yıllık anlaşma"), ct);

        // Açılış bakiyeleri
        await cashLedger.PostAsync(_banka, 850_000, CashTransactionCategory.Opening, "Açılış bakiyesi", null, "CashAccount", _banka, ct);
        await cashLedger.PostAsync(_kasa, 25_000, CashTransactionCategory.Opening, "Açılış bakiyesi", null, "CashAccount", _kasa, ct);
        await db.SaveChangesAsync(ct);
    }

    private int VariantId(string code, int size) => _variants.First(v => v.Product.Code == code && v.Size == size).Id;

    private static string Slug(string name) =>
        new(ParfumErp.Application.Features.Assistant.AssistantTools.Normalize(name.Split(' ')[0]).Where(char.IsLetterOrDigit).ToArray());

    // ------------------------------------------------------------------ açılış

    private async Task OpeningPurchasesAsync(DateOnly day, CancellationToken ct)
    {
        var bySupplier = _materialDefs.Values.GroupBy(m => m.Supplier);
        foreach (var group in bySupplier)
        {
            var lines = group.Select(m =>
            {
                var qty = m.Key.StartsWith("ess:") ? 8m : m.ReorderQty * 2;
                return new ReceiveLineInput(null, _materials[m.Key], qty, _materialPrice[m.Key], 20, null, null);
            }).ToList();
            await purchasing.QuickPurchaseAsync(new QuickPurchaseInput(_suppliers[group.Key], _merkez, $"AÇ-{_rng.Next(10000, 99999)}",
                null, "Açılış alımı", lines), ct);
            var receipt = await db.PurchaseReceipts.AsNoTracking().OrderByDescending(r => r.Id).FirstAsync(ct);
            _supplierPayments.Add((day.AddDays(Suppliers.First(s => s.Key == group.Key).Term), _suppliers[group.Key], receipt.GrandTotal, receipt.ReceiptNo));
        }
    }

    private async Task OpeningProductionAsync(DateOnly day, CancellationToken ct)
    {
        foreach (var v in _variants)
        {
            var qty = v.Size switch { 100 => 144, 50 => 108, _ => 96 } + v.Product.Popularity * 6;
            await ProduceAsync(v.Id, qty, day, ct);
        }

        // Mağaza açılış stoğu
        await TransferToStoreAsync(day, force: true, ct);
    }

    // ------------------------------------------------------------------ günlük akış

    private async Task SimulateDayAsync(DateOnly day, CancellationToken ct)
    {
        var dow = day.DayOfWeek;

        // 08:30 bekleyen satın alma teslimleri
        foreach (var p in _pendingPurchases.Where(p => p.ReceiveDay == day).ToList())
        {
            await At(day, 8, 30, "warehouse", () => ReceivePurchaseAsync(p, ct));
            _pendingPurchases.Remove(p);
        }

        // 09:00 üretim planı (Pazar hariç)
        if (dow != DayOfWeek.Sunday)
        {
            await At(day, 9, 0, "production", () => PlanProductionAsync(day, ct));
        }

        // Pazartesi 09:40 mağazaya transfer
        if (dow == DayOfWeek.Monday)
        {
            await At(day, 9, 40, "warehouse", () => TransferToStoreAsync(day, force: false, ct));
        }

        // Perakende satışlar
        var retailCount = dow switch
        {
            DayOfWeek.Saturday => _rng.Next(5, 9),
            DayOfWeek.Sunday => _rng.Next(3, 6),
            _ => _rng.Next(2, 5),
        };
        if (day.Month is 12 || (day.Month == 9 && day.Day >= 15))
        {
            retailCount += 1;
        }

        var times = Enumerable.Range(0, retailCount).Select(_ => (_rng.Next(10, 20), _rng.Next(0, 60))).OrderBy(t => t.Item1 * 60 + t.Item2).ToList();
        foreach (var (h, m) in times)
        {
            await At(day, h, m, "cashier", () => RetailSaleAsync(day, ct));
        }

        // Salı / Cuma yeni toptan sipariş
        if (dow is DayOfWeek.Tuesday or DayOfWeek.Friday || (dow == DayOfWeek.Wednesday && Chance(0.35)))
        {
            await At(day, 11, _rng.Next(0, 59), "accounting", () => NewWholesaleOrderAsync(day, ct));
        }

        // 14:00 sevkiyatlar
        foreach (var s in _pendingShipments.Where(s => s.ShipDay <= day).ToList())
        {
            if (clock.LocalToUtc(day, new TimeOnly(14, 0)) > _realNowUtc)
            {
                break;
            }

            // Önce listeden çıkarılır; sevk olmazsa ShipOrderAsync yeniden planlar (sipariş sessizce askıda kalmasın).
            _pendingShipments.Remove(s);
            await At(day, 14, _rng.Next(0, 50), "warehouse", () => ShipOrderAsync(s, day, ct));
        }

        // 16:30 teslimatlar
        foreach (var d in _pendingDeliveries.Where(d => d.Day == day).ToList())
        {
            await At(day, 16, 30, "warehouse", () => wholesale.ChangeStatusAsync(d.OrderId, new OrderStatusInput(WholesaleOrderStatus.Delivered), ct));
            _pendingDeliveries.Remove(d);
        }

        // 15:00 tahsilatlar
        foreach (var c in _collections.Where(c => c.Day == day).ToList())
        {
            await At(day, 15, _rng.Next(0, 59), "accounting", () => CollectAsync(c, ct));
            _collections.Remove(c);
        }

        // 17:00 perakende iadeler
        foreach (var r in _retailReturns.Where(r => r.Day == day).ToList())
        {
            await At(day, 17, 10, "cashier", () => returns.CreateAsync(new ReturnInput(r.SaleId, [new(r.SaleItemId, 1, ReturnCondition.Resellable)],
                r.Method, ReturnReasons[_rng.Next(ReturnReasons.Length)], null), ct));
            _retailReturns.Remove(r);
        }

        // Çarşamba 10:00 hammadde kontrolü → satın alma siparişi
        if (dow == DayOfWeek.Wednesday)
        {
            await At(day, 10, 0, "warehouse", () => ReplenishMaterialsAsync(day, ct));
        }

        // Tedarikçi ödemeleri
        foreach (var p in _supplierPayments.Where(p => p.Day == day).ToList())
        {
            await At(day, 11, 30, "accounting", () => payments.PaySupplierAsync(new SupplierPaymentInput(p.SupplierId, p.Amount, PaymentMethod.BankTransfer,
                _banka, null, $"{p.ReceiptNo} faturası ödemesi"), ct));
            _supplierPayments.Remove(p);
        }

        // Ay başı giderler
        if (day.Day == 1)
        {
            await At(day, 10, 15, "accounting", () => MonthlyExpensesAsync(day, ct));
        }

        // Ayın 15'i: fire sayımı
        if (day.Day == 15)
        {
            await At(day, 18, 0, "warehouse", () => MonthlyWasteAsync(ct));
        }

        // Cumartesi akşamı kasadan bankaya para yatırma
        if (dow == DayOfWeek.Saturday)
        {
            await At(day, 19, 45, "accounting", async () =>
            {
                var balance = await db.CashAccounts.Where(a => a.Id == _kasa).Select(a => a.Balance).FirstAsync(ct);
                if (balance > 15_000)
                {
                    await cash.TransferAsync(new CashTransferInput(_kasa, _banka, Math.Floor((balance - 10_000) / 1000) * 1000, "Haftalık nakit yatırma"), ct);
                }
            });
        }

        await SpecialEventsAsync(day, ct);
    }

    // ------------------------------------------------------------------ üretim

    private async Task PlanProductionAsync(DateOnly day, CancellationToken ct)
    {
        // Merkez depoda 25 günlük tahmini satıştan az stok kalan en fazla 3 ürünü üret.
        var since = clock.UtcNow.AddDays(-30);
        var sold = await db.StockMovements.AsNoTracking()
            .Where(m => m.ProductVariantId != null && m.CreatedAt >= since &&
                        (m.Type == StockMovementType.RetailSale || m.Type == StockMovementType.WholesaleSale || m.Type == StockMovementType.TransferOut))
            .GroupBy(m => m.ProductVariantId!.Value)
            .Select(g => new { g.Key, Qty = -g.Sum(m => m.Quantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);
        var stockMerkez = await db.StockBalances.AsNoTracking().Where(b => b.WarehouseId == _merkez && b.ProductVariantId != null)
            .ToDictionaryAsync(b => b.ProductVariantId!.Value, b => b.Quantity, ct);

        var candidates = _variants.Select(v =>
            {
                var daily = Math.Max(0.4m, sold.GetValueOrDefault(v.Id) / 30m);
                var stockQty = stockMerkez.GetValueOrDefault(v.Id);
                return (Variant: v, Daily: daily, Stock: stockQty, Cover: stockQty / daily);
            })
            .Where(x => x.Cover < 25)
            .OrderBy(x => x.Cover)
            .Take(3)
            .ToList();

        foreach (var c in candidates)
        {
            var target = c.Daily * 45 - c.Stock;
            var qty = (int)Math.Max(48, Math.Ceiling(target / 12) * 12);
            await ProduceAsync(c.Variant.Id, Math.Min(qty, 600), day, ct);
        }
    }

    private async Task ProduceAsync(int variantId, int qty, DateOnly day, CancellationToken ct)
    {
        var preview = await production.PreviewAsync(new ProductionPreviewRequest(variantId, qty, null, _merkez), ct);
        if (!preview.CanProduce)
        {
            await EmergencyPurchaseAsync(preview.Lines.Where(l => !l.IsSufficient).ToList(), day, ct);
        }

        await production.CreateAsync(new ProductionOrderInput(variantId, qty, null, _merkez, _merkez, day, null, CompleteImmediately: true), ct);
    }

    private async Task EmergencyPurchaseAsync(IReadOnlyList<RequirementLine> shortages, DateOnly day, CancellationToken ct)
    {
        foreach (var group in shortages.GroupBy(l => _materialDefs.Values.First(m => _materials[m.Key] == l.MaterialId).Supplier))
        {
            var lines = group.Select(l =>
            {
                var def = _materialDefs.Values.First(m => _materials[m.Key] == l.MaterialId);
                var qty = Math.Ceiling(l.Shortage + def.ReorderQty);
                return new ReceiveLineInput(null, l.MaterialId, qty, CurrentPrice(def.Key, day), 20, null, null);
            }).ToList();
            var receipt = await purchasing.QuickPurchaseAsync(new QuickPurchaseInput(_suppliers[group.Key], _merkez, $"FT{_rng.Next(100000, 999999)}",
                null, "Acil alım (üretim ihtiyacı)", lines), ct);
            _supplierPayments.Add((day.AddDays(Suppliers.First(s => s.Key == group.Key).Term), _suppliers[group.Key], receipt.GrandTotal, receipt.ReceiptNo));
        }
    }

    /// <summary>Tedarikçi fiyatları ayda ~%1,5 artar (enflasyon) → maliyet geçmişi oluşur.</summary>
    private decimal CurrentPrice(string key, DateOnly day)
    {
        var months = (day.DayNumber - _today.AddDays(-SimulationDays).DayNumber) / 30m;
        return Money.RoundCost(_materialPrice[key] * (1 + 0.015m * months));
    }

    private async Task ReplenishMaterialsAsync(DateOnly day, CancellationToken ct)
    {
        var stockRows = await db.StockBalances.AsNoTracking().Where(b => b.MaterialId != null)
            .GroupBy(b => b.MaterialId!.Value).Select(g => new { g.Key, Qty = g.Sum(b => b.Quantity) })
            .ToDictionaryAsync(x => x.Key, x => x.Qty, ct);
        var onOrder = _pendingPurchases.Select(p => p.OrderId).ToHashSet();
        var openMaterialIds = await db.PurchaseOrderItems.AsNoTracking().Where(i => onOrder.Contains(i.PurchaseOrderId)).Select(i => i.MaterialId)
            .ToListAsync(ct);

        var needed = _materialDefs.Values
            .Where(m => stockRows.GetValueOrDefault(_materials[m.Key]) < m.MinStock * 2.2m && !openMaterialIds.Contains(_materials[m.Key]))
            .ToList();

        foreach (var group in needed.GroupBy(m => m.Supplier))
        {
            var order = await purchasing.CreateOrderAsync(new PurchaseOrderInput(_suppliers[group.Key], _merkez, day.AddDays(3), null, true,
                group.Select(m => new PurchaseLineInput(_materials[m.Key], m.ReorderQty, CurrentPrice(m.Key, day), 20)).ToList()), ct);
            _pendingPurchases.Add(new PendingPurchase(day.AddDays(_rng.Next(2, 5)), order.Id, Chance(0.15)));
        }
    }

    private async Task ReceivePurchaseAsync(PendingPurchase pending, CancellationToken ct)
    {
        var order = await purchasing.GetOrderAsync(pending.OrderId, ct);
        var day = clock.Today;
        var lines = order.Items.Select((i, index) =>
        {
            // Kısmi teslimatta ilk satırın yarısı sonra gelir.
            var qty = pending.Partial && index == 0 ? Math.Floor(i.RemainingQuantity / 2) : i.RemainingQuantity;
            var def = _materialDefs.Values.First(m => _materials[m.Key] == i.MaterialId);
            return new ReceiveLineInput(i.Id, null, qty, null, null, $"L{day:yyMMdd}-{i.MaterialId:D3}",
                def.ShelfLifeDays is { } shelf ? day.AddDays(shelf - _rng.Next(0, 60)) : null);
        }).Where(l => l.Quantity > 0).ToList();

        var receipt = await purchasing.ReceiveAsync(pending.OrderId, new ReceiveInput($"FT{_rng.Next(100000, 999999)}", null, null, lines), ct);
        var supplier = Suppliers.First(s => _suppliers[s.Key] == order.SupplierId);
        _supplierPayments.Add((day.AddDays(supplier.Term), order.SupplierId, receipt.GrandTotal, receipt.ReceiptNo));

        if (pending.Partial)
        {
            _pendingPurchases.Add(new PendingPurchase(day.AddDays(4), pending.OrderId, false));
        }
    }

    // ------------------------------------------------------------------ perakende

    private async Task TransferToStoreAsync(DateOnly day, bool force, CancellationToken ct)
    {
        var storeStock = await db.StockBalances.AsNoTracking().Where(b => b.WarehouseId == _magaza && b.ProductVariantId != null)
            .ToDictionaryAsync(b => b.ProductVariantId!.Value, b => b.Quantity, ct);
        var mainStock = await db.StockBalances.AsNoTracking().Where(b => b.WarehouseId == _merkez && b.ProductVariantId != null)
            .ToDictionaryAsync(b => b.ProductVariantId!.Value, b => b.Quantity, ct);

        var lines = new List<StockDocumentLineInput>();
        foreach (var v in _variants)
        {
            var target = v.Product.Popularity * (v.Size == 100 ? 2 : v.Size == 50 ? 1.5m : 1) + 4;
            var current = storeStock.GetValueOrDefault(v.Id);
            var need = Math.Ceiling(target - current);
            var available = mainStock.GetValueOrDefault(v.Id);
            if ((force || current < target * 0.6m) && need > 0 && available > need + 10)
            {
                lines.Add(new StockDocumentLineInput(v.Id, null, need, null, null, null, null));
            }
        }

        if (lines.Count > 0)
        {
            await stock.CreateDocumentAsync(new StockDocumentInput(StockDocumentType.Transfer, _merkez, _magaza, null, "Mağaza haftalık ikmal", null, lines), ct);
        }
    }

    private async Task RetailSaleAsync(DateOnly day, CancellationToken ct)
    {
        var itemCount = Chance(0.72) ? 1 : Chance(0.8) ? 2 : 3;
        var lines = new List<PosLineInput>();
        for (var i = 0; i < itemCount; i++)
        {
            var product = Pick(Products, p => p.Popularity + (day.Month == 9 && p.Code == "BO" ? 6 : 0) + (day.Month is 6 or 7 or 8 && p.Family is FragranceFamily.Citrus or FragranceFamily.Aquatic ? 4 : 0));
            var sizes = _variants.Where(v => v.Product == product).ToList();
            var variant = Pick(sizes, v => v.Size switch { 100 => 55, 50 => 35, _ => 12 });
            if (lines.Any(l => l.ProductVariantId == variant.Id))
            {
                continue;
            }

            var onHand = await inventory.GetOnHandAsync(StockItemRef.Variant(variant.Id), _magaza, ct);
            if (onHand < 1)
            {
                continue;
            }

            lines.Add(new PosLineInput(variant.Id, 1, null, Chance(0.08) ? 10 : 0));
        }

        if (lines.Count == 0)
        {
            return;
        }

        // Ara sıra 30 ml hediye tester
        if (lines.Count >= 2 && Chance(0.25))
        {
            var gift = _variants.FirstOrDefault(v => v.Size == 30 && v.Product.Code == "WM");
            if (gift is not null && await inventory.GetOnHandAsync(StockItemRef.Variant(gift.Id), _magaza, ct) > 2)
            {
                lines.Add(new PosLineInput(gift.Id, 1, null, 0, IsGift: true));
            }
        }

        var customer = Chance(0.4) ? Pick(_retailCustomers, c => c.Def.Weight) : default;
        var cartDiscount = lines.Count >= 3 && Chance(0.5) ? 5m : 0m;
        var retailPrices = _variants.ToDictionary(v => v.Id, v => v.Retail);
        var total = DocumentCalculator.Calculate(lines.Select(l => new LineInput(l.Quantity, retailPrices[l.ProductVariantId],
            l.IsGift ? 100 : l.DiscountPercent, 20)).ToList(), true, 0, cartDiscount).GrandTotal;

        var roll = _rng.NextDouble();
        List<PosPaymentInput> paymentInputs;
        PaymentMethod mainMethod;
        if (customer.Id != 0 && customer.Def.Term > 0 && Chance(0.3))
        {
            paymentInputs = [new(PaymentMethod.OnAccount, total)];
            mainMethod = PaymentMethod.OnAccount;
            _collections.Add(new ScheduledCollection(day.AddDays(customer.Def.PayDelay), customer.Id, 0, 1));
        }
        else if (roll < 0.62)
        {
            paymentInputs = [new(PaymentMethod.Card, total, CardConfirmed: true)];
            mainMethod = PaymentMethod.Card;
        }
        else if (roll < 0.94)
        {
            var tendered = Math.Ceiling(total / 50) * 50 + (Chance(0.3) ? 50 : 0);
            paymentInputs = [new(PaymentMethod.Cash, tendered)];
            mainMethod = PaymentMethod.Cash;
        }
        else if (roll < 0.97)
        {
            var cashPart = Math.Round(total / 3, 0);
            paymentInputs = [new(PaymentMethod.Cash, cashPart), new(PaymentMethod.Card, total - cashPart, CardConfirmed: true)];
            mainMethod = PaymentMethod.Card;
        }
        else
        {
            paymentInputs = [new(PaymentMethod.BankTransfer, total)];
            mainMethod = PaymentMethod.BankTransfer;
        }

        var result = await pos.CreateSaleAsync(new PosSaleInput(_magaza, customer.Id == 0 ? null : customer.Id, lines, paymentInputs, 0, cartDiscount), ct);

        if (mainMethod == PaymentMethod.OnAccount)
        {
            var last = _collections[^1];
            _collections[^1] = last with { SaleId = result.Sale.Id };
        }
        else if (Chance(0.018))
        {
            var item = result.Sale.Items.First(i => !i.IsGift);
            _retailReturns.Add((day.AddDays(_rng.Next(1, 5)), result.Sale.Id, item.Id, mainMethod));
        }
    }

    // ------------------------------------------------------------------ toptan

    private async Task NewWholesaleOrderAsync(DateOnly day, CancellationToken ct)
    {
        var customer = Pick(_wholesaleCustomers, c => c.Def.Weight);
        var lineCount = _rng.Next(2, 6);
        var chosen = new HashSet<int>();
        var lines = new List<WholesaleLineInput>();
        for (var i = 0; i < lineCount; i++)
        {
            var product = Pick(Products, p => p.Popularity + (p.Code is "OB" or "BO" or "VD" ? 4 : 0));
            var variant = Pick(_variants.Where(v => v.Product == product).ToList(), v => v.Size switch { 100 => 60, 50 => 35, _ => 5 });
            if (!chosen.Add(variant.Id))
            {
                continue;
            }

            var cases = Pick(new[] { 1, 2, 3, 4, 6 }, c => c switch { 1 => 35, 2 => 30, 3 => 18, 4 => 12, _ => 5 });
            lines.Add(new WholesaleLineInput(variant.Id, null, cases, 0, null, 0));
        }

        if (Chance(0.2))
        {
            // Mağaza testerı hediyesi
            var tester = _variants.First(v => v.Product.Code == "OB" && v.Size == 50);
            if (chosen.Add(tester.Id))
            {
                lines.Add(new WholesaleLineInput(tester.Id, 2, null, null, null, 0, IsGift: true));
            }
        }

        var isRecent = _today.DayNumber - day.DayNumber <= 3;
        var order = await wholesale.CreateAsync(new WholesaleOrderInput(customer.Id, _merkez, null, day.AddDays(_rng.Next(3, 8)), null, null,
            Carriers[_rng.Next(Carriers.Length)], null, lines, Confirm: !(isRecent && Chance(0.4))), ct);

        // Nova bazen %30 peşinat öder
        if (customer.Def.PayDelay < 0 && Chance(0.4) && order.Status == WholesaleOrderStatus.Confirmed)
        {
            await payments.CollectAsync(new CollectionInput(customer.Id, Math.Round(order.GrandTotal * 0.3m, 0), PaymentMethod.BankTransfer, _banka, null,
                $"{order.OrderNo} peşinatı", order.Id, null), ct);
        }

        if (order.Status == WholesaleOrderStatus.Confirmed)
        {
            _pendingShipments.Add(new PendingShipment(day.AddDays(_rng.Next(1, 5)), order.Id, Chance(0.12)));
            if (Chance(0.6))
            {
                await wholesale.ChangeStatusAsync(order.Id, new OrderStatusInput(WholesaleOrderStatus.Preparing), ct);
            }
        }
    }

    private async Task ShipOrderAsync(PendingShipment pending, DateOnly day, CancellationToken ct)
    {
        var order = await wholesale.GetAsync(pending.OrderId, ct);
        if (!order.CanShip)
        {
            return;
        }

        // Kısmi sevk planı: son kalem sonraki hafta gider.
        var splitLast = pending.Partial && order.Items.Count > 1;
        var toShip = (splitLast ? order.Items.Take(order.Items.Count - 1) : order.Items).Where(i => i.RemainingQuantity > 0).ToList();

        // Stok yetmeyen kalemler için acil üretim; üretim yapılamazsa eldeki stokla devam edilir.
        foreach (var item in toShip)
        {
            var available = await inventory.GetOnHandAsync(StockItemRef.Variant(item.ProductVariantId), order.WarehouseId, ct);
            if (available < item.RemainingQuantity)
            {
                try
                {
                    await ProduceAsync(item.ProductVariantId, (int)(Math.Ceiling((item.RemainingQuantity - available + 24) / 12) * 12), day, ct);
                }
                catch (BusinessRuleException ex)
                {
                    db.ChangeTracker.Clear();
                    logger.LogDebug("Sevkiyat için acil üretim yapılamadı ({Order}): {Message}", order.OrderNo, ex.Message);
                }
            }
        }

        var lines = splitLast ? toShip.Select(i => new ShipLineInput(i.Id, i.RemainingQuantity)).ToList() : null;
        try
        {
            order = await wholesale.ShipAsync(order.Id, new ShipInput(lines, order.ShippingCompany ?? Carriers[0], null, true), ct);
        }
        catch (BusinessRuleException ex)
        {
            db.ChangeTracker.Clear();
            if (pending.Attempt < 4)
            {
                // Depo, üretim/alım tamamlanınca tekrar dener.
                _pendingShipments.Add(pending with { ShipDay = day.AddDays(2), Attempt = pending.Attempt + 1 });
                logger.LogDebug("Sevkiyat ertelendi ({Order}): {Message}", order.OrderNo, ex.Message);
                return;
            }

            // Son deneme: eldeki stok kadar kısmi sevk; kalanı sonraki haftaya.
            var available = new List<ShipLineInput>();
            foreach (var item in toShip)
            {
                var onHand = await inventory.GetOnHandAsync(StockItemRef.Variant(item.ProductVariantId), order.WarehouseId, ct);
                var qty = Math.Min(item.RemainingQuantity, Math.Floor(onHand));
                if (qty > 0)
                {
                    available.Add(new ShipLineInput(item.Id, qty));
                }
            }

            if (available.Count == 0)
            {
                _pendingShipments.Add(new PendingShipment(day.AddDays(5), order.Id, false));
                return;
            }

            order = await wholesale.ShipAsync(order.Id, new ShipInput(available, order.ShippingCompany ?? Carriers[0], null, true), ct);
        }
        var shipment = order.Shipments[^1];
        ScheduleCollection(order.CustomerId, shipment.SaleId, shipment.DueDate ?? day.AddDays(30));

        if (order.Status == WholesaleOrderStatus.Shipped)
        {
            _pendingDeliveries.Add((day.AddDays(_rng.Next(1, 4)), order.Id));
        }
        else
        {
            _pendingShipments.Add(new PendingShipment(day.AddDays(_rng.Next(4, 8)), order.Id, false));
        }
    }

    private void ScheduleCollection(int customerId, int saleId, DateOnly due)
    {
        var def = _wholesaleCustomers.First(c => c.Id == customerId).Def;
        var jitter = _rng.Next(-2, 4);
        if (def.PaysPartially)
        {
            _collections.Add(new ScheduledCollection(due.AddDays(def.PayDelay + jitter), customerId, saleId, 0.6m));
            _collections.Add(new ScheduledCollection(due.AddDays(def.PayDelay + jitter + 20), customerId, saleId, 1));
        }
        else
        {
            _collections.Add(new ScheduledCollection(due.AddDays(def.PayDelay + jitter), customerId, saleId, 1));
        }
    }

    private async Task CollectAsync(ScheduledCollection c, CancellationToken ct)
    {
        if (c.SaleId == 0)
        {
            return;
        }

        var sale = await db.Sales.AsNoTracking().Where(s => s.Id == c.SaleId).Select(s => new { s.GrandTotal, s.PaidAmount, s.SaleNo }).FirstAsync(ct);
        var remaining = sale.GrandTotal - sale.PaidAmount;
        if (remaining <= 0)
        {
            return;
        }

        var amount = c.Fraction >= 1 ? remaining : Math.Round(sale.GrandTotal * c.Fraction, 0);
        amount = Math.Min(amount, remaining);
        var method = Chance(0.85) ? PaymentMethod.BankTransfer : Chance(0.5) ? PaymentMethod.Check : PaymentMethod.Cash;
        await payments.CollectAsync(new CollectionInput(c.CustomerId, amount, method, method == PaymentMethod.Cash ? _kasa : _banka, null,
            $"{sale.SaleNo} ödemesi", null, [new AllocationInput(c.SaleId, amount)]), ct);
    }

    // ------------------------------------------------------------------ giderler, fire, özel olaylar

    private async Task MonthlyExpensesAsync(DateOnly day, CancellationToken ct)
    {
        (string Category, decimal Amount, string Description)[] items =
        [
            ("Kira", 42_500, "Atölye ve depo kirası"),
            ("Kira", 38_000, "Nişantaşı mağaza kirası"),
            ("Personel", 186_000, "Personel maaşları"),
            ("Elektrik / Su / Doğalgaz", 7_800 + _rng.Next(0, 2500), "Atölye faturaları"),
            ("Kargo / Lojistik", 11_000 + _rng.Next(0, 6000), "Aylık kargo mutabakatı"),
            ("Reklam / Pazarlama", 18_000, "Sosyal medya reklamları"),
            ("Banka / POS komisyonu", 3_200 + _rng.Next(0, 1500), "POS komisyonları"),
        ];
        foreach (var (category, amount, description) in items)
        {
            await cash.AddEntryAsync(new CashEntryInput(_banka, false, amount, category,
                $"{description} — {day.AddDays(-1).ToString("MMMM yyyy", Labels.Tr)}", null), ct);
        }

        await cash.AddEntryAsync(new CashEntryInput(_kasa, false, 1_250 + _rng.Next(0, 800), "Ofis / Sarf", "Mağaza sarf malzemeleri", null), ct);
    }

    private async Task MonthlyWasteAsync(CancellationToken ct)
    {
        var bottle = _materials["bottle100"];
        var bottleStock = await inventory.GetOnHandAsync(StockItemRef.Material(bottle), _merkez, ct);
        if (bottleStock > 20)
        {
            await stock.CreateDocumentAsync(new StockDocumentInput(StockDocumentType.Waste, _merkez, null, null, "Kırık şişe (sayım)", null,
                [new(null, bottle, _rng.Next(3, 10), null, null, null, null)]), ct);
        }

        var tester = _variants.First(v => v.Product.Code == "VD" && v.Size == 50);
        if (await inventory.GetOnHandAsync(StockItemRef.Variant(tester.Id), _magaza, ct) > 3)
        {
            await stock.CreateDocumentAsync(new StockDocumentInput(StockDocumentType.Waste, _magaza, null, null, "Mağaza testerı (açılmış ürün)", null,
                [new(tester.Id, null, 1, null, null, null, null)]), ct);
        }
    }

    private async Task SpecialEventsAsync(DateOnly day, CancellationToken ct)
    {
        var daysAgo = _today.DayNumber - day.DayNumber;

        switch (daysAgo)
        {
            case 120:
                // Kısa miatlı esans lotu (SKT'si demo sonunda geçmiş olacak) — FEFO bunu ilk kullanır ama tamamı bitmez.
                await At(day, 10, 30, "warehouse", async () =>
                {
                    var receipt = await purchasing.QuickPurchaseAsync(new QuickPurchaseInput(_suppliers["essence2"], _merkez, "FT-KISAMIAT",
                        null, "Kampanyalı alım (kısa miat)",
                        [new(null, _materials["ess:IP"], 3.5m, CurrentPrice("ess:IP", day) * 0.7m, 20, "GRS-IRIS-24", _today.AddDays(-9))]), ct);
                    _supplierPayments.Add((day.AddDays(45), _suppliers["essence2"], receipt.GrandTotal, receipt.ReceiptNo));
                });
                break;
            case 95:
                // Ege Kozmetik'e numune
                await At(day, 12, 0, "warehouse", () => stock.CreateDocumentAsync(new StockDocumentInput(StockDocumentType.Sample, _merkez, null,
                    _wholesaleCustomers[2].Id, "Yeni sezon numuneleri", "Mağaza testerları için",
                    [new(VariantId("AN", 30), null, 6, null, null, null, null), new(VariantId("RG", 30), null, 6, null, null, null, null)]), ct));
                break;
            case 60:
                // Fiyat artışı (denetim kaydında alan bazında görünür)
                await AtAudited(day, 9, 15, "admin", () => ChangeRetailPriceAsync("OB", 100, 799, ct));
                break;
            case 45:
                // Hasarlı toptan iade (cari alacak)
                await At(day, 13, 0, "accounting", async () =>
                {
                    var sale = await db.Sales.AsNoTracking().Include(s => s.Items)
                        .Where(s => s.CustomerId == _wholesaleCustomers[2].Id && s.Channel == SaleChannel.Wholesale)
                        .OrderByDescending(s => s.SaleDate).FirstOrDefaultAsync(ct);
                    if (sale is not null)
                    {
                        var item = sale.Items.OrderByDescending(i => i.Quantity).First();
                        await returns.CreateAsync(new ReturnInput(sale.Id, [new(item.Id, 6, ReturnCondition.Damaged)], PaymentMethod.OnAccount,
                            "Kargoda kırılan şişeler", "Kargo firmasına tutanak tutuldu"), ct);
                    }
                });
                break;
            case 30:
                await AtAudited(day, 9, 20, "admin", () => ChangeRetailPriceAsync("BO", 100, 1350, ct));
                break;
            case 27:
                // ABC Kozmetik: vadesi 3 gün sonra dolacak ~15.000 TL'lik sevkiyat (dashboard "yaklaşan vade" örneği)
                await At(day, 11, 45, "accounting", async () =>
                {
                    var order = await wholesale.CreateAsync(new WholesaleOrderInput(_wholesaleCustomers[0].Id, _merkez, null, day.AddDays(2), 30, null,
                        "Aras Kargo", "Kampanya siparişi",
                        [new(VariantId("OB", 100), 24, null, null, null, 0), new(VariantId("CB", 50), 2, null, null, null, 0, IsGift: true)],
                        Confirm: true, ShipNow: true), ct);
                    _pendingDeliveries.Add((day.AddDays(2), order.Id));
                });
                break;
            case 8:
                // Kısa miatlı yeni esans lotu (SKT uyarısı örneği)
                await At(day, 10, 40, "warehouse", async () =>
                {
                    var receipt = await purchasing.QuickPurchaseAsync(new QuickPurchaseInput(_suppliers["essence"], _merkez, "FT-YAKINMIAT",
                        null, "Tedarikçi stok eritme — kısa miat",
                        [new(null, _materials["ess:CF"], 2m, CurrentPrice("ess:CF", day) * 0.8m, 20, "ANE-CF-0925", _today.AddDays(24))]), ct);
                    _supplierPayments.Add((day.AddDays(30), _suppliers["essence"], receipt.GrandTotal, receipt.ReceiptNo));
                });
                break;
        }
    }

    /// <summary>Denetim kaydı alan bazında da yazılsın diye bastırma kapsamı dışında çalıştırır.</summary>
    private async Task AtAudited(DateOnly day, int hour, int minute, string user, Func<Task> action)
    {
        var utc = clock.LocalToUtc(day, new TimeOnly(hour, minute));
        if (utc > _realNowUtc)
        {
            return;
        }

        using (AuditScope.Allow())
        using (time.Freeze(utc))
        using (CurrentUser.Impersonate(_users[user], DisplayName(user), Permissions.All.Select(p => p.Code)))
        {
            await action();
        }

        db.ChangeTracker.Clear();
    }

    private async Task ChangeRetailPriceAsync(string code, int size, decimal newPrice, CancellationToken ct)
    {
        var productId = _variants.First(v => v.Product.Code == code).ProductId;
        var p = await catalog.GetProductAsync(productId, ct);
        var input = new ProductInput(p.Name, p.BrandId, p.CategoryId, p.Gender, p.FragranceFamily, p.Description, p.TopNotes, p.HeartNotes, p.BaseNotes,
            p.ImageUrl, p.IsActive, p.Variants.Select(v => new VariantInput(v.Id, v.Name, v.Sku, v.Barcode, v.VolumeMl,
                v.VolumeMl == size ? newPrice : v.RetailPrice, v.WholesalePrice, v.MinWholesaleQuantity, null, v.VatRate, v.MinStock, v.CaseSize,
                v.IsSample, v.IsActive)).ToList());
        await catalog.UpdateProductAsync(productId, input, ct);
        var index = _variants.FindIndex(v => v.Product.Code == code && v.Size == size);
        _variants[index] = _variants[index] with { Retail = newPrice };
    }

    private async Task FinalTouchesAsync(CancellationToken ct)
    {
        var day = _today;

        // Açık üretim emirleri: biri planlı (yeterli malzeme), biri hammadde eksik uyarılı, biri üretimde
        await At(day.AddDays(-1), 16, 0, "production", async () =>
        {
            await production.CreateAsync(new ProductionOrderInput(VariantId("VD", 100), 120, null, _merkez, _merkez, day.AddDays(1),
                "Kış sezonu hazırlığı"), ct);
            await production.CreateAsync(new ProductionOrderInput(VariantId("IP", 100), 300, null, _merkez, _merkez, day.AddDays(3),
                "Bayi kampanyası için (hammadde teyidi gerekli)"), ct);
            var inProgress = await production.CreateAsync(new ProductionOrderInput(VariantId("SW", 50), 96, null, _merkez, _merkez, day,
                "Dinlendirme aşamasında"), ct);
            await production.StartAsync(inProgress.Id, ct);
            var cancelled = await production.CreateAsync(new ProductionOrderInput(VariantId("LF", 50), 48, null, _merkez, _merkez, day.AddDays(5), null), ct);
            await production.CancelAsync(cancelled.Id, new CancelInput("Talep düştü, plan ertelendi"), ct);
        });

        // Onay bekleyen taslak sipariş
        await At(day.AddDays(-1), 17, 30, "accounting", () => wholesale.CreateAsync(new WholesaleOrderInput(_wholesaleCustomers[3].Id, _merkez, null,
            day.AddDays(6), null, null, "Yurtiçi Kargo", "Müşteri telefonla iletti, fiyat teyidi bekleniyor",
            [new(VariantId("RG", 100), null, 2, 0, null, 0), new(VariantId("JS", 50), null, 1, 0, null, 0)], Confirm: false), ct));

        // Bir kritik ambalaj: 50 ml kutu stoğunu fire ile minimum altına düşür (hasarlı parti)
        await At(day.AddDays(-2), 18, 30, "warehouse", async () =>
        {
            var box = _materials["box50"];
            var qty = await inventory.GetOnHandAsync(StockItemRef.Material(box), _merkez, ct);
            var min = _materialDefs["box50"].MinStock;
            if (qty > min * 0.7m)
            {
                await stock.CreateDocumentAsync(new StockDocumentInput(StockDocumentType.Waste, _merkez, null, null, "Nem hasarı (depo)",
                    "Rutubetten deforme olan koliler ayrıldı", [new(null, box, Math.Floor(qty - min * 0.6m), null, null, null, null)]), ct);
            }
        });

        logger.LogInformation("Demo verisi: {Products} ürün, {Variants} SKU, {Sales} satış, {Orders} toptan sipariş, {Batches} üretim partisi.",
            Products.Length, _variants.Count, await db.Sales.CountAsync(ct), await db.WholesaleOrders.CountAsync(ct),
            await db.ProductionBatches.CountAsync(ct));
    }
}
