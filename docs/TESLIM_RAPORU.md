# Altaylı Parfüme v2.0.0 — Teslim Raporu

Tarih: 01.12.2026 · Dal: `revizyon/asama-2a-yedekleme` · Temel: v1.0.4 (`1db8f27`) · **GitHub'a push yapılmadı, canlıya dağıtım yapılmadı, gerçek ödeme yapılmadı.**

## 1. Tamamlanan fazlar

| Faz | İçerik | Durum | Commit |
|---|---|---|---|
| 2a | Yedekleme güvenlik ağı (migration öncesi zorunlu yedek, elle yedek/geri yükleme, doğrulama, geri yükleme testi, kopya klasörleri) | ✅ | `38cf46f` |
| 2 | Altaylı Parfüme kimliği, premium arayüz, sade menü (gelişmiş modüller gizlenebilir, veri silinmez) | ✅ | `cf11b9f` |
| 3 | Kolay POS: referans fiyat, fiyat değişikliği denetim kaydı, ters kayıtlı satış iptali, harfli barkod, tanımsız barkod eşleştirme | ✅ | `acd3b8c` |
| 4 | İki satıcının finansal ayrımı, aracı yönetimi, mobil aracı portalı (çevrimdışı giden kutusu) | ✅ | `e2a8fcb` |
| 5 | Eski barkod içe aktarma (Excel/CSV), etiket şablonları, Xprinter için sürücü/TSPL yazdırma | ✅ yazılım · ⚠️ donanımda doğrulanmadı | `3b9091c` |
| 6/8 | Kart POS adaptörü + manuel onay modu, kart işlemleri ve iade takibi | ✅ altyapı · ⚠️ banka bağlı değil | `f7df528` |
| 9 | e-Fatura / e-Arşiv adaptörü: taslak, ETTN, durum takibi, eksik bilgi listesi | ✅ altyapı · ⚠️ entegratör bağlı değil | `f7df528` |
| 10 | Raporlar: doğrudan/aracı ayrımı, aracı raporu, kart ödemeleri; ilk kurulum sihirbazı | ✅ | `f86673d` |
| 7/11 | Arka plan sunucusu, uzaktan erişim belgesi, sürümlü kurulum dosyası, kılavuz | ✅ · ⚠️ tünel test edilmedi | `060478f` |
| — | Teslim raporu, kılavuz güncellemesi | ✅ | son commit (git log) |

## 1b. Ek teslim (02.12.2026 akşam): yeni menü + düşük donanım optimizasyonu + depo transferi temizliği

Ayrıntılar, ölçümler ve eski/yeni menü görüntüleri: [`MENU_VE_PERFORMANS_RAPORU.md`](MENU_VE_PERFORMANS_RAPORU.md).
Güncel kurulum dosyası: `artifacts\AltayliParfume-Kurulum-v2.0.0.exe`, ürün sürümü `2.0.0+d966230`, SHA-256
`C92DE9F1090FBF82CC3B87E0007E6DB6024F26037B644A9E7202B6225EFB2398` (aşağıdaki §11'deki eski hash'lerin yerini alır).
4 GB / 8 GB RAM, HDD ve yavaş işlemcide **gerçek test yapılmadı** (rapordaki tahminler ayrı gösterilmiştir).

## 1a. Ek teslim (02.12.2026): tek depo + aracılı satış modülü

**Menü yeri: Satış › Aracılı Satış** (02.12.2026 menü yenilemesiyle kategori adı "Satış" oldu; tek yer; eski ayrı "Aracı Satıcılar" menüsü kaldırıldı, eski adres buraya yönlenir).
Adım adım ekran görüntülü anlatım: [`ARACILI_SATIS_KILAVUZU.md`](ARACILI_SATIS_KILAVUZU.md).

