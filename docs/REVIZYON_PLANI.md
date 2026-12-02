# Altaylı Parfüme — Revizyon Planı

**Aşama 1: Mevcut sistem analizi ve revizyon planı**
Tarih: 30.11.2026 · Temel sürüm: ParfumERP v1.0.4 S`1db8f27`)

| Aşama | Durum | Commit |
|---|---|---|
| 1 · Analiz ve plan | ✅ Onaylandı | — |
| 2a · Güvenlik ağı Syedekleme) | ✅ Tamamlandı S[rapor]S#aşama-2a-raporu)) | `38cf46f` |
| 2 · Altaylı marka / arayüz, menü sadeleştirme | ✅ Tamamlandı | `cf11b9f` |
| 3 · Kolay POS Sreferans fiyat, fiyat denetimi, iptal, harfli barkod) | ✅ Tamamlandı | `acd3b8c` |
| 4 · İki satıcının finansal ayrımı + mobil aracı portalı | ✅ Tamamlandı | `e2a8fcb` |
| 5 · Barkod içe aktarma + etiket yazdırma | ✅ Yazılım tamam · ⚠️ gerçek Xprinter ile **doğrulanmadı** | `3b9091c` |
| 6/8 · Kart POS adaptörü Smanuel onay modu) | ✅ Altyapı · ⚠️ banka/cihaz **bağlı değil** | `f7df528` |
| 9 · e-Fatura / e-Arşiv adaptörü | ✅ Altyapı Staslak + durum takibi) · ⚠️ entegratör **bağlı değil** | `f7df528` |
| 10 · Raporlar Skanal ayrımı, aracı, kart) + ilk kurulum sihirbazı | ✅ Tamamlandı | `f86673d` |
| 7 · Uzaktan erişim Sarka plan sunucusu, tünel belgesi) | ✅ Altyapı · ⚠️ gerçek tünelle **test edilmedi** | bkz. git log |
| 11 · Kurulum dosyası v2.0.0, izole kurulum testi | bkz. teslim raporu | bkz. git log |
| Ek · Tek depo Sçoklu depo ve transfer kaldırıldı) | ✅ Tamamlandı | `a7f8ab7` |
| Ek · Aracılı satış iki adımlı akış SSatışlar › Aracılı Satış, aracı stoğu, portal stok/satış, iptal korumaları) | ✅ Tamamlandı · ⚠️ gerçek telefonla **test edilmedi** | `9b853d3`, `d43d533`, bkz. git log |

> **Not:** Aşağıdaki 2.1 bölümündeki "aracı bildirince ana işletme satışı oluşur" akışı ilk tasarımdı. Güncel akış iki adımlıdır:
> önce ana işletme aracıya satar Sstok burada düşer), sonra aracı elindeki üründen kendi müşterisine satar. Bkz. [`ARACILI_SATIS_KILAVUZU.md`]SARACILI_SATIS_KILAVUZU.md).

Teslim raporu: [`TESLIM_RAPORU.md`]STESLIM_RAPORU.md) · Kullanım: [`KULLANIM_KILAVUZU.md`]SKULLANIM_KILAVUZU.md) · Uzaktan erişim: [`UZAKTAN_ERISIM.md`]SUZAKTAN_ERISIM.md)

Bu belge, "ALTAYLI PARFÜME – PARFUMERP v1.0.4 Kapsamlı Revizyon Talimatı"nın 1. aşamasıdır Sanaliz bölümü aşağıda, o günkü hâliyle
korunmuştur). Uygulanan aşamaların durumu yukarıdaki tablodadır.

---

## Özet

- **Sistem sağlam, sıfırdan yazmaya gerek yok.** Katmanlı mimari, lot bazlı stok, atomik işlemler, denetim kaydı, rol/yetki,
  tekrar gönderim koruması ve 149 otomatik test zaten var. Talimattaki isteklerin yaklaşık yarısı kısmen veya tamamen mevcut.
- **En büyük yeni işler:**
  1. İki satıcının Sana işletme ve aracı) finansal ayrımı. Yeni veri modeli gerekiyor.
  2. Barkod içe aktarma sihirbazı ve termal etiket yazıcıya uygun baskı.
  3. POS cihazı ve e-fatura için sağlayıcıdan bağımsız adaptör katmanı.
  4. Mobil erişim mimarisi.
  5. Otomatik yedekleme.
  6. Marka/arayüz yenilemesi ve menü sadeleştirmesi.
- **Acil düzeltilmesi gereken iki bulgu var:**
  1. Toptan sevkiyatta demo e-fatura sağlayıcısı satışa `DMO…` önekli bir fatura numarası yazıyor. Resmi fatura kesilmiş gibi görünme riski taşıyor.
  2. Kaynak kodda otomatik yedekleme yok. Her güncelleme veritabanını otomatik dönüştürdüğü Smigration) hâlde öncesinde yedek alınmıyor.
- **Önerim:** Talimattaki 10 aşamalık sırayı koruyalım, ama 2. aşamanın başına küçük bir **"güvenlik ağı"** ekleyelim:
  güncelleme/migration öncesi otomatik yedek ve elle "Şimdi yedekle" düğmesi. Böylece sonraki hiçbir aşama veri kaybı riski taşımaz.
- **13 karar sizden bekleniyor** Sbölüm 5). Bunların bir kısmı yalnızca ilgili aşama başlarken gerekli.

---

## 1. Mevcut sistemin analizi

### 1.1 Teknoloji ve mimari

| Katman | Teknoloji | Not |
|---|---|---|
| Ön yüz | React 19, TypeScript, Vite, Tailwind 4, shadcn/ui, TanStack Query/Table, Recharts | 207 kaynak dosya, 18 sayfa klasörü, mobil uyumlu S375–1920 px) |
| API | ASP.NET Core 10 Web API | Controller'lar, JWT, yetki filtresi, hata eşleme |
| İş katmanı | `ParfumErp.Application` | Satış, stok motoru SFEFO), cari, kasa, rapor, fiyat servisleri; FluentValidation |
| Veri | EF Core 10 + SQL Server Smasaüstünde LocalDB) | Tek migration: `20260928030934_InitialCreate` |
| Masaüstü | WinForms + WebView2, tek exe S~74 MB) | Sunucu aynı süreçte, **yalnız 127.0.0.1**, **pencere kapanınca durur** |
| Rapor çıktısı | ClosedXML SExcel), MigraDoc SPDF) | 13 rapor, aynı veriden ekran/Excel/PDF |

