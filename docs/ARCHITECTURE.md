# Mimari

## Genel bakış

```
Tarayıcı (React SPA)
   │  https://…/            → statik dosyalar (nginx / Vite)
   │  https://…/api/*       → ASP.NET Core API (aynı origin: yenileme çerezi httpOnly + SameSite=Strict çalışır)
   │  https://…/uploads/*   → yüklenen ürün görselleri
   ▼
ParfumErp.Api ──► ParfumErp.Application ──► ParfumErp.Domain
      │                    │ IAppDbContext
      └──────────► ParfumErp.Infrastructure (EF Core → SQL Server 2022)
```

Katmanlar tek yönlü bağımlıdır: **Domain** hiçbir şeye bağlı değildir; **Application** yalnız Domain'e ve `IAppDbContext` gibi
soyutlamalara bağlıdır; **Infrastructure** bu soyutlamaları uygular; **Api** her şeyi birleştirir.

## Backend

### Domain (`src/ParfumErp.Domain`)
- Varlıklar: Catalog (ürün, varyant, barkod, marka, kategori), Materials, Recipes (versiyonlu), Production (emir, parti, tüketim),
  Inventory (depo, bakiye, lot, hareket, stok belgesi), Sales (satış, kalem, kalem-lot, ödeme, iade), Wholesale (sipariş, sevkiyat),
  Purchasing, Parties (müşteri, tedarikçi, cari hesap/hareket), Finance (kasa/banka, tahsilat/ödeme, dağıtım), Identity, Platform (ayar, denetim).
- **Saf hesaplar** (`Calculations/`): `DocumentCalculator` (tek doğruluk kaynağı: POS, toptan, iade aynı kuralı kullanır),
  `TierPricing`, `CaseMath`, `Ean13`, `MarginMath`, `UnitConverter`, `StockForecast`, `Money` (kuruşa yuvarlama, .5 sıfırdan uzağa).
- İş kuralı ihlali `BusinessRuleException(code)`; stok yetmezliği `InsufficientStockException` (eksik kalem listesiyle).

### Application (`src/ParfumErp.Application/Features/*`)
Her modül bir servis + modeller (DTO / input) + FluentValidation doğrulayıcılarından oluşur. Öne çıkan yapı taşları:

