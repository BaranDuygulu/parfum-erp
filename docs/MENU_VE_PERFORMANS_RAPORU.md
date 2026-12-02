# Menü Yenilemesi ve Düşük Donanım Optimizasyonu — Değişiklik Raporu

Tarih: 02.12.2026 · Dal: `revizyon/asama-2a-yedekleme` · Commit'ler: `6e09a21`, `7830d4c`, `d966230` (yerel; **GitHub'a push yapılmadı**)
Kurulum dosyası: `artifacts\AltayliParfume-Kurulum-v2.0.0.exe` · ürün sürümü `2.0.0+d966230` · SHA-256
`C92DE9F1090FBF82CC3B87E0007E6DB6024F26037B644A9E7202B6225EFB2398` (`.sha256` dosyası güncel).

## 1. Sol menü

### Önce / sonra

| | Önce | Sonra |
|---|---|---|
| Üst seviye satır | 15 başlık, açılınca ~40 bağlantı (iç içe) | 17 öğe, 4 kategori başlığı; iç içe yapı yok |
| İlgili ekranlar | Ayrı ayrı menü satırları | Öğenin içinde **sekme** (ör. Stok: Durum · Hareketler · Kritik · Lot/SKT · Sayım/Fire/Numune) |
| 1366×768 dizüstü (kullanılabilir ~690 px) | Bir grup açıkken alttaki öğeler taşıyor, kaydırma gerekiyor | Tüm menü kaydırmasız sığıyor (alçak ekranda otomatik sıkışık satır) |
| 1024×768 | Menü yalnız simge, genişletilemiyordu | Varsayılan simge modu, üst çubuktan genişletilebilir; yatay kaydırma yok |
| Daraltılmış mod | Grup simgesi ilk ekrana gidiyordu, ipucunda yalnız ad | İpucunda ad + o öğenin ekranları |
| Depo transferi | "Fire / Transfer / Sayım" menüsü, "Fire / transfer kaydı" hızlı işlemi | Kaldırıldı → "Sayım / Fire / Numune" |

Ekran görüntüleri: `docs/ekran-goruntuleri/menu-performans/`
`01-eski-menu-1366x768-stok.jpg` · `02-yeni-menu-1366x768-stok-sekmeler.jpg` · `03-yeni-menu-daraltilmis-ipucu.jpg` ·
`04-yeni-menu-1024x768-satis-sekmeler.jpg` · `05-pos-1366x768.jpg`

### Yeni yapı

| Kategori | Öğe (sekmeler) |
|---|---|
| (üst) | Ana Sayfa · **Satış Yap (POS)** F1 · Raporlar (Tüm Raporlar, Satış, Kâr, Stok, Aracı, Müşteri, Tedarikçi) |
| Satış | Satış Geçmişi (Perakende, Toptan, e-Fatura/e-Arşiv) · Toptan Siparişler · **Aracılı Satış** · İadeler |
| Ürün ve Stok | Ürünler (Ürünler, Kategoriler, Markalar) · Barkod ve Etiket (Etiket Yazdırma, Barkod İçe Aktarma) · Stok (5 sekme) · Satın Alma (Siparişler, Alış Geçmişi) · *Üretim ve Reçeteler* · *Hammadde ve Ambalaj* |
| Cari ve Finans | Müşteriler (Perakende, Toptan/Bayi) · Tedarikçiler · Cari Hesaplar (Hesaplar, Hareketler) · Kasa, Tahsilat, Ödeme (Tahsilatlar, Ödemeler, Kasa ve Banka, Kart İşlemleri) |
| Yönetim | Kullanıcılar ve Yetkiler (Kullanıcılar, Roller) · Ayarlar (Şirket ve Sistem, Fiyat Listeleri, Yedekleme, Denetim Kaydı) · *Araçlar* |

*İtalik:* yalnız Ayarlar › Sistem › "Gelişmiş modüller" açıkken görünür (önceki karar korundu; veri ve ekranlar her durumda duruyor).