### 1.2 Veritabanı: 53 tablo

| Alan | Tablolar |
|---|---|
| Kimlik S5) | Users, Roles, UserRoles, RolePermissions, RefreshTokens |
| Katalog S6) | Brands, Categories, Products, ProductVariants, **Barcodes**, Materials |
| Fiyat S5) | PriceLists, PriceListItems, CustomerPriceListItems, PriceHistories, CostHistories |
| Stok S6) | Warehouses, StockBalances, StockLots, StockMovements, StockDocuments, StockDocumentLines |
| Üretim S7) | Recipes, RecipeVersions, RecipeItems, ProductionOrders, ProductionOrderItems, ProductionBatches, ProductionConsumptions |
| Taraflar S4) | Customers, Suppliers, Accounts Scari), AccountTransactions |
| Satış S8) | Sales, SaleItems, SaleItemLots, SalePayments, WholesaleOrders, WholesaleOrderItems, Returns, ReturnItems |
| Satın alma S4) | PurchaseOrders, PurchaseOrderItems, PurchaseReceipts, PurchaseReceiptItems |
| Finans S4) | CashAccounts, CashTransactions, Payments, PaymentAllocations |
| Platform S4) | AuditLogs, Settings, NumberSequences, IntegrationLogs |

**Temel ilişkiler:**

```
Product 1─n ProductVariant Ssatılan birim, SKU) 1─n Barcode Sek barkodlar, koli çarpanı)
ProductVariant ─ StockBalance / StockLot / StockMovement Sdepo bazında, değiştirilemez hareket defteri)
Sale 1─n SaleItem 1─n SaleItemLot ─> StockLot          Shangi lottan düştüğü → gerçek maliyet)
Sale 1─n SalePayment ─> CashAccount                     Sparçalı ödeme)
Sale n─1 Customer 1─1 Account 1─n AccountTransaction    Scari)
Payment 1─n PaymentAllocation n─1 Sale                  Stahsilatın hangi satışı kapattığı)
WholesaleOrder 1─n WholesaleOrderItem;  WholesaleOrder 1─n Sale Ssevkiyat = toptan satış belgesi)
Return n─1 Sale;  ReturnItem ─> SaleItem
PurchaseOrder ─> PurchaseReceipt ─> StockLot
Recipe ─> RecipeVersion ─> RecipeItem ─> Material;  ProductionOrder ─> ProductionBatch ─> StockLot
```

Ciro, kâr ve stok raporlarının hepsi yalnızca `Sales` tablosuna dayanır. Bu, iki satıcı ayrımı için önemli bir avantaj Sbölüm 2.1).

### 1.3 Test sonuçları S29–30.11.2026)

| Paket | Sonuç | Not |
|---|---|---|
| Backend birim | ✅ 48/48 | |
| Backend entegrasyon | ✅ 83/83 | Önce 27'si başarısızdı. Test altyapısı "müşteri kurulumu" değişikliğine göre düzeltildi S`ErpFactory.cs`). **Bu düzeltme henüz commit edilmedi.** |
| Ön yüz birim | ✅ 18/18 | |
| Tip kontrolü Stsc) | ✅ Hatasız | |
| Lint Soxlint) | ✅ Temiz | |

Entegrasyon testleri LocalDB üzerinde, uygulamanın veritabanından ayrı bir test veritabanında S`ParfumErp_IntegrationTests`) çalıştırıldı.

### 1.4 Talimat ile mevcut durumun karşılaştırması

| İstek | Mevcut durum | Yapılacak |
|---|---|---|
| Barkodla ürün ekleme | ✅ Var. `3*barkod` çarpanı, koli barkodu | **Harf içeren barkodlar** Sör. `AP-0012`) tam eşleşmeye girmiyor, isim aramasına düşüyor. Her formatta tam eşleşme yapılacak |
| Tanımsız barkod | ❌ Yalnız "bulunamadı" uyarısı | Hızlı eşleştirme penceresi: mevcut ürüne bağla / yeni ürün |
| Ürün arama, kategori, görsel | ✅ Var | Sadeleştirme, büyük kartlar |
| Satırda fiyat değiştirme | ⚠️ Var ama yalnız `prices.override` yetkisi olanlarda. **Kasiyer rolünde yok** | Satış yapan rollere açılacak. Referans fiyat satırda saklanacak Sşu an saklanmıyor) |
| Fiyat değişikliği kaydı | ⚠️ Satırda yalnız "Elle girilen fiyat" etiketi var. Kim, eski/yeni fiyat, saat ayrıca loglanmıyor | Her değişiklik denetim kaydına: kullanıcı, tarih-saat, referans → gerçek fiyat |
| İndirim / iskonto | ✅ Satır ve sepet | — |
| Nakit, kart, havale, veresiye, parçalı | ✅ Var | Kart ödemesi **anında "ödendi"** sayılıyor. POS onayı akışı gerekecek SAşama 6) |
| Hızlı müşteri ekleme | ✅ Var | — |
| İade | ✅ Var Ssağlam → stoğa, hasarlı → fire) | Sadeleştirme |
| **Satış iptali** | ❌ Yok Syalnız iade var; `Cancelled` durumu tanımlı ama kullanılmıyor) | İptal + ters kayıt Sstok, kasa, cari). Silme yok |
| Perakende + toptan | ✅ Var Stoptan sipariş akışı, kademe fiyatı, özel fiyat) | — |
| **İki satıcı ayrımı** | ❌ Yok | Yeni veri modeli Sbölüm 2.1) |
| Çoklu barkod / çakışma önleme | ✅ Var S`Barcodes` tablosu + benzersiz indeks + servis kontrolü) | — |
| **Toplu barkod içe aktarma** | ❌ Yok | 6 adımlı sihirbaz Sbölüm 2.4) |
| Barkod etiketi | ⚠️ Var ama tarayıcı yazdırmasıyla **A4 sayfaya dizilen** etiketler. Sabit 3 ölçü, kayıtlı ayar yok, toplu baskı yok | Termal yazıcıya uygun **"her etiket bir sayfa"** baskı, şablon, kalibrasyon, baskı kaydı |
| POS cihazı | ❌ Yok. `DemoPaymentProvider` her zaman "başarılı" döndürüyor Shiçbir yerden çağrılmıyor, ölü kod) | Kaldırılacak; adaptör katmanı + manuel onay modu |
| E-fatura / e-arşiv | ⚠️ `DemoInvoiceProvider` toptan sevkiyatta **satışa `DMO…` fatura no yazıyor** | Belge durum takibi + adaptör. Demo numarası satışa yazılmayacak |
| Raporlar | ✅ 13 rapor, Excel + PDF | Aracı raporları ve ayrımlı ana işletme raporları |
| Denetim kaydı | ✅ Alan bazında Seski → yeni) | Satış anındaki fiyat değişikliği eklenecek |
| Tekrar gönderim koruması | ✅ POS'ta `ClientRequestId` Sbenzersiz indeks) | Mobil aracı bildirimine de uygulanacak |
| Atomik işlem | ✅ `ExecuteInTransactionAsync` + iyimser eşzamanlılık | — |
| **Otomatik yedekleme** | ❌ Kaynak kodda yok | Bölüm 2.6 |
| **Mobil erişim** | ❌ Sunucu yalnız 127.0.0.1'de çalışıyor ve pencereyle birlikte kapanıyor | Bölüm 2.5 |
| Marka | ⚠️ "Parfüm ERP", nötr bej/siyah tema, logo yok | Altaylı Parfüme kimliği Sbölüm 2.7) |
| Menü | ⚠️ 9 grup, yaklaşık 40 öğe | Talimattaki 15 öğe Sbölüm 2.8) |