| Konu | Durum |
|---|---|
| Tek depo: çoklu depo ve transfer kaldırıldı; eski depolardaki stok merkezi depoya ters kayıtlı hareketlerle taşındı (veri silinmedi) | ✅ `a7f8ab7` |
| Ekran: Aracılar · Elindeki stok · Satış geçmişi · Raporlar · Cari ve borç sekmeleri; "Aracıya Satış Yap" ve "Yeni aracı" | ✅ |
| Aracıya Satış Yap: aracı, ürün, merkezi stok, adet, **elle fiyat (boş gelir, maliyetten doldurulmaz)**, KDV dahil/hariç, net/KDV/toplam, açıklama, onay, başarı ekranı | ✅ |
| 1. adım sonucu: merkezi stok bir kez düşer · aracının elindeki ürün artar · yalnız bu satış ana işletme cirosuna yazılır · cariye borç · geçmişe kayıt | ✅ |
| Aracı stoğu (emanet kaydı, depo değil): ürün, barkod, eldeki, satılabilir, ortalama alış, hareket geçmişi | ✅ |
| Aracı portalı: yalnız kendi stoğu, kendi fiyatı, KDV dahil/hariç, kendi geçmişi, günlük/aylık raporu; merkezi stoğa, ana ciroya ve ana cariye dokunmaz | ✅ |
| Aracı ana işletmenin maliyetini, kasasını, diğer aracıları göremez (sunucu tarafında kayıt düzeyinde filtre) | ✅ testli |
| Çift satış koruması (istek kimliği), stok yetersizliği, elindekinden fazla satış engeli | ✅ testli |
| İptal / iade: aracının satışı iptal edilince ürün aracıya döner; aracıya yapılan satış, aracı ürünü zaten sattıysa iptal/iade edilemez | ✅ testli |
| Otomatik maliyet / kâr marjı hesaplama ya da fiyat önerisi | **Eklenmedi** (istenmedi) |

**Gerçek örnek (önizleme kopya veritabanında, maliyet 250 yalnız test verisi):** ana işletme → aracı 450 + KDV (`TS-2026-00051`),
aracı → Mehmet Kaya (örnek) 600 + KDV (`ARS-2026-00001`). Sonuç: merkezi stok 5 → 4 (yalnız 1. adımda; 2. adımda stok hareketi yok),
ana işletme cirosu 450 / brüt kâr 200, aracı cirosu 600 / fiyat farkı 150, aracının borcu 540, aracının elinde 0 adet.
Veritabanında doğrulandı: aracı satışı ana işletme satışına bağlı değil (`SaleId` boş).

## 2. Tamamlanan özellikler (bu gece)

- **Faz 5 tamamlandı:** barkod içe aktarma sihirbazı (ya hep ya hiç kayıt, çakışma/tekrar/geçersiz tespiti, 1254 kodlama, Excel bilimsel gösterim reddi), etiket yazdırma.
- **Kart POS:** onaysız kart satışı tamamlanmaz; manuel modda kasiyer "cihazda onaylandı" işaretler (slip no isteğe bağlı). Terminal adaptörü bağlanırsa yalnız onaylı, kullanılmamış, aynı tutarlı işlem kabul edilir. İptal / karta iade → "iade bekliyor" → slip no ile kapatılır. Ölü ve sahte başarı döndüren `DemoPaymentProvider` kaldırıldı.
- **e-Fatura / e-Arşiv:** satış detayından taslak; ETTN bir kez atanır, yeniden denemede değişmez; resmî numara yalnız entegratör kabulünde yazılır. Entegratör yokken "Gönder" kapalıdır. **Toptan sevkiyatın satışa `DMO…` demo fatura numarası yazması kaldırıldı;** eski 50 kayıttaki `DMO…` numaraları silinmedi, ekranda üstü çizili/demo gösterilir.
- **Raporlar:** "Doğrudan / aracı satış ayrımı" (aracı son müşteri cirosu ve fiyat farkı ana işletme cirosuna eklenmez), "Aracı satıcı raporu", "Kart ödemeleri". Kâr sütunları maliyet yetkisi olmayanlardan gizlenir.
- **İlk kurulum sihirbazı:** işletme bilgileri (boş alanlar boş kalır), yedek kopya klasörü, etiket yazıcısı.
- **Uzaktan erişim altyapısı:** `--register-background` ile pencere kapalıyken çalışan sunucu; pencere açılınca arka plan sunucusuna bağlanır. Tailscale/Cloudflare tünel belgesi (`docs/UZAKTAN_ERISIM.md`).
- **Dürüstlük düzeltmesi:** sevkiyattaki demo kargo kaydı varsayılan kapalı ve "demo" etiketli.

## 3. Test sonuçları

