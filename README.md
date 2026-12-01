# Parfüm ERP

Parfüm üreten ve perakende + toptan satan bir işletme için uçtan uca ERP / POS:

**Hammadde → Reçete → Üretim → Parti (batch) → Mamul stok → Perakende / Toptan satış → Stok düşümü → Cari → Tahsilat → Kâr → Rapor**

Her ekran gerçek veritabanına bağlıdır; sahte veri veya işlevsiz düğme yoktur. Demo kurulumu seçilirse ilk açılışta 6 aylık gerçekçi
bir işletme geçmişi (üretim, satın alma, 700+ satış, toptan siparişler, tahsilatlar, iadeler) gerçek iş servisleri üzerinden simüle edilir.
Müşteri kurulumunda demo verisi varsayılan olarak kapalıdır.

---

## İçindekiler

- [Windows masaüstü uygulaması (tek tuşla kurulum)](#windows-masaüstü-uygulaması-tek-tuşla-kurulum)
- [Hızlı başlangıç](#hızlı-başlangıç)
- [Demo hesapları](#demo-hesapları)
- [Modüller](#modüller)
- [Mimari](#mimari)
- [Testler](#testler)
- [Yapılandırma](#yapılandırma)
- [Güvenlik](#güvenlik)
- [Yedekleme ve geri yükleme](#yedekleme-ve-geri-yükleme)
- [Entegrasyonlar (demo modu)](#entegrasyonlar-demo-modu)
- [Klasör yapısı](#klasör-yapısı)
- [Sorun giderme](#sorun-giderme)

Ayrıntılı belgeler: [Mimari](docs/ARCHITECTURE.md) · [İş kuralları](docs/BUSINESS_RULES.md) · [Kararlar](docs/DECISIONS.md) ·
[API](docs/API.md) · [Ön yüz kuralları](docs/FRONTEND_CONVENTIONS.md)

---

## Windows masaüstü uygulaması (tek tuşla kurulum)

İşletmede kullanmanın en kolay yolu: **tek dosya — `ParfumERP-Kurulum.exe`** (~75 MB). Docker, .NET ya da ayrıca veritabanı
kurmak gerekmez.

1. `ParfumERP-Kurulum.exe`'yi çift tıklayın.
2. **Kur ve Başlat**'a basın. Kurulum şunları sırayla yapar ve bitince uygulamayı açar:
   - sistem kontrolü (64 bit Windows 10/11, boş alan),
   - uygulama penceresi bileşeni **Microsoft Edge WebView2** (Windows 11'de zaten var; yoksa indirir),
   - veritabanı motoru **Microsoft SQL Server Express LocalDB** (yoksa Microsoft'tan indirip kurar; Windows **bir kez** yönetici onayı ister),
   - uygulamayı `%LOCALAPPDATA%\Programs\ParfumERP` klasörüne kopyalar,
   - veritabanını oluşturur, seçiliyse 6 aylık demo işletme verisini üretir (~1,5 dakika),
   - masaüstü + Başlat menüsü kısayolu ve **Uygulamalar ve özellikler** kaydını oluşturur.
3. Sonraki açılışlar masaüstündeki **Parfüm ERP** kısayoluyla (3–5 saniye).

| Konu | Ayrıntı |
|---|---|
| Nasıl çalışır | Uygulama kendi penceresinde açılır; sunucu aynı süreçte ve **yalnız bu bilgisayara açık** (127.0.0.1) çalışır, pencere kapanınca durur |
| Veriler | `%LOCALAPPDATA%\ParfumERP\` altında: `data` (veritabanı dosyaları), `uploads` (görseller), `logs` (günlük), `config.json` |
| Güncelleme | Yeni `ParfumERP-Kurulum.exe`'yi çalıştırın → **Güncelle ve Başlat**; veriler, kullanıcılar ve ayarlar korunur, veritabanı otomatik güncellenir |
| Kaldırma | Ayarlar → Uygulamalar → Parfüm ERP → Kaldır. İsterseniz verileri de siler; LocalDB başka programlar da kullanabileceği için kalır |
| Müşteri kurulumu (önerilen) | Demo seçeneği varsayılan olarak kapalıdır. Boş işletme ve tek yönetici hesabı açılır; güçlü geçici şifre kurulum sonunda bir kez gösterilir ve ilk girişte değiştirilir |
| Demo kurulumu | "Demo verileri ekle" seçeneğini açın: altı aylık örnek işletme verisi ve demo rol hesapları eklenir |
| Güvenlik | İndirilen Microsoft kurulum dosyalarının dijital imzası doğrulanır; imzasız ya da değiştirilmiş dosya çalıştırılmaz |
| SmartScreen uyarısı | Kurulum dosyası kod imzalama sertifikasıyla imzalı olmadığından Windows "Windows bilgisayarınızı korudu" diyebilir: **Ek bilgi → Yine de çalıştır** |

**Kurulum dosyasını üretmek** (geliştirici bilgisayarında, depo kökünden):

```bash
powershell -ExecutionPolicy Bypass -File desktop/build.ps1
```

Çıktı `artifacts/ParfumERP-Kurulum.exe` olur. Yöneticiler için komut satırı seçenekleri: `--install --silent` (sessiz kurulum),
`--install-dir <klasör>`, `--no-demo`, `--no-shortcuts`, `--no-register`, `--connection "<SQL Server bağlantısı>"` (LocalDB yerine
mevcut bir SQL Server), `--uninstall --silent [--delete-data]`, tanılama için `--check-prerequisites`.

---

## Hızlı başlangıç

### Gereksinimler

| Araç | Sürüm | Not |
|---|---|---|
| Docker Desktop | güncel | SQL Server 2022 konteyneri için (tüm sistemi Docker'da çalıştırmak da mümkün) |
| .NET SDK | 10.0 | yalnız yerel geliştirme için |
| Node.js | 22+ (24 önerilir) | yalnız yerel geliştirme için |

### 1) Ortam dosyası

```bash
cp .env.example .env
```

`.env` içindeki `DB_SA_PASSWORD` ve `Jwt__Secret` değerlerini değiştirin (`.env` Git'e girmez).
`ConnectionStrings__Default` içindeki şifre `DB_SA_PASSWORD` ile aynı olmalıdır.

### 2a) Her şeyi Docker'da çalıştırma (en kolay)

```bash
docker compose --profile full up -d --build
```

- Uygulama: **http://localhost:8080**
- İlk açılışta demo veri üretimi ~1,5 dakika sürer (`docker logs -f parfumerp-api`).
- Bu modda `ASPNETCORE_ENVIRONMENT=Production` çalışır: demo kullanıcılar ilk girişte şifre değiştirmek zorundadır.

### 2b) Yerel geliştirme

```bash
# 1. Veritabanı
docker compose up -d db

# 2. API  → http://localhost:5080  (API belgeleri: http://localhost:5080/docs)
cd backend
dotnet run --project src/ParfumErp.Api --launch-profile http

# 3. Web → http://localhost:5173  (ayrı terminalde)
cd frontend
npm install
npm run dev
```

Demo veriyi bugüne göre sıfırdan üretmek için (yalnız Development):

```bash
cd backend
dotnet run --project src/ParfumErp.Api --launch-profile http -- --Database:ResetOnStartup=true
```

---

## Demo hesapları

| Rol | E-posta | Şifre | Ne yapabilir |
|---|---|---|---|
| Yönetici | `admin@example.com` | `Admin123!` | Her şey |
| Kasiyer | `cashier@example.com` | `Cashier123!` | POS satışı, iade, müşteri; **maliyet ve kâr göremez** |
| Depo | `warehouse@example.com` | `Warehouse123!` | Stok, mal kabul, transfer, sevkiyat, satın alma |
| Üretim | `production@example.com` | `Production123!` | Reçete, üretim emri, parti |
| Muhasebe | `accounting@example.com` | `Accounting123!` | Cari, tahsilat, ödeme, kasa/banka, fiyat, finansal raporlar |

Bu hazır hesaplar yalnızca demo kurulumu seçilince oluşturulur; giriş ekranındaki rol düğmeleri formu doldurur. Müşteri kurulumunda
yalnızca yönetici hesabı açılır. Geçici şifre kurulum sonunda bir kez gösterilir, yapılandırma dosyasına veya günlüğe yazılmaz ve
ilk girişte değiştirilmesi gerekir.

---

## Modüller

| Alan | Özellikler |
|---|---|
| **Dashboard** | Ciro, kâr, satış, perakende/toptan ciro, stok değeri, kritik stok, bekleyen tahsilat; önceki döneme göre değişim; satış trendi, kanal dağılımı, en çok satan / en kârlı ürünler, son satışlar, üretim, vadeler; akıllı uyarılar. Tarih filtresi: bugün, dün, bu hafta, bu ay, bu yıl, özel aralık |
| **POS (F1)** | Barkod okutma (`3*barkod` çarpanı, koli barkodu), dokunmatik ürün ızgarası, satır/sepet indirimi, hediye, yetkiyle fiyat değiştirme, müşteri seçimi ve hızlı kayıt, müşteriye özel perakende fiyatı, nakit (para üstü) / kart / havale / açık hesap / parçalı ödeme, sepet bekletme, 80 mm fiş, mobilde alt sepet çekmecesi |
| **Satışlar** | Perakende ve toptan satış listeleri (dönem özeti sunucudan), satış detayı, fiş yazdırma, iade (sağlam → stoğa, hasarlı → fire), iadeler |
| **Toptan siparişler** | Kademe fiyatı + müşteriye özel fiyat (sunucudan canlı), adet veya koli+adet girişi, sonraki kademe ipucu, risk limiti, durum akışı (Taslak → Onaylandı → Hazırlanıyor → Hazır → Sevk → Teslim), kısmi sevk, sevkiyatla oluşan toptan satış belgesi, tahsilat |
| **Ürünler** | Parfüm + boyut varyantları (SKU, barkod, perakende/toptan fiyat, KDV, koli içi adet, kritik stok), EAN-13 üretme ve SVG barkod/etiket yazdırma, görsel, stok/parti/fiyat/maliyet geçmişi |
| **Hammadde & ambalaj** | Esans, alkol, fiksatör, şişe, pompa, kutu, etiket; birim dönüşümü (ml/L/g/kg, yoğunlukla hacim↔kütle), lot/SKT, tüketim tahmini, tedarikçi fiyatları |
| **Reçeteler** | Versiyonlu reçete (BOM), canlı maliyet, versiyon karşılaştırma, aktif versiyon seçimi |
| **Üretim** | Canlı ihtiyaç önizleme, "Üretim için yeterli hammadde bulunmuyor." uyarısı + eksik listesi, en fazla üretilebilir adet, emir başlat/tamamla/iptal, parti numarası `PRF-2026-00001`, gerçek parti maliyeti |
| **Partiler** | Geriye izleme (hangi lot/tedarikçi) ve ileriye izleme (hangi satış/müşteri) — geri çağırma senaryosu |
| **Stok** | Depo bazında stok, kritik stok, tahmini yeterlilik (geçmiş tüketime dayalı, "tahmini" etiketli), değiştirilemez hareket defteri (önce → sonra), lot/SKT takibi, stok belgeleri (açılış, transfer, fire, numune, hediye, sayım/düzeltme — sayım modu farkı kendisi hesaplar), depolar |
| **Müşteriler** | Perakende/toptan, segment (VIP, sadık, riskli…), analitik (ciro, sıklık, ortalama sepet, en çok aldığı ürünler, aylık grafik), ekstre, özel fiyatlar |
| **Cari & finans** | Cari hesaplar + yaşlandırma, tahsilat (vadeye göre FIFO veya seçili belgelere dağıtım, avans), tedarikçi ödemesi, kasa/banka (gelir/gider fişi, virman, ters kayıt), cari hareketler |
| **Satın alma** | Sipariş, satın alma önerileri (tahmini, karar kullanıcıda), mal kabul (kısmi, lot, SKT), siparişsiz hızlı alım, tedarikçi ekstresi |
| **Raporlar** | 13 rapor (satış özeti, ürün satışları, iadeler, kâr, belge bazlı kâr, maliyet değişimleri, stok değerleme, hammadde tüketimi, üretim, müşteri, alacak yaşlandırma, tedarikçi, tahsilat); Excel ve PDF |
| **Araçlar** | Fiyat hesaplayıcı (marj / markup, KDV, komisyon, yuvarlama, senaryolar — fiyatı kendisi değiştirmez), akıllı asistan (yalnız veritabanından cevap verir, bilmediğinde tahmin yürütmez) |
| **Ayarlar** | Kullanıcılar, roller ve yetki matrisi, fiyat listeleri + kademe editörü (toplu kademe üretimi), sistem ayarları, denetim kaydı (alan bazında eski → yeni) |

**Kısayollar:** `F1` POS · `F2` ürün arama · `F3` müşteri arama · `Ctrl+K` genel arama · `F8` sepeti beklet · `F9` / `Ctrl+Enter` ödeme ·
`Enter` onayla · `Esc` kapat/temizle.

**Kişisel menü:** Sol menüdeki yıldızla sayfaları favorilere ekleyin; favoriler menünün üstünde ve mobil menüde görünür. Üst çubuktaki
**Sayfa rehberi** her erişilebilir ekranın amacını açıklar ve seçilen ekrana götürür.

**Duyarlı tasarım:** masaüstünde kenar menü, tablette daraltılmış menü, telefonda alt menü; tablolar mobilde karta dönüşür. 375 px'ten
1920 px'e kadar yatay kaydırma olmadan test edildi. Açık/koyu tema.

---

## Mimari

```
frontend/  React 19 + TypeScript + Vite + Tailwind 4 + shadcn/ui, TanStack Query/Table, RHF + Zod, Recharts
   │  /api (aynı origin; geliştirmede Vite vekili, Docker'da nginx)
backend/   ASP.NET Core 10 Web API
   ├─ Api             Controller'lar, JWT, yetki filtresi, hata eşleme, demo veri simülasyonu
   ├─ Application     İş servisleri (satış, üretim, stok motoru, cari…), doğrulama (FluentValidation)
   ├─ Infrastructure  EF Core 10 (SQL Server), denetim/zaman damgası kesicileri, Excel/PDF, demo entegrasyonlar, AI
   └─ Domain          Varlıklar, enum'lar, saf hesaplar (belge hesaplayıcı, kademe fiyatı, birim dönüşümü, EAN-13…)
database/  SQL Server 2022 (Docker) + tutarlılık kontrol betiği
```

Ayrıntı: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Neden .NET 10 ve Docker'da SQL Server seçildiği: [docs/DECISIONS.md](docs/DECISIONS.md).

---

## Testler

```bash
# Backend: birim + entegrasyon (entegrasyon için SQL Server konteyneri açık olmalı)
cd backend
dotnet test

# Ön yüz: birim testleri, tip kontrolü, lint, üretim derlemesi
cd frontend
npm test
npm run lint
npm run build
```

| Paket | Sayı | Kapsam |
|---|---|---|
| Backend birim | 70 | Belge hesaplayıcı (KDV dahil/hariç, satır + belge iskontosu, yuvarlama), kademe fiyatı, koli, EAN-13, marj/markup, birim dönüşümü, stok tahmini, lot özeti; yedek saklama kuralı, yedek kimliği güvenliği, kopya doğrulama, gömülü tutarlılık betiğinin depodakiyle aynılığı |
| Backend entegrasyon | 94 | Gerçek SQL Server'da ayrı test veritabanı (`ParfumErp_IntegrationTests`): 17+ adımlı uçtan uca iş senaryosu, rol yetkileri, maliyet gizliliği, oturum yenileme (eşzamanlı sekmeler dahil), doğrulama hataları, görsel yükleme güvenliği, eşzamanlı satışta eksi stok olmaması, tekrarlanan isteğin tek işlenmesi, tüm ekran uçları + raporlar + Excel/PDF, asistan, veritabanı tutarlılık kontrolleri; yedek alma/doğrulama, geri yükleme testi, geri yükleme ve geri dönüş, bozuk yedeğin reddi, kopya klasörleri, "yedek alınamazsa güncelleme başlamaz" kuralı |
| Yedek tatbikatı (isteğe bağlı) | 1 | Gerçek bir kurulumun veritabanında yedek → test → geri yükleme ve tüm tabloların içerik özeti karşılaştırması. Yalnız `PARFUMERP_DRILL_CONNECTION` ve `PARFUMERP_DRILL_BACKUP_DIR` tanımlıyken çalışır: `dotnet test --filter FullyQualifiedName~BackupDrillTests` |
| Ön yüz birim | 14 | POS sepet hesabının backend ile aynı sonucu vermesi, Türkçe sayı girişi/biçimi, EAN-13, fiyat hesaplayıcı |

Entegrasyon testleri `Database:StrictQueries` açık çalışır: sıralanmamış `First`/`Take` gibi belirsiz sonuç verebilecek sorgular hata üretir.

Veritabanı tutarlılığı elle de denetlenebilir: [database/scripts/consistency-checks.sql](database/scripts/consistency-checks.sql)
(11 kontrol; her biri 0 satır döndürmeli — lot toplamı = bakiye, hareket defteri = bakiye, cari = hareketler, kasa = hareketler…).

---

## Yapılandırma

Tüm ayarlar ortam değişkeniyle verilir (`.env`, bkz. [.env.example](.env.example)):

| Değişken | Açıklama |
|---|---|
| `ConnectionStrings__Default` | SQL Server bağlantısı |
| `Jwt__Secret` | En az 32 karakter rastgele değer (üretimde zayıf değerle uygulama açılmaz) |
| `Jwt__AccessTokenMinutes` / `Jwt__RefreshTokenDays` | Oturum süreleri (30 dk / 14 gün) |
| `Seed__DemoData` | Veritabanı boşsa demo işletme geçmişi üretilsin mi |
| `Security__ForcePasswordChangeForSeedUsers` | Demo hesapları ilk girişte şifre değiştirsin mi (üretimde `true`) |
| `Cors__Origins` | Ön yüz adresleri |
| `Ai__Provider` / `Ai__AnthropicApiKey` | Asistan için isteğe bağlı dil modeli (`Anthropic`); boşsa kural tabanlı motor |

Uygulama içi ayarlar (firma bilgileri, KDV oranları, fiş altı, POS deposu, SKT uyarı günü, raf ömrü, vade uyarısı…) **Ayarlar → Sistem**
ekranından yönetilir.

---

## Güvenlik

- Şifreler ASP.NET Core Identity `PasswordHasher` (PBKDF2, kullanıcı başına tuz) ile saklanır; düz metin şifre tutulmaz.
- Şifre kuralı: en az 8 karakter, harf + rakam. 5 hatalı denemede hesap 5 dakika kilitlenir; giriş uçlarında hız sınırı vardır.
- Erişim anahtarı (JWT, 30 dk) yalnız bellekte; yenileme anahtarı `httpOnly`, `SameSite=Strict` çerezde, veritabanında özet olarak
  saklanır ve her kullanımda döndürülür. Eski anahtar tekrar kullanılırsa tüm oturumlar kapanır (eşzamanlı sekmeler için 30 sn tolerans).
- Rol + yetki tabanlı erişim hem API'de (her uç) hem arayüzde uygulanır. Kasiyer maliyet/kâr göremez; bu alanlar API'den `null` döner.
- Tüm veri değişiklikleri denetim kaydına (kim, ne zaman, eski → yeni) yazılır; kayıtlar yumuşak silinir.
- Görsel yüklemede yalnız PNG/JPG/WEBP, dosya imzası doğrulaması, 5 MB sınırı; `/uploads` yanıtlarında `nosniff`.
- Sırlar Git'e girmez (`.env` yok sayılır). Üretimde demo hesapları ilk girişte şifre değiştirmek zorundadır.

---

## Yedekleme ve geri yükleme

**Ayarlar → Yedekleme** ekranı (yalnız Yönetici, `backups.manage` yetkisi).

| Konu | Ayrıntı |
|---|---|
| Güncelleme öncesi | Bekleyen veritabanı güncellemesi (migration) varsa önce yedek alınır ve doğrulanır. **Yedek alınamazsa güncelleme hiç başlamaz**, veriler değişmez |
| Otomatik | Program açıkken son otomatik yedeğin üzerinden 24 saat geçtiyse yedek alınır ve hemen geri yükleme testinden geçirilir |
| Elle | "Şimdi yedekle" düğmesi |
| Doğrulama | SQL Server sağlama toplamı (`BACKUP … WITH CHECKSUM` + `RESTORE VERIFYONLY`) ve dosyanın SHA-256 özeti |
| Geri yükleme testi | Yedek geçici bir veritabanına açılır, `DBCC CHECKDB` ve 11 tutarlılık kontrolü çalışır, geçici veritabanı silinir. Asıl veriye dokunulmaz |
| Geri yükleme | Önce test, sonra mevcut durumun yedeği (alınamazsa başlamaz), sonra geri yükleme. Hata olursa önceki durum otomatik geri yüklenir. Onay için "GERİ YÜKLE" yazılır; işlem sırasında API diğer isteklere "bakımda" yanıtı verir |
| Ek kopyalar | En fazla 5 klasör (USB disk, ağ klasörü, OneDrive / Google Drive klasörü). Her kopya özetle doğrulanır. Bulut gönderimini eşitleme programı yapar |
| Saklama | Otomatik yedeklerin en yeni 30'u (7–365 ayarlanabilir). Güncelleme öncesi, elle ve geri yükleme öncesi yedekler otomatik silinmez |
| Konum | Masaüstü: `%LOCALAPPDATA%\ParfumERP\backups`. Docker: depo kökündeki `backups` klasörü. Kaldırmada "tüm verileri sil" seçilse bile yedek klasörü silinmez |

---

## Entegrasyonlar

Gerçek banka transferi, kart çekimi, e-fatura / e-arşiv, SMS, e-posta veya kargo **yapılmaz.** Sağlayıcılar henüz seçilmedi.

| Alan | Arayüz | Varsayılan | Davranış |
|---|---|---|---|
| Kart POS | `ICardPaymentTerminal` | `NotConfiguredCardTerminal` | Hiçbir çekim yapmaz. Kasada **manuel onay modu**: cihazdan çekim + "cihazda onaylandı" işareti; kayıtlar `CardPaymentTransactions` |
| e-Fatura / e-Arşiv | `IEDocumentProvider` | `NotConfiguredEDocumentProvider` | Belge göndermez. Taslak (ETTN) hazırlanır, eksik bilgiler listelenir; resmî numara yalnız entegratör kabulünde yazılır |
| e-posta | `IEmailProvider` | Demo | Yalnız `IntegrationLog` kaydı |
| Kargo | `IShippingProvider` | Demo | `DEMO…` takip numarası; gerçek gönderi oluşturulmaz |

Gerçek sağlayıcı eklemek için ilgili arayüzü uygulayıp `Infrastructure/DependencyInjection.cs` içindeki kaydı değiştirmek yeterlidir.
Gereken bilgiler için `docs/TESLIM_RAPORU.md` › "Sizden beklenenler".

---

## Klasör yapısı

```
backend/
  src/ParfumErp.Domain/          Varlıklar, enum'lar, saf hesaplar
  src/ParfumErp.Application/     Features/<Modül>/ servisler + modeller + doğrulayıcılar
  src/ParfumErp.Infrastructure/  EF Core, migration'lar, kesiciler, rapor dışa aktarım, demo entegrasyonlar
  src/ParfumErp.Api/             Controller'lar, güvenlik, demo veri simülasyonu (Seeding/)
  tests/                         UnitTests, IntegrationTests
desktop/
  ParfumErp.Desktop/             Windows masaüstü uygulaması + kurulum sihirbazı (aynı exe; WinForms + WebView2)
  build.ps1                      Kurulum dosyasını üretir (artifacts/ParfumERP-Kurulum.exe)
frontend/
  src/app/                       Router, yetki korumaları
  src/components/                Kabuk, tablo, form alanları, grafik kiti, ödeme diyalogları, fiş
  src/pages/<modül>/             Ekranlar (+ modüle özel bileşenler)
  src/services, src/types        API istemcisi ve tipler (backend DTO'larıyla birebir)
database/scripts/                Tutarlılık kontrolleri
docs/                            Mimari, iş kuralları, kararlar, API, ön yüz kuralları
```

---

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| API "veritabanına bağlanılamadı" diye bekliyor | `docker compose up -d db` ve `.env` içindeki şifrelerin eşleştiğini kontrol edin |
| Ekranda "Oturumun süresi doldu" | Veritabanı sıfırlandıysa normaldir; tekrar giriş yapın |
| `dotnet test` derlemesi "dosya kullanımda" hatası veriyor | Çalışan API `ParfumErp.Api.dll`'i kilitler: API'yi durdurun ya da `dotnet test -p:OutDir=<geçici klasör>` kullanın |
| Windows PowerShell 5.1'de Türkçe karakterler bozuluyor | Dosyaları UTF-8 düzenleyiciyle açın; betiklerde `Set-Content -Encoding utf8` kullanın |
| Masaüstü kurulumu "SQL Server LocalDB kurulamadı" diyor | İnternet bağlantısını ve yönetici onayını kontrol edip **Tekrar dene**; olmazsa hata mesajındaki elle kurulum adımını izleyin. Ayrıntı: `%LOCALAPPDATA%\ParfumERP\logs` |
| Masaüstü uygulaması açılmıyor | Açılış ekranındaki **Günlüğü aç** hatayı gösterir; `ParfumERP.exe --check-prerequisites` önkoşulları listeler |
| PDF'te Türkçe karakter yok | Linux'ta `fonts-dejavu-core` kurulu olmalı (Docker imajında kurulu) |
| "Veritabanı yedeği alınamadığı için güncelleme başlatılmadı" | Verileriniz değişmedi. Mesajdaki nedeni (disk dolu, klasör izni…) giderip programı yeniden açın; güncelleme yedek alındıktan sonra kendiliğinden yapılır |
| Yerel geliştirmede "yedekleme yapılandırılmamış" | `.env` içinde `Backup__Directory` ve `Backup__ServerDirectory` satırlarını açın (bkz. `.env.example`) |