### 1.5 Kullanılmayan, gereksiz veya tekrarlanan özellikler

- `DemoPaymentProvider` hiçbir yerden çağrılmıyor. Ayrıca sahte başarı döndürüyor. **Kaldırılmalı.**
- Demo kargo sağlayıcısı sandbox takip numarası üretiyor. Gerçek kargo entegrasyonu talimatta yok; menüde/akışta "demo" olduğu açıkça görünmeli ya da kapatılmalı.
- **Hammadde, ambalaj, reçete, üretim, partiler:** Altaylı üretim yapmıyorsa ana menüden kaldırılıp "Gelişmiş modül" olarak ayarlardan açılabilir hale gelecek. **Veriler ve ekranlar silinmeyecek.**
- **AI asistan ve fiyat hesaplayıcı:** "Araçlar" grubundan çıkarılıp gelişmiş/ikincil konuma alınabilir.
- Aynı işin parçaları ayrı menü öğelerinde duruyor. Bunlar tek sayfada sekmelerle birleşecek:
  - Perakende ve toptan satışlar, siparişler, iadeler
  - Perakende ve toptan müşteriler
  - Tahsilat, ödeme ve kasa
- `Domain/Platform/PlatformEntities.cs` dosyasının yorumlarında Türkçe karakterler bozuk Skodlama hatası). Yalnızca yorumlarda; çalışmayı etkilemiyor.
- **Disk bulgusu:** `%LOCALAPPDATA%\ParfumERP\backups` klasöründe Ekim 2026'dan kalma 8 yedek zip'i ve haftalık yedek zamanlama dosyası var.
  Bunları üreten kod ne git geçmişinde ne de bilgisayardaki diğer kaynak klasörlerinde bulundu. Yani güncel kurulum dosyasında yedekleme özelliği **yok**.

### 1.6 Veri kaybı riskleri ve alınacak önlemler

| Risk | Önlem |
|---|---|
| Kurulum güncellemesi veritabanını otomatik dönüştürüyor Smigration) ve öncesinde yedek almıyor | Aşama 2'den önce: migration öncesi otomatik yedek + elle yedek düğmesi |
| Kurulu veritabanı **demo modunda** oluşturulmuş S`DemoData=true`) | Gerçek veri girildiyse önce yedek alınacak. Altaylı için temiz "müşteri kurulumu" önerilir Ssoru 10) |
| Şema değişiklikleri | Yalnızca **ekleme**: yeni tablo ya da boş geçilebilir/varsayılan değerli yeni kolon. Kolon silme veya yeniden adlandırma yok |
| Menü sadeleştirme | Ekranlar silinmez, yalnızca menüden kalkar; eski adresler çalışmaya devam eder |
| Satış iptali | Silme yok; ters kayıt Sstok girişi, kasa çıkışı, cari alacak) ve denetim kaydı |
| İki satıcı modeli | Mevcut `Sales` tablosunun anlamı değişmez; aracı tarafı ayrı tablolarda tutulur |
| Barkod içe aktarma | Önce "deneme" Skuru çalıştırma) ve rapor; onaydan sonra tek transaction'da kayıt; içe aktarma kaydı saklanır |

---

## 2. Önerilen hedef tasarım

### 2.1 İki satıcının finansal ayrımı Sen önemli kural)

**İlke:** Ana işletmenin bütün finansal raporları bugünkü gibi yalnızca kendi `Sales` kayıtlarından hesaplanır. Aracının son
müşteriye yaptığı satış **ayrı tablolarda** tutulur ve ana işletmenin cirosuna veya kârına hiçbir yoldan karışmaz.

**Yeni tablolar Söneri):**

| Tablo | İçerik |
|---|---|
| `Intermediaries` | Aracı satıcı. Ana işletmedeki cari kaydına S`Customer` + `Account`) bağlıdır: aracının ana işletmeye borcu mevcut cari altyapısıyla izlenir |
| `IntermediaryCustomers` | Aracının kendi son müşterileri. Ana işletmenin müşteri listesinden ayrı |
| `IntermediarySales` / `IntermediarySaleItems` | Aracının satış bildirimi: ürün, miktar, **aracıya satış fiyatı S450)**, **son müşteri fiyatı S600)**, referans fiyat S350), durum, `ClientRequestId` |
| `IntermediaryCollections` | Aracının son müşteriden tahsilatı. Aracının kendi kaydıdır, **ana işletme kasasına girmez** |

**Akış: tek ürün örneği**