| Paket | Sonuç |
|---|---|
| Backend birim (xUnit) | **87 / 87** geçti |
| Backend entegrasyon (gerçek HTTP + SQL Server LocalDB) | **127 geçti, 0 başarısız**, 1 atlandı (isteğe bağlı gerçek veritabanı tatbikatı) — 02.12.2026 son koşu; 12'si aracılı satış testi |
| Ön yüz birim (Vitest) | **22 / 22** (KDV hesabı, menünün tek ve Satışlar altında olması dahil) |
| Tarayıcı E2E | **Otomatik E2E paketi yok.** Uçtan uca akışlar API düzeyindeki entegrasyon testleriyle ve önizlemede tarayıcıda elle doğrulandı: POS kartlı satış (onay kutusu), Kart İşlemleri, e-belge taslağı, DMO gösterimi, kurulum sihirbazı, kanal ayrımı raporu |
| İzole kurulum testi | ✅ (bkz. §11) |
| v1.0.4 → v2.0.0 yükseltme testi (gerçek demo verisinin kopyası) | ✅ (bkz. §6) |

`BackupTests.Restore…` testi bir kez daha 100 sn HTTP zaman aşımına takıldı. Adım süreleri ölçüldü: 21 MB test veritabanında
`DBCC CHECKDB` 58 sn sürüyor. Kontrol zayıflatılmadı; yalnız testin HTTP zaman aşımı 5 dk yapıldı. **Not:** büyük veritabanında
"geri yükleme testi" düğmesi birkaç dakika sürebilir. Testlerde giriş deneme sınırı yapılandırılabilir yapıldı (`Security:AuthAttemptsPerMinute`;
programda varsayılan 20, testlerde 1000).

## 4. Build ve lint

- `dotnet build` (Domain/Application/Infrastructure/Api/Desktop + testler): **0 uyarı, 0 hata**
- `tsc -b`: hatasız · `oxlint`: temiz · `vite build`: başarılı
- Kurulum dosyası `desktop/build.ps1` ile üretildi (frontend build + tek dosya self-contained publish)

## 5. Commit kimlikleri (yerel)

`38cf46f` · `cf11b9f` · `acd3b8c` · `e2a8fcb` · `3b9091c` · `f7df528` · `f86673d` · `060478f` · son teslim commit'i (`git log -1`)

## 6. Veritabanı migration ve yedekleme durumu

- Yeni migration'lar (hepsi **yalnız ekleme**; mevcut sütun/veri silinmez veya dönüştürülmez):
  `AddSaleItemReferencePrice`, `AddIntermediaries`, `AddCardPaymentTransactions`, `AddEDocuments`.