| Bileşen | Görev |
|---|---|
| `InventoryEngine` | Tüm stok giriş/çıkışı: lot oluşturma, **FEFO** düşüm (SKT'si geçmiş lot satış/üretimde kullanılmaz), ağırlıklı ortalama maliyet, değiştirilemez hareket defteri (önceki → sonraki), eksi stok engeli |
| `SaleComposer` | POS satışı ve toptan sevkiyat için ortak belge oluşturma: fiyat → iskonto → KDV → FEFO düşüm → satır maliyeti (düşülen lotların gerçek maliyeti) → brüt kâr |
| `PricingService` | Perakende fiyat (müşterinin perakende listesi / etiket fiyatı) ve toptan teklif (özel fiyat > kademe > ürün kartı) |
| `ProductionService` | İhtiyaç önizleme (birim dönüşümüyle), emir, tamamla (hammadde FEFO tüketimi → parti → mamul lotu, gerçek maliyet) |
| `AccountLedger` / `ReceivableAllocator` | Cari hareket + bakiye; tahsilatların vadeye göre FIFO veya seçili belgelere dağıtımı, avans/iade alacağı mahsubu |
| `CashLedger` | Kasa/banka hareketleri; nakit kasa eksiye düşmez; düzeltme ters kayıtla |
| `ReportService` | 13 rapor → ortak `ReportTable` (ekran, Excel, PDF aynı veriden); maliyet yetkisi yoksa maliyet kolonları ve maliyet grafikleri çıkarılır |
| `AlertService` | Gerçek veriden uyarılar: kritik stok, SKT, gecikmiş sipariş, vadesi geçen alacak, satış trendi |
| `AssistantService` | Türkçe niyet eşleme + `AssistantTools` (veritabanı sorguları); isteğe bağlı Claude modeli yalnız bu araçların verisiyle cevap üretir |

**İşlem bütünlüğü:** yazma işlemleri `db.ExecuteInTransactionAsync(...)` içinde çalışır. Stok bakiyesi, lot ve kasa satırları
`RowVersion` ile iyimser eşzamanlılık denetiminden geçer; çakışmada işlem yeniden denenir. Aynı anda 14 kasanın aynı ürünü satması
entegrasyon testinde doğrulanır (stok eksiye düşmez, belge numaraları çakışmaz).

**Belge numaraları** (`PS-2026-00001`, `PRF-2026-00001`…): `DocumentNumberService`, sayaç tablosunu aynı işlem içinde
`MERGE … WITH (HOLDLOCK)` ile artırır — işlem geri alınırsa numara da geri alınır, boşluk oluşmaz.

**Zaman:** `BusinessClock` işletme saat dilimini (Europe/Istanbul) uygular; "bugün", "bu ay" gibi dönemler buna göre hesaplanır.
`AppTimeProvider` testlerde ve demo simülasyonunda zamanı dondurabilir.

### Infrastructure
- `AppDbContext` + Fluent yapılandırmalar, migration'lar; sorgu bölme (`SplitQuery`), SQL bağlantı yeniden denemesi.
- Kesiciler: `EntityStampInterceptor` (oluşturan/değiştiren/zaman, yumuşak silme), `AuditLogInterceptor` (her değişikliği
  Türkçe açıklama + alan bazında eski/yeni değerle denetim kaydına yazar).
- `ReportExporter`: ClosedXML (Excel) ve MigraDoc (PDF, DejaVu Sans ile Türkçe karakter).
- Demo entegrasyon sağlayıcıları (fatura, e-posta, kargo, ödeme) — çağrıları yalnız kaydeder.
- `LocalFileStorage`: görsel yükleme (imza doğrulaması, 5 MB, yalnız PNG/JPG/WEBP).

### Api
- Controller'lar ince: doğrulama + servis çağrısı. Her uç `HasPermission(...)` ile korunur; varsayılan politika kimlik doğrulaması ister.
- `GlobalExceptionHandler`: iş kuralı → 400/409 + Türkçe mesaj + `code`; doğrulama → 400 + alan bazında `errors`;
  beklenmeyen hata → 500 + genel mesaj ("İşlem sırasında bir hata oluştu. Lütfen tekrar deneyin."), ayrıntı yalnız log'da.
- `PasswordChangeGateMiddleware`: şifre değiştirmesi gereken kullanıcı yalnız şifre değiştirme ucuna erişebilir.
- `Seeding/DatabaseInitializer`: migration + kurulum verisi (roller, kullanıcılar, ayarlar, depolar, kasalar, fiyat listeleri) +
  boşsa `DemoDataSeeder` (182 günlük simülasyon; her adım gerçek servislerden, ilgili rolün kimliğiyle ve o günün saatiyle geçer).

## Frontend

| Konu | Uygulama |
|---|---|
| Yönlendirme | React Router (`createBrowserRouter`), sayfalar `lazy` yüklenir; `RequireAuth` + `RequirePermission` korumaları |
| Veri | TanStack Query; `services/index.ts` tüm uçları tipli fonksiyonlarla sarar; yazma sonrası `invalidateBusinessData()` ilgili tüm listeleri tazeler |
| Kimlik | Erişim anahtarı yalnız bellekte; 401'de sessiz yenileme (sekme içinde tek uçuş), süresinden 1 dk önce otomatik yenileme |
| Listeler | Sayfa/arama/sıralama/filtre URL'de (`useListParams`) — geri dönünce liste aynı yerde, bağlantı paylaşılabilir |
| Tablolar | `DataTable`: md+ tablo, mobilde kart; sunucu tarafı sayfalama/sıralama; yükleniyor/boş/hata durumları |
| Formlar | React Hook Form + Zod (Türkçe mesajlar); sunucunun alan hataları forma yazılır |
| Tasarım | Tailwind 4 + shadcn/ui (radix); renkler token'larla (açık/koyu tema); kömür/beyaz/yumuşak gri, altın yalnız vurgu |
| Grafikler | Recharts + doğrulanmış renk paleti (`chart-kit.tsx`); tek eksen, lejant ve ipucu |

Ayrıntılı kalıplar: [FRONTEND_CONVENTIONS.md](FRONTEND_CONVENTIONS.md).

## Dağıtım

**Windows masaüstü (önerilen, tek tuş):** `desktop/ParfumErp.Desktop` — WinForms + WebView2 kabuğu. Web API projesini referans alır ve `ErpHost.Build(...)` ile aynı sunucuyu kendi sürecinde, yalnız 127.0.0.1 üzerinde çalıştırır; ön yüz derlemesi exe içindeki `wwwroot`'tan sunulur. Veritabanı SQL Server Express LocalDB, ayarlar ve veriler `%LOCALAPPDATA%\ParfumERP` altındadır. Ayrıntı: [DECISIONS.md → K-13](DECISIONS.md).

**Sunucu / çok kullanıcılı (Docker):**

`docker-compose.yml`:
- `db`: SQL Server 2022 (Express varsayılan), kalıcı birim, sağlık kontrolü.
- `api` (profil `full`): çok aşamalı .NET 10 imajı, kök olmayan kullanıcı, `/health` kontrolü, görseller kalıcı birimde.
- `web` (profil `full`): Vite derlemesi + nginx; `/api` ve `/uploads` API'ye vekil, SPA geri dönüşü, güvenlik başlıkları.

TLS'i önde bir ters vekil (ör. Caddy, Traefik, bulut yük dengeleyici) sonlandırmalıdır; API `X-Forwarded-Proto` başlığını dikkate alır
(yenileme çerezi bu durumda `Secure` işaretlenir).