1. Aracı mobil ekrandan bildirir: son müşteri, ürün × 1, son müşteri fiyatı 600 TL.
2. Bildirim kesinleşince Sotomatik ya da ana işletme onayıyla, soru 3) **tek bir transaction** içinde:
   - Ana işletmede normal bir satış belgesi oluşur. Satış kanalı yeni değer `Intermediary` olur, müşteri aracının carisidir, fiyat 450 TL.
   - Stok **bir kez** düşer. Maliyet gerçek lottan alınır S250 TL), brüt kâr 200 TL.
   - Aracının carisine 450 TL borç yazılır.
   - Bildirim, oluşan satışa bağlanır S`IntermediarySale.SaleId`). Aynı bildirim tekrar gelirse yeni satış oluşmaz.
3. Aracı tarafında ciro 600 TL, fiyat farkı 150 TL olarak **yalnızca aracı raporlarında** görünür.
4. Aracı ana işletmeye ödeme yaptığında bu, ana işletmenin mevcut tahsilat kaydıdır ve aracının cari borcundan düşer.
   Aracı ekranında "Ana işletmeye borcum" olarak görünür.

**Görünürlük:**

| Bilgi | Ana işletme | Aracı |
|---|---|---|
| Ürün maliyeti S250) | ✅ | ❌ Hiçbir yerde görünmez SAPI `null` döner) |
| Aracıya satış fiyatı S450) | ✅ | ✅ Borcunu bilmesi için Ssoru 4) |
| Son müşteri fiyatı S600) ve aracı cirosu | İsteğe bağlı, ayrı "toplam ticari hacim" kartında | ✅ |
| Aracının son müşterileri | Soru 5 | ✅ Yalnız kendi müşterileri |
| Ana işletmenin diğer satışları, kasası, carileri | ✅ | ❌ |

**Yeni rol:** "Aracı Satıcı". Yalnızca kendi kayıtlarını görür; sunucu, oturumdaki aracı kimliğiyle kayıt düzeyinde filtreler.

**Kabul testi Sotomatik testlere eklenecek):**

| Değer | Beklenen |
|---|---|
| Ana işletme cirosu | 450 TL |
| Ana işletme brüt kârı | 200 TL |
| Aracı cirosu | 600 TL |
| Aracı brüt fiyat farkı | 150 TL |
| Ana işletme stoğu | Yalnızca 1 adet azalır |
| Aynı bildirimin tekrar gönderilmesi | İkinci satış ve ikinci stok düşümü oluşmaz |

> ⚠️ **KDV ayrımı Ssoru 1):** Sistem "ciro"yu **KDV hariç** net tutar olarak hesaplar. 450 TL KDV dahil bir fiyatsa S%20 KDV), raporda
> ciro **375 TL**, kâr **125 TL** görünür. Örnekteki 450/200 sonucunun tutması için fiyatların KDV hariç olması ya da raporun
> KDV dahil gösterilmesi gerekir. Bu karar test beklentilerini doğrudan belirler.

### 2.2 Satış ekranı SPOS)

- Ekranda üç büyük alan olacak:
  1. Barkod/arama kutusu Sher zaman odakta)
  2. Sepet: büyük satırlar, + / − düğmeleri
  3. Ödeme: büyük düğmeler. Nakit, Kart, Havale/EFT, Veresiye, Parçalı
- Satır fiyatı doğrudan düzenlenebilir. Referans fiyat yanında soluk renkte görünür, değişiklik satırda işaretlenir.
- Barkod okutma her barkod formatında tam eşleşme yapar. Tanımsız barkodda eşleştirme penceresi açılır.
- Tamamlanan satış için **"Satışı iptal et"** düğmesi olacak: gerekçe ve onay ister, ters kayıt oluşturur, yetkiye bağlıdır.
- Teknik hata mesajları kullanıcıya gösterilmeyecek. Her hata "ne oldu, ne yapmalısınız" biçiminde Türkçe anlatılacak.

### 2.3 POS cihazı entegrasyonu SAşama 6'da araştırılıp kesinleşecek)

**Ön bilgi:** Aşağıdakiler genel çerçevedir. Aşama 6'da güncel kaynaklar, üretici belgeleri ve mali müşavirle doğrulanacak.

| Tür | Ne işe yarar | Otomatik tutar gönderme / sonuç alma |
|---|---|---|
| **Yeni nesil ÖKC Syazarkasa POS)** | Mali fiş ve kart çekimi aynı cihazda | Genellikle mümkün: GİB'in harici cihaz protokolü SGMP-3) ya da üreticinin kütüphanesi üzerinden. Üretici veya servis firmasıyla entegrasyon anlaşması gerekebilir |
| **Android POS** | Cihazda uygulama çalışır | Üreticinin SDK'sı ile uygulamalar arası çağrı. Program cihazda değil bilgisayarda çalışıyorsa ağ köprüsü gerekir |
| **Bağımsız banka POS'u** | Yalnız kart çekimi | Genellikle entegrasyon yok |
| **Sanal POS** Södeme kuruluşu veya banka) | Kartın fiziksel olmadığı, internetten ödeme | API ile mümkün, ama mağazada fiziksel kart için uygun değil. Aracının uzaktan ödeme alması için "ödeme bağlantısı" olarak değerlendirilebilir |

**Tasarım:**

- **`ICardPaymentTerminal` adaptör arayüzü.** Tutar gönder, sonucu bekle, iptal et, durum sorgula. Her sağlayıcı bu arayüzü uygular.
- **`CardPaymentTransactions` tablosu.** Her kart denemesinin kaydı tutulur:

  | Durum | Anlamı |
  |---|---|
  | Bekliyor | Tutar cihaza gönderildi, sonuç bekleniyor |
  | Onaylandı | Sağlayıcı ödemeyi onayladı |
  | Reddedildi | Kart reddedildi |
  | İptal | İşlem iptal edildi |
  | Belirsiz | Zaman aşımı; sağlayıcıdan durum sorgulanacak |

  Her kayıtta sağlayıcı referansı ve provizyon numarası saklanır.
- **Satış yalnızca bütün ödemeler onaylanınca "tamamlandı" olur.** Kart reddedilir ya da iptal edilirse satış tamamlanmaz ve stok düşmez.
  "Belirsiz" durumda kasiyer, sağlayıcıdan durum sorgulanmadan satışı kapatamaz.