- **Kurulu programınız hâlâ v1.0.4** ve `ParfumErp` veritabanınız değiştirilmedi.
- **Ek güvenlik yedeği:** `%LOCALAPPDATA%\ParfumERP\backups\v2-teslim-oncesi\ParfumErp_v104_20261201-051018_teslim-oncesi.bak`
  (COPY_ONLY + CHECKSUM, `RESTORE VERIFYONLY` geçti, SHA-256 yanında `.sha256` dosyasında). Önceki: `backups\asama-2a-oncesi\`.
- **Yükseltme testi (bu yedeğin kopyası üzerinde):** v2.0.0 kurulum dosyası 4 migration'ı görüp **önce yedek aldı ve doğruladı**, sonra uyguladı.
  53 eski tablonun 49'unda satır sayısı birebir aynı; değişen 4 tablo beklenen eklemeler (yeni rol/yetkiler, 2 yeni ayar, 1 denetim kaydı).
  725 satış, 22 ürün korundu; `setup.completed=true` (yükseltilen kurulumda sihirbaz çıkmaz).
- **02.12.2026 yükseltme testi (aynı v1.0.4 yedeğinin yeni kopyası, güncel kod):** 7 migration'dan önce yedek alındı ve doğrulandı, sonra uygulandı.
  Eski 54 tablonun 48'inde satır sayısı birebir aynı; değişenler beklenen eklemeler (migration geçmişi 1→8, yeni rol 5→6, yetkiler 94→100,
  ayarlar 34→36, 1 denetim kaydı) ve tek depo birleştirmesinin 66 çıkış + 66 giriş stok hareketi (toplam 497 adet, net sıfır). Tek aktif depo kaldı;
  eski depolar ve kayıtları silinmedi (pasif). Kopya veritabanı test sonrası silindi.
- **Yedek → geri yükleme testi → geri yükleme tatbikatı (yükseltilmiş kopya):** 61 tablo, 14.164 satır; yedek doğrulandı;
  geri yükleme testi 11/11 tutarlılık kontrolü, 0 ihlal; geri yükleme sonrası tüm tabloların satır sayısı ve içerik özeti aynı.
- Test için oluşturulan kopya veritabanları (`ParfumErp_Onizleme`, `ParfumErp_KurulumTesti`, `ParfumErp_YukseltmeTesti`) silindi; gerçek veritabanına dokunulmadı.
- **Yükseltmede yetkiler:** program mevcut rollere kendiliğinden yetki eklemez, yeni yetkiler yalnız Yönetici'ye eklenir.
  Kasiyer'e fiyat değiştirme, Muhasebe'ye iptal / e-belge / aracı yetkisi gerekirse Roller ekranından verilmelidir.

## 7. Gerçek donanımla test edilen / edilmeyen

| Özellik | Durum |
|---|---|
| Barkod okuyucu (klavye gibi çalışan USB okuyucu) | ❌ Fiziksel okuyucuyla **test edilmedi** (klavye girişiyle sınandı) |
| Xprinter — Windows sürücüsüyle yazdırma | ❌ **Test edilmedi** (yazıcı yok) |
| Xprinter — ham TSPL modu | ❌ **Doğrulanmadı.** Modelin TSPL desteği bilinmiyor |
| Etiket ölçüsü / kalibrasyon | ❌ Gerçek etiketle ölçülmedi |
| Banka POS cihazı | ❌ Bağlı değil (manuel onay modu çalışıyor) |
| e-Fatura entegratörü | ❌ Bağlı değil (taslak modu çalışıyor) |
| Telefondan aracı portalı | ⚠️ Mobil görünüm tarayıcı emülasyonunda doğrulandı; gerçek telefon + tünel ile **test edilmedi** |
| Temiz bilgisayarda kurulum | ⚠️ Windows Sandbox bu bilgisayarda kurulu değil; **izole kurulum** yapıldı (bkz. §11). LocalDB kurulum adımı, bu bilgisayarda zaten kurulu olduğu için sınanmadı |

## 8. Banka POS ve e-fatura için sizden beklenenler

**Banka POS**
- Banka ve POS türü: masaüstü (ÖKC / yazar kasa POS), Android POS, sanal POS?
- Cihaz marka/modeli ve bağlantı türü (USB, seri, ağ, bulut API)
- Banka/üretici entegrasyon dokümanı ve test (sandbox) erişimi, üye işyeri ve terminal numarası
- Taksit kullanılacak mı?

**e-Fatura / e-Arşiv**
- Özel entegratör seçimi (ör. hangi firma) ve API dokümanı, test ortamı kullanıcı adı/şifre/anahtar
- Firmanın e-Fatura mükellefiyeti ve e-Arşiv başvurusu durumu, fatura seri öneki
- Ticari unvan, vergi dairesi, vergi no, adres (Ayarlar › Firma ya da sihirbaz)
- e-Arşiv'in e-posta ile gönderilip gönderilmeyeceği

## 9. Xprinter ve barkod okuyucu için bekleyen fiziksel testler

1. Xprinter **tam model adı** ve sürücü kurulumu; Ayarlar'da yazıcı seçimi.
2. Etiket rulosunun **ölçüsü** (genişlik × yükseklik, mm) ve boşluk (gap).
3. Tek etiketle deneme: barkodun okunabilirliği, kayma (mm) ayarı.
4. Model TSPL destekliyorsa ham TSPL modu denemesi.
5. Barkod okuyucu: POS'ta EAN-13, harfli eski barkod ve `3*barkod` girişi; okuyucunun "Enter" son eki açık olmalı.
6. Eski barkod dosyanız (Excel/CSV) ile içe aktarma denemesi.

## 10. Kalan eksikler ve kararlar

- **KDV (aracılı satış):** artık her iki adımda fiyatın KDV dahil mi hariç mi olduğu satış sırasında seçiliyor. Aracının borcu KDV dahil
  toplamdır (450 + KDV → 540). **Fiyat farkı = aracının KDV hariç satışı − KDV hariç alışı** (600 − 450 = 150); aracı 600'ü KDV dahil
  girerse net 500 olur ve fark 50 görünür. Farkın KDV dahil tutarlar üzerinden gösterilmesini isterseniz belirtin.
  Ana işletmenin diğer satışlarındaki KDV hesabı değiştirilmedi.
- **Aracılı satış sınırları:** satılabilir adet = eldeki adet (rezervasyon yok); aracının kendi satışında kısmi iade yok (yalnız tümüyle
  iptal); eski tek adımlı akışla oluşmuş aracı kayıtları portaldan iptal edilemez (satış belgesinden yönetilir).
- Kart POS ve e-fatura **gerçek adaptörleri** sağlayıcı seçilince yazılacak (arayüz ve testler hazır).
- Kargo entegrasyonu yok (demo kayıt varsayılan kapalı).
- Uzaktan erişim tüneli kurulmadı ve test edilmedi.
- Tarayıcı tabanlı otomatik E2E paketi yok (Playwright eklenebilir).
- Tahsilat ekranında kart ile tahsilat, kart işlem kaydına bağlanmıyor (yalnız POS satışları bağlanır).
- Kurulum dosyası kod imzalı değil; Windows SmartScreen uyarısı çıkabilir (kod imzalama sertifikası gerekir).
- Önizleme veritabanındaki firma bilgileri eski demo verisinden geliyordu ("Essence Atelier…"); gerçek kurulumda sihirbazdan / Ayarlar'dan girilmeli.
- Kalite / üretim konusunda marka adına içerik **yazılmadı** (bilgi verilmedi).

## 11. Kurulum dosyası

- **Yol:** `artifacts\AltayliParfume-Kurulum-v2.0.0.exe` (aynı dosya: `artifacts\ParfumERP-Kurulum.exe`)
- **Sürüm:** 2.0.0 · Boyut ~75,6 MB · SHA-256: `artifacts\AltayliParfume-Kurulum-v2.0.0.exe.sha256`
- **02.12.2026 yeniden üretim (aracılı satış dahil):** ürün sürümü `2.0.0+b2d7636…`, SHA-256
  `86E308882642F818F738F9E6BFCD44A56B194C25D1271E9A3C27672E91B6EC4B` (önceki dosya `5DE76FF0…` idi; eski sürüm değildir).
  Paketteki ön yüz dosyası "Aracılı Satış" ekranını içeriyor. Yeni dosyayla izole kurulum testi **tekrarlanmadı**; v1.0.4 verisinden
  yükseltme testi yeni sunucu koduyla yapıldı (§6).
- **İzole kurulum testi** (ayrı kurulum klasörü, ayrı veri kökü, ayrı veritabanı; kısayol ve kayıt defteri girişi yok):
  sessiz kurulum çıkış kodu 0; sunucu açıldı (`/health` ok); ön yüz sunuldu; varsayılan yönetici ilk girişte şifre değiştirmeye zorlandı;
  firma adı "Altaylı Parfüme", vergi no boş (uydurma bilgi yok); sihirbaz bayrağı açık; ürün 0 (demo veri yok); kart terminali "Manual,
  bağlı değil"; e-belge sağlayıcısı "bağlı değil"; elle yedek doğrulandı; geri yükleme testi 11/11.
- Kurulu programınızı güncellemek için kurulum dosyasını çalıştırmanız yeterli: veritabanı güncellenmeden önce otomatik yedek alınır.

## Sizden beklenenler (özet)

1. KDV politikası kararı (§10)
2. Banka / POS cihazı bilgileri ve entegrasyon dokümanı (§8)
3. e-Fatura entegratörü, API anahtarları, mükellefiyet bilgisi (§8)
4. Firma bilgileri: ticari unvan, vergi no/dairesi, adres, telefon, e-posta; varsa GS1 barkod öneki
5. Xprinter modeli, etiket ölçüsü, eski barkod dosyası, fiziksel test (§9)
6. Uzaktan erişim tercihi (Tailscale / Cloudflare) ve hesabı; dükkân bilgisayarının sürekli açık olup olmayacağı
7. Üretim / kalite bilgileri (marka içeriği için)
8. Kurulum dosyası için isteğe bağlı kod imzalama sertifikası
