# Teknik kararlar

Her karar kısa bağlamı, seçilen yolu ve sonucunu içerir.

## K-01 · .NET 10 (istenen: .NET 8)
- **Bağlam:** Görev .NET 8 istiyordu. Ortamda .NET 8 SDK yoktu (10.0.301 kurulu). .NET 8'in desteği Kasım 2026'da bitiyor.
- **Karar:** .NET 10 (LTS, Kasım 2028'e kadar destekli). API ve kod .NET 8 ile büyük ölçüde uyumludur.
- **Sonuç:** Daha uzun destek, EF Core 10. Hedef çerçeveyi düşürmek yalnız proje dosyalarında `net10.0 → net8.0` ve paket sürümleri değişikliği gerektirir.

## K-02 · SQL Server 2022 Docker'da
- **Bağlam:** Yerelde SQL Server kurulu değildi; kurulumu makineye bağımlı hale getirmek istemedik.
- **Karar:** `docker compose` ile SQL Server 2022 (Express varsayılan, `MSSQL_PID` ile değiştirilebilir), kalıcı birim, sağlık kontrolü.
- **Sonuç:** Tek komutla veritabanı; aynı dosya tüm sistemi (api + web) de ayağa kaldırır.

## K-03 · Lot bazlı stok + FEFO + değiştirilemez hareket defteri
- **Bağlam:** Parfüm hammaddelerinin ve mamulün son kullanma tarihi var; geri çağırma için parti izlenebilirliği şart.
- **Karar:** Bakiye (`Stock`) + lot (`StockLot`) + hareket (`StockMovement`) üçlüsü. Her çıkış FEFO ile lotlardan düşer ve kalemde
  hangi lottan ne kadar düştüğü saklanır.
- **Sonuç:** Gerçek satış maliyeti (düşülen lotların maliyeti), parti → müşteri izlenebilirliği, SKT'si geçmiş lotun otomatik dışlanması.
  Tutarlılık 11 SQL kontrolüyle ve entegrasyon testleriyle doğrulanır.

## K-04 · Ağırlıklı ortalama malzeme maliyeti, gerçek lot maliyetiyle satış maliyeti
- **Karar:** Reçete maliyeti için malzemenin ağırlıklı ortalama maliyeti; üretim ve satış maliyeti için tüketilen lotların gerçek maliyeti.
- **Sonuç:** Reçete ekranında güncel tahmin, raporlarda gerçekleşen maliyet. İkisi arasındaki fark üretim ekranında görünür.

## K-05 · İyimser eşzamanlılık + işlem içi belge numarası
- **Karar:** Stok/lot/kasa satırlarında `RowVersion`; çakışmada işlem yeniden denenir. Belge numaraları sayaç tablosunda
  `MERGE WITH (HOLDLOCK)` ile aynı işlem içinde üretilir.
- **Sonuç:** Kilit beklemesi olmadan doğru stok; numara boşluğu ve çakışması yok (14 eşzamanlı satış testi).

## K-06 · JWT bellekte + döndürülen yenileme anahtarı httpOnly çerezde
- **Karar:** Erişim anahtarı 30 dk ve yalnız bellekte (XSS ile kalıcı çalınamaz); yenileme anahtarı `httpOnly`, `SameSite=Strict`,
  `/api/auth` yolunda çerez, veritabanında özet. Her kullanımda döndürülür; eski anahtarın tekrar kullanımı tüm oturumları kapatır,
  aynı anahtarla 30 sn içinde gelen eşzamanlı istekler (iki sekme) tolere edilir.
- **Sonuç:** Sayfa yenilemede oturum korunur; API ve SPA aynı origin'den sunulur (Vite vekili / nginx).

## K-07 · Alış fiyatları satın alma yetkilisine açık, ürün maliyeti ayrı yetki
- **Bağlam:** Depo rolü satın alma yapar ama maliyet/kâr görmemeli; önceki sürüm alış birim fiyatını 0 döndürüyor, toplamları ise gösteriyordu (tutarsız).
- **Karar:** Alış belgesindeki fiyatlar belgeyi işleyenin göreceği bilgidir (`purchasing.view`); ürün/malzeme birim maliyeti, stok değeri,
  kâr ve marj `costs.view` ile korunur.

## K-08 · Demo veri = gerçek servislerle simülasyon
- **Karar:** Demo veriler doğrudan tabloya yazılmaz; 182 günlük bir işletme takvimi gerçek servislerden (ilgili rolün kimliği ve o günün
  saatiyle) geçirilir. Başarısız sevkiyat yeniden denenir, olmazsa eldeki stokla kısmi sevk edilir.
- **Sonuç:** Demo verisi iş kurallarının kendisiyle tutarlıdır (tutarlılık kontrolleri 0 ihlal).

## K-09 · Rapor = tek tablo modeli
- **Karar:** Her rapor `ReportTable` (kolon tipleri, satırlar, toplamlar, isteğe bağlı grafik) döndürür; ekran, Excel (ClosedXML) ve
  PDF (MigraDoc) aynı veriden üretilir. Maliyet yetkisi yoksa kolonlar ve maliyet grafikleri sunucuda çıkarılır.

## K-10 · Asistan önce kural tabanlı, dil modeli isteğe bağlı
- **Karar:** Türkçe niyet eşleme + veritabanı araçları. `Ai__Provider=Anthropic` verilirse Claude yalnız bu araçlardan gelen veriyle cevap üretir.
  Eşleşmeyen soruda asistan tahmin yürütmez.
- **Sonuç:** API anahtarı olmadan da çalışır; uydurma veri üretmez.

## K-11 · Entegrasyonlar arayüz + demo sağlayıcı
- **Karar:** Fatura, e-posta, kargo, ödeme için arayüzler ve yalnız kayıt tutan demo sağlayıcılar. Gerçek banka/ödeme/e-fatura/SMS/kargo işlemi yapılmaz.

## K-12 · Ön yüzde next-themes yerine yerel tema sağlayıcı
- **Bağlam:** `next-themes` React 19'da istemci tarafında `<script>` render ettiği için konsol hatası üretiyordu.
- **Karar:** 60 satırlık yerel `ThemeProvider` + index.html'de ilk boyama betiği (koyu temada beyaz yanıp sönme olmaz).

## K-13 · Windows masaüstü paketi: tek exe, LocalDB, WebView2, süreç içi sunucu
- **Bağlam:** İşletme kullanıcısı için Docker / .NET / SQL Server kurmak çok zor; "tek tuşla kur ve başlat" istendi.
- **Karar:**
  - Kendi .NET çalışma zamanını taşıyan tek exe (`ParfumERP.exe`, ~75 MB). Kurulum klasörü dışından açılınca kurulum sihirbazı,
    kurulum klasöründen açılınca uygulama, `--uninstall` ile kaldırma olarak çalışır.
  - Sunucu (web API ile aynı `ErpHost` kodu) masaüstü sürecinde, yalnız `127.0.0.1`'e açık çalışır; arayüz WebView2 penceresinde açılır.
    Pencere kapanınca sunucu durur.
  - Veritabanı **SQL Server Express LocalDB**. SQLite'a geçmek MERGE, rowversion ve decimal toplamları gibi SQL Server'a özgü
    davranışları bozacaktı. Veritabanı dosyaları uygulamanın veri klasöründe durur.
  - LocalDB, Microsoft'un kalıcı yönlendirme bağlantılarındaki SQL Express önyükleyicisiyle indirilir (2022 → 2025 → 2019 yedekli).
    Önyükleyicinin ve MSI'nin Microsoft imzası WinVerifyTrust ile doğrulanır. Önyükleyici yönetici izni istediği için indirme ve kurulum
    tek bir yönetici işleminde yapılır (kullanıcı bir kez onay verir).
  - Uygulama kullanıcı klasörüne kurulur (Program Files değil); yönetici onayı gereken tek adım LocalDB'dir.
- **Sonuç:** Kullanıcı yalnız "Kur ve Başlat"a basar; LocalDB yoksa bir kez "Evet" der. Kod imzalama sertifikası olmadığı için
  SmartScreen uyarısı çıkabilir; ticari dağıtım için EV kod imzalama sertifikası önerilir.

## K-14 · Yedekleme: SQL Server'ın kendi yedeği + doğrulama + geri yükleme testi; yedeksiz güncelleme yok
- **Bağlam:** Her kurulum güncellemesi veritabanını otomatik dönüştürüyor (migration) ama öncesinde yedek alınmıyordu. İşletme
  "yedek alınamazsa güncelleme başlamasın, veriler hiçbir koşulda silinmesin" istedi.
- **Karar:**
  - `BACKUP DATABASE … WITH COPY_ONLY, CHECKSUM` (LocalDB dahil çalışır; COPY_ONLY dış yedek zincirini bozmaz) → `RESTORE VERIFYONLY`
    → SHA-256 → yanında JSON bilgi dosyası. Bilgi dosyası olmayan .bak yarım sayılır. Yedek ayarları ve durum veritabanında değil
    yedek klasöründe tutulur (veritabanı bozuksa da okunabilsin).
  - "Sağlam" = geçici veritabanına gerçekten açılabiliyor + `DBCC CHECKDB` temiz + 11 tutarlılık kontrolü 0 ihlal. Tutarlılık
    betiği programa gömülüdür; depodaki `database/scripts` kopyasıyla aynılığı birim testiyle korunur (Docker derleme bağlamı yalnız
    `backend` klasörünü gördüğü için).
  - Geri yükleme sırası değişmez: test → mevcut durumun yedeği → geri yükleme → (hata olursa) önceki duruma otomatik dönüş. Tek
    kullanıcı moduna alma ve RESTORE aynı komut grubunda; işlem sürerken API 503 "bakımda" döner.
  - `DatabaseInitializer` bekleyen migration görürse önce yedek ister; alınamazsa `DatabaseUpdateBlockedException` ile durur.
    Yedekleme hiç yapılandırılmamışsa da durur (`Backup:RequiredBeforeMigration=false` yalnız geliştirme içindir).
  - Bulut kopyası için API anahtarı tutmak yerine eşitleme klasörü (OneDrive vb.) kullanılır; program yalnız klasöre kopyalandığını
    doğrulayabildiğini açıkça söyler. Yedek şifreleme bu aşamada yok (SQL Server Express yedek şifrelemesini desteklemiyor; anahtar
    yönetimi ayrı karar gerektirir).
- **Sonuç:** 11 entegrasyon + 22 birim testi; gerçek kurulum veritabanında tatbikat testi (54 tablo, içerik özetleri birebir aynı).