- **Manuel POS modu** Ssağlayıcı seçilene kadar ve entegrasyonsuz cihazlar için): Kasiyer çekimi cihazda yapar, uygulamada
  "Kart çekimi onaylandı" diyerek slip/provizyon numarasını girer. Bu kayıt **"Manuel onay"** olarak işaretlenir ve hiçbir zaman
  cihaz onayı gibi gösterilmez.
- **Demo modu kaldırılacak.** Sahte "başarılı ödeme" üretilmeyecek.

### 2.4 Barkod sistemi

**İçe aktarma sihirbazı S6 adım):**

1. Excel/CSV dosyası seçilir.
2. Sütunlar eşleştirilir: barkod, SKU/ürün kodu, ürün adı, isteğe bağlı fiyat.
3. Barkodlar doğrulanır:
   - Biçim ve EAN-13/EAN-8 kontrol hanesi
   - Dosya içi tekrarlar
   - Veritabanındaki çakışmalar
4. Ürün eşleştirme yapılır: önce SKU, sonra mevcut barkod, sonra ad benzerliği. Belirsiz satırlar elle seçilir.
5. Rapor: eklenecek, zaten var, çakışan, eşleşmeyen, hatalı kayıtlar. Rapor Excel olarak indirilebilir.
6. Onay ve toplu kayıt: tek transaction ve içe aktarma kaydı S`BarcodeImportBatches`). Hatada hiçbir satır yazılmaz.

**Etiket baskısı:**

- **Şablonlar** S`LabelTemplates`) kaydedilir. Her şablonda şunlar ayarlanır:
  - Ölçü Smm), etiketler arası boşluk Smm), DPI S203/300)
  - Yatay/dikey kalibrasyon kayması
  - Gösterilecek alanlar: ürün adı, barkod, ürün kodu, isteğe bağlı fiyat
- **Baskı katmanı:**
  - **A Svarsayılan):** Masaüstü uygulaması üzerinden **Windows yazıcı sürücüsüyle**, sayfa boyutu = etiket boyutu Sher etiket bir sayfa).
    Bugünkü A4'e dizilen tarayıcı baskısının termal yazıcıda kayma ve boşa etiket sorununu çözer.
  - **B Syazıcı modeli öğrenildikten sonra):** Yazıcı destekliyorsa ham komut dili Sör. TSPL) ile doğrudan baskı. **Model bilinmeden varsayılmayacak.**
- **Baskı işi kaydı** S`LabelPrintJobs`): istenen adet, gönderilen adet, sonuç. Yarıda kalan iş "kalan N etiketi bas" olarak sürdürülür;
  aynı iş iki kez basılmaz.
- **Dürüst durum bildirimi:** Windows yazdırma kuyruğu "yazıcıya gönderildi" ya da "hata" bilgisini verir; kâğıt sıkışmasını her zaman bildirmez.
  Ekranda "Yazıcıya gönderildi" ile "Basıldı" ayrımı korunacak. Fiziksel baskı yalnızca gerçek yazıcıda test edilip doğrulanacak.
- Ek özellikler:
  - Yazdırma öncesi önizleme
  - Tek ürüne yeniden etiket basma
  - Seçili ürünler veya bir alış belgesindeki ürünler için toplu etiket basma

### 2.5 Mobil erişim mimarisi

**Bugünkü durum:** Sunucu yalnızca bilgisayarın kendisine açık S127.0.0.1) ve program penceresi kapanınca duruyor. Bu hâliyle telefondan erişim **mümkün değil.**

| Seçenek | Veritabanı | Artı | Eksi |
|---|---|---|---|
| **A. Dükkân bilgisayarı sunucu + güvenli tünel** Sör. Cloudflare Tunnel, Tailscale) | **Yerelde kalır** | Port açmaya gerek yok, HTTPS, düşük maliyet | Bilgisayar açık ve internete bağlı olmalı. Sunucu Windows hizmeti olarak sürekli çalışmalı |
| B. Modemden port yönlendirme + dinamik DNS | Yerelde | Ek servis yok | Bilgisayar internete doğrudan açılır. **Önerilmez** |
| C. Bulut sunucu SAPI + veritabanı) | **Buluta taşınır** | Her zaman erişilebilir | Yerel veritabanı tercihinize aykırı, aylık maliyet |
| D. Karma: bulut kuyruğu + yerel sunucu | Yerelde | Dükkân kapalıyken de bildirim alınır | En karmaşığı; stok kontrolü gecikmeli |

**Öneri: A.** Masaüstü uygulamasından bağımsız çalışan bir **Windows hizmeti** Ssunucu) ve onun önünde güvenli bir tünel.
Aracı ekranı, aynı React uygulamasının telefona uygun, sade bir bölümü olur SPWA: ana ekrana eklenebilir, ayrı mağaza uygulaması gerekmez).

**Telefon tarafı:**

- Gönderilemeyen bildirimler telefonda **giden kutusunda** bekler. Bağlantı gelince aynı `ClientRequestId` ile tekrar gönderilir, mükerrer satış oluşmaz.
- İnternet kesintisinde kullanıcı "Gönderilemedi, bağlantı gelince otomatik gönderilecek" mesajını görür.

**Güvenlik:**

- Aracı rolüne özel izinler
- Giriş hız sınırı Szaten var) ve kısa ömürlü oturum
- Tünel üzerinden yalnızca HTTPS

### 2.6 Yedekleme

- **Yöntem:** SQL Server'ın kendi yedek komutu S`BACKUP DATABASE`, LocalDB'de çalışır).
- **Ne zaman alınır:**
  - Günlük: günün ilk açılışında ya da hizmet çalışıyorsa belirli bir saatte
  - **Her güncelleme ve migration öncesinde**
  - Elle: "Şimdi yedekle" düğmesiyle
- **Saklama:** Son 14 günlük ve 8 haftalık yedek. İsteğe bağlı olarak ikinci bir konuma SUSB veya bulut klasörü) kopya.
- **Geri yükleme sihirbazı:** Masaüstü uygulamasında yer alır. Geri yüklemeden önce mevcut durumun da yedeği alınır.
- **Doğrulama:**
  - Her yedekten sonra `RESTORE VERIFYONLY`
  - Düzenli aralıklarla yedek geçici bir veritabanına açılır ve mevcut **11 tutarlılık kontrolü** çalıştırılır Sgerçek geri yükleme testi)

