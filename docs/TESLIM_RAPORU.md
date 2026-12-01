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
| Backend entegrasyon (gerçek HTTP + SQL Server LocalDB) | **118 geçti, 0 başarısız**, 1 atlandı (isteğe bağlı gerçek veritabanı tatbikatı; ayrıca çalıştırıldı, bkz. §6) |
| Ön yüz birim (Vitest) | **18 / 18** |
| Tarayıcı E2E | **Otomatik E2E paketi yok.** Uçtan uca akışlar API düzeyindeki entegrasyon testleriyle ve önizlemede tarayıcıda elle doğrulandı: POS kartlı satış (onay kutusu), Kart İşlemleri, e-belge taslağı, DMO gösterimi, kurulum sihirbazı, kanal ayrımı raporu |
| İzole kurulum testi | ✅ (bkz. §11) |
| v1.0.4 → v2.0.0 yükseltme testi (gerçek demo verisinin kopyası) | ✅ (bkz. §6) |

Bir koşuda `BackupTests.Restore…` testi 100 sn HTTP zaman aşımına takıldı; aynı test sonraki 3 koşuda 3 sn'de geçti. Neden kod değil, bu bilgisayardaki LocalDB / disk anlık yavaşlığıdır (aynı koşuda geri yükleme testi de 1 sn yerine 27 sn sürdü). Not edildi; tekrar ederse test zaman aşımı artırılmalı.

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

- **KDV politikası (karar gerekiyor):** Aracıya satış fiyatı **KDV hariç** uygulanır, aracının borcu **KDV dahil** toplamdır
  (450 → 540). Aracının "fiyat farkı" = son müşteri fiyatı − **net** alış (600 − 450 = 150). Son müşteri fiyatı KDV dahil giriliyorsa
  gerçek fark daha düşüktür (600/1,2 − 450 = 50 net ya da 600 − 540 = 60 brüt). **Hesap mantığı değiştirilmedi**; hangi tanımın
  kullanılacağına karar vermeniz gerekiyor.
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
- **Sürüm:** 2.0.0 · Boyut ~75,5 MB · SHA-256: `artifacts\AltayliParfume-Kurulum-v2.0.0.exe.sha256`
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