- Her ekran menüde **tam bir kez** var (otomatik test: 44 liste ekranının hepsi). Hiçbir ekran ya da işlev kaldırılmadı; yalnız yerleri değişti.
- Yetkisi olmayan öğe ve sekme gösterilmez (testli). Kategori açık/kapalı durumu ve daraltma tercihi bilgisayarda hatırlanır.
- "Hızlı İşlemler": ayrı sayfa yerine üst çubuktaki **+ Yeni** menüsü (mevcut) kullanılıyor; tekrar menü oluşturulmadı.
- Favoriler, Ctrl+K arama, sayfa rehberi ve mobil alt menü yeni yapıya uyarlandı.

## 2. Depo transferi temizliği

| Madde | Durum |
|---|---|
| Transfer ekranı/modu, menüsü, hızlı işlemi, filtreleri, açıklama metinleri | Kaldırıldı (stok belgesi penceresinde transfer türü ve modu yok; hareket ve belge filtrelerinde transfer yok) |
| Transfer oluşturma API'si | Zaten reddediliyordu (`a7f8ab7`); doğrulayıcı + servis koruması yerinde bırakıldı |
| Depo seçimi gerektiren alan | Hiçbir ekranda yok (satın alma/POS'ta gizli alanlar her zaman merkez depoya çözülür) |
| Eski transfer kayıtları | **Korundu, salt okunur arşiv:** "Eski depo transferi (arşiv)", "Eski transfer girişi/çıkışı (arşiv)" etiketiyle listelenir; detayda kaynak → hedef gösterilir |
| Kullanılmayan veritabanı alanı | `Intermediaries.WarehouseId` kaldırıldı (migration `RemoveIntermediaryWarehouse`; alan doluysa **durur, hiçbir şey silmez**; öncesinde otomatik yedek) |
| Bilerek korunan alanlar | `Warehouses` tablosu, `StockDocuments.TargetWarehouseId`, `StockMovements/StockLots/Stock/Sales/... .WarehouseId`, `ProductionOrders.Source/TargetWarehouseId`: geçmiş kayıtlar (örnek veride 25 transfer belgesi, 482 transfer hareketi) bunlara bağlı. Silmek veri kaybı / geçmiş bozulması demek; tek depo ile zararsızlar |
| Aracıya satış | **Dokunulmadı:** merkez depodan bir kez düşer, aracının elindeki ürün artar, aracının sonraki satışı merkez stoğu etkilemez (12 aracı testi geçiyor) |

## 3. Performans iyileştirmeleri

**Veritabanı / sunucu** (sonuç değişmedi: eski ve yeni kod aynı veride 13 yanıtın 13'ünde **birebir aynı** JSON üretti)
- Kritik stok, uyarılar ve ana sayfa: ürün başına alt sorgu (1.000 ürün → 1.000 alt sorgu) yerine gruplanmış tek sorgu.
- Stok listesi/özeti: bellekte her ürün için tüm listeleri tarama (~3 milyon karşılaştırma) yerine sözlük.
- Satış listesi ve ana sayfa adet toplamı: satış başına alt sorgu yerine tek birleştirme.
- Genel arama: rakam içermeyen aramada satış tablosu taranmaz (satış/fatura numaraları rakamlıdır).
- SQL Server eksik indeks önerisi vermedi; yeni indeks eklenmedi.

**Arayüz**
- Açılış paketi 739 KB → ~455 KB: giriş ekranı, zorunlu şifre değiştirme, Ctrl+K arama ve sayfa rehberi ilk kullanımda yüklenir (zod, form ve tarih seçici kütüphaneleri açılıştan çıktı).
- Modal arkasındaki tam ekran bulanıklık ve yarı saydam bulanık çubuklar kaldırıldı (eski ekran kartlarında pahalı).
- Windows'ta "animasyon efektleri" kapalıysa tüm geçişler kapanır.
- `/assets` dosyaları kalıcı önbellekte (her açılışta yeniden okunmaz, derlenmiş kod önbelleği kullanılır); `index.html` her seferinde doğrulanır.

**Masaüstü**
- ReadyToRun (önceden derlenmiş kod): sonraki açılışlar ~%35 hızlı. Bedeli: kurulum dosyası 75,6 → 121,5 MB, geçici çıkarma klasörü 165 → 295 MB.
- Eski sürümlerin geçici çıkarma klasörleri (`%TEMP%\.net\ParfumERP\…`, sürüm başına 150–300 MB) artık temizleniyor; önceden her güncellemede birikiyordu. Bu bilgisayarda 8 eski klasör (~327 MB) silindi.
- Eşzamanlı GC kapalı + `ConserveMemory`; pencere simge durumundayken WebView2 düşük bellek hedefi.
- LocalDB bellek üst sınırı: ≤ 4,5 GB RAM'de 512 MB, ≤ 8,5 GB'de 1 GB (yalnız sınır hâlâ varsayılan "sınırsız" ise; elle ayarlanmışa ve büyük bilgisayara dokunulmaz). Ayrı bir test LocalDB örneğinde doğrulandı; sizin `MSSQLLocalDB` örneğinize dokunulmadı.
- Otomatik günlük yedek açılıştan 2 değil 5 dakika sonra (açılış yoğunluğuyla çakışmasın).

## 4. Ölçümler

**Test bilgisayarı (gerçek):** Intel Core Ultra 7 255HX (20 çekirdek), 15,4 GB RAM, NVMe SSD, Windows 11. Veri: v1.0.4 demo yedeğinin kopyası
+ API üzerinden eklenen **1.000 ürün ve 10.000 satış** (toplam 10.728 satış, 23.952 stok hareketi, 208 MB veritabanı). Kurulu programınıza ve
gerçek `ParfumErp` veritabanına dokunulmadı (ayrı klasör, ayrı veri kökü, kopya veritabanı).

### 4.1 Sunucu uçları (ms, aynı veri; "sıcak" = 5 tekrar ortalaması)

| Uç | Önce (soğuk / sıcak) | Sonra (soğuk / sıcak) |
|---|---|---|
| Ana sayfa | 1.444 / **233** | 1.285 / **102** |
| Uyarılar | 119 / **110** | 55 / **50** |
| Satış listesi 1. sayfa | 293 / **81** | 261 / **41** |
| Satış listesi 200. sayfa | 105 / 115 | 80 / 79 |
| Stok listesi | 332 / **112** | 275 / **50** |
| Stok özeti | 132 / **102** | 78 / **50** |
| Stok değeri raporu | 203 / 90 | 160 / 70 |
| Stok hareketleri (1. / 500. sayfa) | 125 / 11 · 36 / 35 | 120 / 11 · 52 / 35 |
| Ürünler, müşteriler, cari, kasa listeleri | 13–16 | 14–22 (fark ölçüm gürültüsü içinde) |
| 1 yıllık satış / kâr / kanal raporları | 4–7 | 5–9 |
| **6 ekran aynı anda** (tur başına) | **233** | **98** |

En pahalı sorgular (SQL Server istatistiği, önce): kritik stok ~108 ms / 57.000 okuma; satış özeti ~108 ms / 65.000 okuma.

### 4.2 Masaüstü uygulaması (WebView2 içinde gerçek arayüz, otomatik gezinti: giriş → ana sayfa → 10 ekran)

| Ölçüm | Önce (`6b53aec`) | Sonra (`6e09a21`/`7830d4c`/`d966230`) |
|---|---|---|
| Açılış — sonraki açılışlar (arayüz yüklendi) | 3,0 – 3,05 sn | **1,87 – 2,27 sn** |
| Açılış — kurulumdan sonraki ilk açılış (boş profil) | 5,6 sn | 7,2 – 7,8 sn (**daha yavaş**: büyük dosyanın bir kerelik açılması) |
| Girişten sonra ana sayfanın dolması | 601 – 790 ms (ilk: 1.452) | **407 – 623 ms** (ilk: 1.027 – 1.205) |
| Ekran geçişleri (10 ekran) | 101 – 351 ms | 101 – 350 ms (değişmedi; zaten hızlı) |
| RAM, 10 ekran sonrası (tüm süreçler, çalışma kümesi) | 766 – 795 MB | 769 – 797 MB |
| RAM, 10 ekran sonrası (özel bellek) | 696 – 706 MB | **630 – 660 MB** |
| RAM, boşta (özel bellek, tüm süreçler) | 507 – 515 MB | 404 – 573 MB (değişken) |
| Program süreci (sunucu) özel belleği | 81 – 101 MB | 106 – 110 MB (ReadyToRun kodu) |
| JavaScript yığını | 15 – 25 MB | 15 – 24 MB |
| CPU, boşta (60 sn) | 0,4 – 0,45 CPU-sn/dk (≈ tek çekirdeğin %1'i) | 0,4 – 0,7 CPU-sn/dk |
| LocalDB (`sqlservr.exe`) | ayrı süreç; ölçüm anında 142 MB çalışma kümesi, sınır: sınırsız | ≤ 8 GB RAM'de 512 MB / 1 GB sınır |

Bellek dağılımı: ~770 MB'ın ~500 MB'ı WebView2'nin 6–7 sürecidir (Edge altyapısı); program sunucusu ~245 MB çalışma kümesi.

### 4.3 Yapılamayan testler (iddia edilmiyor)

| Senaryo | Durum |
|---|---|
| 4 GB RAM bilgisayar | **Test edilmedi.** Tahmin (gerçek ölçüm değildir): program ~650 MB + LocalDB ≤ 512 MB + Windows 10/11 (~1,5–2 GB) ≈ 2,7–3,2 GB → çalışabilir, ama aynı anda tarayıcı vb. açıksa disk takası beklenir |
| 8 GB RAM bilgisayar | **Test edilmedi.** Tahmin: rahat çalışır |
| HDD | **Test edilmedi.** İlk açılışta 121 MB'lık dosyanın açılması (~295 MB yazma) HDD'de belirgin sürebilir; sonraki açılışlar etkilenmez |
| Yavaş / eski işlemci | **Test edilmedi.** Ölçümler hızlı bir işlemcide; sorgu ve JIT kazançları yavaş işlemcide oransal olarak daha büyük olmalı (tahmin) |
| Gerçek 1366×768 / 1024×768 ekran | Tarayıcı emülasyonunda doğrulandı (görev çubuğu payı için 690 px yükseklik kullanıldı); gerçek düşük çözünürlüklü monitörde **test edilmedi** |
| Soğuk Windows dosya önbelleği | Ölçülmedi (yeniden başlatmadan önbellek boşaltılamadı) |

## 5. Testler

- Arka uç: birim **87/87**; entegrasyon **128 geçti, 0 başarısız, 1 atlandı** (isteğe bağlı gerçek veritabanı tatbikatı). Yeni: kullanılmayan aracı deposu alanının kaldırıldığı ve arşiv alanlarının korunduğu testi.
- Ön yüz: **30/30** (yeni: menü yapısı — her ekran bir kez, yetki filtresi, gelişmiş modüller, transfer metni yok, detay sayfası etkinliği, giriş yönlendirmesi). TypeScript ve oxlint temiz; `vite build` başarılı.
- Eski/yeni API karşılaştırması: 13/13 yanıt birebir aynı (ana sayfa, uyarılar, stok listeleri, satış listeleri, arama).
- Yükseltme testi (v1.0.4 demo yedeğinin kopyası, son kod): 9 migration'dan önce yedek alındı ve doğrulandı; 48 eski tablonun satır sayısı birebir aynı; değişenler beklenen eklemeler; tek depo birleştirmesinin 66+66 hareketi net sıfır.
- Ekran kontrolü: 36 ekran tek tek açıldı (1024×690), hata yok; POS 1366×690'da kaydırmasız.

## 6. Bilinen sınırlar ve kararlar

- **ReadyToRun takası:** kurulum dosyası 121,5 MB, kurulumdan sonraki ilk açılış ~2 sn daha uzun; günlük açılışlar ~1 sn kısa. İstemezseniz tek satırla geri alınabilir.
- 690 px'ten alçak pencerede ya da "Gelişmiş modüller" açıkken menü kaydırma isteyebilir (kategoriler kapatılabilir).
- **Fiyat Hesaplama** (elle girilen maliyet/marjla senaryo) eski bir araçtır, yalnız "Gelişmiş modüller" açıkken görünür, ürünlere otomatik uygulanmaz.
  Yeni bir maliyet / kâr marjı hesaplama özelliği **eklenmedi**. Tamamen kaldırılmasını isterseniz belirtin.
- Ölçüm sırasında yanlış klasörde çalıştırılan bir `npx tsc` komutu npm'deki eski, kullanım dışı `tsc@2.0.4` yer tutucu paketini indirip çalıştırdı (yalnız uyarı yazdı; projeye eklenmedi).