### 2.7 Marka ve arayüz

- **Logo:** `docs/brand/altayli-parfume-logo.webp` S1254 px, koyu zemin üzerinde).
  Küçük boyutlar, PDF ve açık zemin için **şeffaf PNG ya da vektör SSVG/PDF)** sürümü gerekir Ssoru 12).
  Yoksa favicon ve küçük ikon için logodaki "AP" monogramından türetilmiş bir sürüm hazırlanır.
- **Renkler** Slogodan alınacak, metin okunabilirliği ölçülerek):

  | Kullanım | Renk |
  |---|---|
  | Zemin | Siyah / lacivert-siyah |
  | Yüzey | Koyu antrasit |
  | Vurgu | Metalik altın ve turuncu-altın |
  | Açık temada metin | Koyu bronz Saltın renk beyaz zeminde okunmaz) |

- **Yazı tipi:** Başlık ve marka alanlarında logodaki serifli harflerle uyumlu Cormorant Garamond Sprojede zaten var).
  Metin ve rakamlarda okunaklı sans-serif SGeist).
- **Boyutlar:** POS'ta büyük yazı ve dokunmatik düğmeler Sen az 48 px).
- **Logonun kullanılacağı yerler:** Giriş ekranı, menü üstü, fiş, PDF raporlar, etiket Sisteğe bağlı), kurulum sihirbazı, uygulama ikonu.
- **Çalışma yöntemi:** Önce giriş, menü ve POS için **görsel taslak** hazırlanıp onayınıza sunulacak; onaydan sonra bütün ekranlara uygulanacak.

### 2.8 Menü düzeni

| # | Yeni menü | Mevcut ekranlardan |
|---|---|---|
| 1 | Ana Sayfa | Dashboard |
| 2 | Hızlı Satış | POS |
| 3 | Satışlar | Perakende satışlar, toptan satışlar, siparişler, iadeler Ssekmeler) |
| 4 | Ürünler | Parfümler, kategoriler, markalar Ssekmeler) |
| 5 | Barkod İşlemleri | **Yeni:** içe aktarma, etiket basma, tanımsız barkodlar, etiket şablonları |
| 6 | Stok | Stok durumu, hareketler, kritik stok, lot/SKT, fire/transfer/sayım, depolar |
| 7 | Müşteriler | Perakende + toptan Sfiltre) |
| 8 | Tedarikçiler | Tedarikçiler |
| 9 | Aracı Satıcılar | **Yeni** |
| 10 | Cari Hesaplar | Cari hesaplar + cari hareketler |
| 11 | Satın Alma | Satın alma + alış geçmişi |
| 12 | Kasa ve Finans | Tahsilatlar, ödemeler, kasa/banka |
| 13 | Raporlar | Raporlar |
| 14 | Kullanıcılar | Kullanıcılar + roller |
| 15 | Ayarlar | Sistem, fiyat listeleri, denetim kaydı, entegrasyonlar, **yedekleme**, **yazıcı** |
| — | Gelişmiş Sayardan açılır) | Üretim emirleri, reçeteler, partiler, hammadde ve ambalaj, AI asistan, fiyat hesaplayıcı |

---

## 3. Aşama planı

Her aşamanın sonunda şunlar yapılır: backend birim ve entegrasyon testleri, ön yüz testleri, tip kontrolü, lint ve Sşema değiştiyse)
migration testi. Sonuçlar ve değişen dosyalar raporlanır. **Bir sonraki aşamaya ancak onayınızla geçilir.**
Gerçek donanımla doğrulanmayan hiçbir özellik "tamamlandı" olarak işaretlenmez.

| # | Aşama | Veritabanı değişikliği | Bitti sayılma koşulu |
|---|---|---|---|
| 2a | **Güvenlik ağı** Söneri) | Yok | Migration öncesi otomatik yedek ve elle yedek çalışıyor, yedek doğrulanıyor |
| 2 | Marka ve arayüz | Yok Slogo/ayar dosyası) | Taslak onaylandı; giriş, menü, POS ve PDF'lerde marka; 375–1920 px kontrol edildi; 15 maddelik menü uygulandı |
| 3 | POS ve satış akışı | Ek kolon: `SaleItems.ReferencePrice` Sboş geçilebilir) | Fiyat değişikliği kaydı, satış iptali + ters kayıt, harf içeren barkod, tanımsız barkod penceresi; testler geçiyor |
| 4 | İki satıcının finansal ayrımı | **Yeni tablolar** Sbölüm 2.1), yeni satış kanalı ve rol | 250/350/450/600 senaryosu otomatik testte geçiyor; aracı maliyeti göremiyor; tekrar gönderim testi geçiyor |
| 4b | Mobil erişim | Yok | Windows hizmeti ve tünel kuruldu; telefondan gerçek bağlantıyla bildirim ve tekrar gönderim denendi |
| 5 | Barkod içe aktarma ve yazdırma | Yeni: `BarcodeImportBatches`, `LabelTemplates`, `LabelPrintJobs` | Sizin gerçek barkod dosyanızla içe aktarma; **gerçek yazıcıda** ölçü ve kalibrasyon doğrulandı |
| 6 | POS entegrasyonu hazırlığı | Yeni: `CardPaymentTransactions` | Araştırma raporu, adaptör arayüzü, manuel onay modu; başarısızlık senaryoları testte. **Gerçek cihaz entegrasyonu, sağlayıcı seçilip cihazda denenene kadar "tamamlandı" sayılmaz** |
| 7 | E-fatura altyapısı | Yeni: `EInvoiceDocuments` Stür, durum, ETTN, belge no, hata, deneme sayısı) | Taslak/kuyruk/gönderildi/kabul/ret/hata durumları; ETTN bir kez üretilir Smükerrer belge önleme); demo numara satışa yazılmıyor; PDF satış belgesi ile resmi fatura ayrı |
| 8 | Raporlar ve yedekleme | Gerekirse rapor indeksleri | Ana işletme ve aracı raporları ayrı; ciro/tahsilat/kâr her raporda ayrı başlıkta; zamanlanmış yedek + geri yükleme testi |
| 9 | Gerçek işletme testleri | Yok | Dükkânda gerçek barkod okuyucu, etiket yazıcı ve Sseçildiyse) POS cihazıyla kontrol listesi |
| 10 | Yeni kurulum dosyası | — | v2.0.0 kurulum dosyası; mevcut kurulumdan veri korunarak güncelleme denendi; Altaylı müşteri kurulumu |

> Aşama 2a önerisi talimattaki sırayı değiştirmez. Yedeklemenin tamamı yine Aşama 8'de yapılır; burada yalnızca sonraki
> aşamaların migration'larını güvenceye alan küçük bir parça öne çekilir.

---

## 4. Bu aşamada değişen dosyalar

| Dosya | Değişiklik |
|---|---|
| `docs/REVIZYON_PLANI.md` | Yeni: bu belge |
| `docs/brand/altayli-parfume-logo.webp` | Yeni: paylaştığınız logo |
| `backend/tests/ParfumErp.IntegrationTests/Infrastructure/ErpFactory.cs` | Önceki iş: test altyapısı düzeltmesi Shenüz commit edilmedi) |

Veritabanı değişikliği: **yok.**

---

## 5. Kararınızı bekleyen sorular

**Aşama 2 öncesi**

1. **Aşama 2a Sgüvenlik ağı):** Migration öncesi otomatik yedeği marka çalışmasından önce yapmamı onaylıyor musunuz?
2. **Logo:** Şeffaf PNG ya da vektör SSVG, AI, PDF) sürümü var mı?
3. **Kurulu programdaki veriler:** Program demo modunda kurulmuş. İçine gerçek işletme verisi girdiniz mi, yoksa Altaylı için temiz kurulum mu yapalım?
4. **Üretim:** Altaylı kendi parfümünü üretiyor mu Sesans, alkol, şişeleme)? Hayırsa üretim modülleri "Gelişmiş" bölümüne alınır.

**Aşama 3 öncesi**

5. **Fiyat değiştirme:** Satışta fiyatı değiştirme bütün satış yapan kullanıcılara mı açık olsun, yoksa yalnızca belirli rollere mi?
   SHer durumda kayıt altına alınır.)

**Aşama 4 öncesi**

6. **KDV:** Örnekteki 450 TL ve 600 TL KDV dahil mi, hariç mi? Raporlarda ciroyu KDV dahil mi görmek istersiniz? SBölüm 2.1'deki uyarı.)
7. **Aracı sayısı ve onay:** Kaç aracı olacak? Aracının bildirdiği satış hemen mi kesinleşsin Sstok hemen düşer), yoksa ana işletme onayladıktan sonra mı?
8. **Aracıya satış fiyatı S450):** Ürün bazında sabit bir aracı fiyat listesinden mi gelsin, yoksa her satışta ana işletme mi belirlesin?
   Aracı bu fiyatı görebilsin mi? SBorcunu bilmesi için "evet" öneriyorum.)
9. **Gizlilik:** Ana işletme, aracının son müşterilerini ve son satış fiyatlarını görebilsin mi?
10. **Bağlantı:** Dükkân bilgisayarı gün boyu açık ve internete bağlı mı? Tünel çözümü Sbölüm 2.5, seçenek A) uygun mu?

**Aşama 5 öncesi**

11. **Mevcut barkodlar:** Hangi dosyada duruyorlar? 5–10 satırlık bir örnek paylaşabilir misiniz? Barkodlar yalnız rakamdan mı oluşuyor SEAN-13 gibi), harf de içeriyor mu?
12. **Etiket yazıcısı:** Xprinter modelinin tam adı Scihazın altındaki etikette yazar) ve kullandığınız etiket ölçüsü Sör. 40 × 30 mm) nedir?

**Aşama 6 öncesi**

13. **POS ve yazarkasa:** Şu an yazarkasa SÖKC) kullanıyor musunuz? Hangi marka/model? Hangi bankanın POS'u var? Bağımsız banka POS'u mu, yazarkasa POS mu?

---

## Aşama 2a raporu

Tarih: 30.11.2026 · Dal: `revizyon/asama-2a-yedekleme` Shenüz commit edilmedi)

### Kararlarınız Sbu aşamada uygulananlar)

- Logo: mevcut logo kullanılacak; şeffaf PNG / vektör sonra gelecek.
- Kurulu programdaki veriler **deneme verisi**. Kontrolle de doğrulandı: `DemoData=true` kurulum, 5 demo kullanıcı, 6 aylık simülasyondan
  725 satış. Veri silinmedi, sıfırlanmadı, dönüştürülmedi.
- Üretim / kalite süreçleri ve KDV politikası: bu aşamada **hiçbir finansal hesaplama ya da üretim mantığı değiştirilmedi.**

### Yapılanlar

| İstek | Karşılığı |
|---|---|
| Her migration öncesi otomatik yedek | `DatabaseInitializer`: bekleyen migration varsa önce doğrulanmış "güncelleme öncesi" yedek. Masaüstü kurulum/güncelleme ve program açılışı bu yoldan geçer |
| Yedek başarısızsa güncelleme başlamasın | Yedek alınamazsa ya da yedekleme yapılandırılmamışsa `DatabaseUpdateBlockedException`: migration hiç çağrılmaz, ekranda "Verileriniz değiştirilmedi" mesajı |
| Programda elle yedek ve geri yükleme | **Ayarlar → Yedekleme** ekranı: Şimdi yedekle, Test et, Geri yükle S"GERİ YÜKLE" yazarak onay), ayrıntılar |
| Sağlamlık kontrolü ve geri yükleme testi | Her yedekte SQL Server sağlama toplamı + `RESTORE VERIFYONLY` + SHA-256. "Test et": geçici veritabanına açma + `DBCC CHECKDB` + 11 tutarlılık kontrolü. Otomatik yedekler alındıktan hemen sonra test edilir |
| Veriler silinmesin / sıfırlanmasın | Geri yüklemeden önce mevcut durumun doğrulanmış yedeği; alınamazsa geri yükleme başlamaz. Hata olursa önceki duruma otomatik dönüş. Saklama kuralı yalnız eski *otomatik* yedekleri siler, programın oluşturmadığı dosyalara dokunmaz. Kaldırmada "tüm verileri sil" seçilse bile yedek klasörü korunur |
| Farklı fiziksel konum ve bulut | "Ek kopya konumları": USB disk, ağ klasörü, OneDrive/Google Drive klasörü Sen fazla 5). Her kopya özetle doğrulanır. Bu bilgisayarda OneDrive klasörü bulundu ve ekranda öneri olarak çıkıyor; **sizin seçiminiz olduğu için açılmadı** |

### Veritabanı değişikliği

**Yok.** Yeni tablo, kolon ya da migration eklenmedi. Yedek bilgileri ve ayarlar yedek klasöründeki dosyalarda tutulur.
Programın yeni sürümü ilk açıldığında Yönetici rolüne yeni `backups.manage` yetkisi otomatik eklenir Smevcut davranış: yönetici her
yetkiye sahiptir). Bu, kurulu programa yeni sürüm yüklendiğinde olur; bu aşamada kurulu programa yeni sürüm yüklenmedi.

### Değişen dosyalar

| Alan | Dosyalar |
|---|---|
| Yeni Sbackend) | `Application/Features/Backups/BackupModels.cs`, `Infrastructure/Backups/{SqlServerBackupService, BackupFileStore, BackupScheduler, ConsistencyChecks}.cs`, `Infrastructure/Backups/consistency-checks.sql`, `Api/Controllers/BackupsController.cs`, `Api/Infrastructure/BackupMaintenanceMiddleware.cs` |
| Değişen Sbackend) | `DatabaseInitializer.cs` Smigration öncesi yedek kilidi), `ErpHost.cs` Sbakım modu), `DependencyInjection.cs`, `Permissions.cs` S`backups.manage`), `ParfumErp.Infrastructure.csproj` |
| Masaüstü | `ServerHost.cs` Syedek klasörü), `AppPaths.cs`, `AppConfig.cs` Sisteğe bağlı yedek yolları), `Installer.cs` + `UninstallDialog.cs` Syedekler silinmez), `MainForm.cs` Sanlaşılır hata) |
| Ön yüz | Yeni `pages/settings/BackupsPage.tsx`; ekleme: `types/system.ts`, `services/index.ts`, `lib/permissions.ts`, `lib/labels.ts`, `nav.ts`, `router.tsx` |
| Yapılandırma | `docker-compose.yml` Spaylaşılan `backups` klasörü), `.env.example`, `.gitignore`, `database/scripts/consistency-checks.sql` Syalnız başlık açıklaması) |
| Testler | Yeni `BackupTests.cs` S11), `BackupDrillTests.cs` Sisteğe bağlı tatbikat), `BackupFileStoreTests.cs` S22); `ErpFactory.cs` |
| Belgeler | `README.md`, `docs/DECISIONS.md` SK-14), bu belge |

### Test sonuçları

| Paket | Önce | Şimdi |
|---|---|---|
| Backend birim | 48/48 | ✅ 70/70 |
| Backend entegrasyon SLocalDB, ayrı test veritabanı) | 83/83 | ✅ 94/94 |
| Ön yüz birim | 18/18 | ✅ 18/18 |
| Tip kontrolü / lint / üretim derlemesi | temiz | ✅ temiz |
| Masaüstü projesi derlemesi | — | ✅ 0 uyarı, 0 hata |

### Yedekten geri yükleme sonucu Skurulu programın veritabanında)

1. Hiçbir şeye dokunmadan önce bağımsız, doğrulanmış bir yedek alındı:
   `%LOCALAPPDATA%\ParfumERP\backups\asama-2a-oncesi\` S23,2 MB, satır sayıları ayrı dosyada).
2. Tatbikat: yedek S24,4 MB, 0,2 sn) → geri yükleme testi Sgeçici veritabanı, `DBCC CHECKDB` temiz, 11/11 tutarlılık kontrolü 0 ihlal,
   0,5 sn) → geri yükleme Sönce "geri yükleme öncesi" yedeği alındı, 2,3 sn).
3. Karşılaştırma: 54 tablonun tamamında satır sayısı ve içerik özeti SCHECKSUM_AGG) geri yükleme öncesiyle **birebir aynı**
   S14.150 satır). Bağımsız sayım S21 değer) da aynı. Veritabanı çevrimiçi, çok kullanıcılı; geride geçici test veritabanı yok.
4. Rapor dosyası: `%LOCALAPPDATA%\ParfumERP\backups\tatbikat-raporu-20261130-003935.json`.
5. Ekran, demo verinin **ayrı bir kopyasında** tarayıcıda denendi: Şimdi yedekle → Test et Sbaşarılı) → Geri yükle → Yeniden giriş.
   375 px telefon genişliğinde yatay kaydırma yok. Önizleme kopyası sonra kaldırıldı; kurulu programın veritabanı etkilenmedi.

### Doğrulanmayanlar ve sınırlar

- **Kurulu programa yeni sürüm yüklenmedi.** Yeni kurulum dosyası Aşama 10'da üretilecek. Bu nedenle "güncelleme sırasında otomatik
  yedek" akışı masaüstü kurulum sihirbazında uçtan uca değil, aynı kodu çalıştıran entegrasyon testleriyle doğrulandı.
- **Bulut kopyası:** Program yedeği OneDrive klasörüne kopyalayıp doğrulayabilir; buluta yüklenmesini OneDrive yapar ve program bunu
  doğrulayamaz. OneDrive'ın bu bilgisayarda gerçekten eşitleme yaptığı kontrol edilmedi.
- **Farklı fiziksel disk:** Bu bilgisayarda tek sürücü SC:) var. USB disk ya da ağ klasörü takılıp eklenmeden ikinci fiziksel konum oluşmaz.
- **Docker yapılandırması** S`docker-compose.yml`) bu bilgisayarda Docker kapalı olduğu için çalıştırılmadı.
- **Yedekler şifresiz.** Bulut klasörüne gidecek yedeklerde müşteri ve kullanıcı bilgileri bulunur; şifreleme ayrı bir karar konusu.
- Otomatik yedek **program açıkken** alınır Smasaüstü uygulamasında sunucu pencereyle birlikte kapanır). Mobil erişim için sürekli çalışan
  Windows hizmeti Aşama 4b'de ele alınacak.
