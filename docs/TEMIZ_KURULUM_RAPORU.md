# Temiz Kurulum (Fresh Install) Raporu — v2.0.0

Tarih: 04.12.2026 · Commit: `780382f` (yerel; **GitHub'a push yapılmadı**)
Kurulum dosyası: `artifacts\AltayliParfume-Kurulum-v2.0.0.exe` (aynısı `artifacts\ParfumERP-Kurulum.exe`)
Ürün sürümü `2.0.0+780382f` · SHA-256 `6A6DB815AA3077B9420E2C47F70EB8ED54C29D93BE433ECB1285917219095251` (`.sha256` dosyası güncel)

## 1. Bu bilgisayarda yapılanlar (sırasıyla)

| # | İşlem | Sonuç |
|---|---|---|
| 1 | Mevcut kurulumu inceleme (dokunmadan) | Kurulu: `2.0.0+060478f`, veritabanı `(localdb)\MSSQLLocalDB › ParfumErp` (61 tablo, 727 satış, 22 ürün, 18 müşteri, 5 kullanıcı) |
| 2 | **Bağımsız elle yedek** (kurulumdan önce) | `Belgeler\ParfumERP-Eski-Yedekler\temiz-kurulum-oncesi-20261204-192650\` · `.bak` (COPY_ONLY + CHECKSUM, RESTORE VERIFYONLY geçti) + SHA-256 `FA86D59B03DFE318838640A771AC5D2AF7660843810DFB9B9A67E1D07E97EB76` + tablo satır sayıları + eski config |
| 3 | Eski programı kaldırma (`--uninstall`, **veri silme seçeneği olmadan**) | Program klasörü, kısayollar, "Uygulamalar" kaydı kaldırıldı; veritabanı ve veri klasörü olduğu gibi kaldı |
| 4 | Yeni sürüm, **temiz kurulum modu** (`--fresh --no-demo`) | Eski `ParfumErp` ikinci kez yedeklendi ve doğrulandı, LocalDB'den **ayrıldı (silinmedi)**, eski veri klasörü bütünüyle arşive taşındı |
| 5 | Yeni veritabanı | `(localdb)\MSSQLLocalDB › AltayliParfume_2`, dosya `%LOCALAPPDATA%\ParfumERP\data\AltayliParfume_2.mdf` |
| 6 | İlk açılış | Program açıldı, ilk kurulum sihirbazı bekliyor (yönetici hesabını siz oluşturacaksınız) |

**Arşiv:** `%LOCALAPPDATA%\ParfumERP-Arsiv\temiz-kurulum-oncesi-20261204-192730\`
- `ParfumErp-temiz-kurulum-oncesi-20261204-192730.bak` + `.sha256` (kurulumun aldığı, doğrulanmış yedek)
- `eski-veri-klasoru\` — eski `config.json`, `data\ParfumErp.mdf/.ldf`, tüm eski yedekler (`backups\`, `v2-teslim-oncesi`, `asama-2a-oncesi` dahil), günlükler
- `BENIOKU.txt` — geri dönüş yolu

**Yeni veritabanının adı neden `AltayliParfume_2`?** Yalıtılmış denemeden kalan `AltayliParfume` adlı test veritabanı o anda LocalDB'de bağlıydı;
kurulum programı var olan bir veritabanına asla bağlanmadığı için sonuna `_2` ekledi (güvenlik kuralı). Test veritabanı sonra silindi. Çalışmayı etkilemez.

## 2. Doğrulamalar

| Kontrol | Sonuç |
|---|---|
| Yeni program yeni veritabanına bağlanıyor | ✅ config ve günlük: `AltayliParfume_2` |
| Eski veritabanına bağlanılamaz | ✅ `ParfumErp` LocalDB'de bağlı değil; dosyaları arşivde |
| Eski kayıt aktarılmadı | ✅ Yeni veritabanı: ürün 0, müşteri 0, tedarikçi 0, satış 0, stok hareketi 0, lot 0, cari 0, cari hareket 0, kasa hareketi 0, ödeme 0, üretim 0, hammadde 0, aracı 0 |
| Demo verisi yok | ✅ `--no-demo`; demo hesapları yok |
| Şema sıfırdan | ✅ Boş veritabanında güncelleme senaryosu (güncelleme öncesi yedek) çalışmadı; günlük: "şema sıfırdan oluşturuluyor" |
| Tek Merkez Depo | ✅ 1 depo: "Merkez Depo (MRK)" |
| Sihirbaz açılıyor | ✅ Program açıldı, ilk kurulum anahtarı geçerli (`first-run: true`) |
| **Yönetici hesabı** | ⏳ **Henüz oluşturulmadı — sizin adımınız.** Hazır `admin@example.com` hesabı rastgele, kimseye gösterilmeyen şifrelidir; sihirbazın 2. adımında kendi adınız, kullanıcı adınız ve şifrenizle değişir |

Gerçek bilgisayarda yönetici hesabı sizin kişisel bilginiz olduğu için oluşturulmadı. Aşağıdaki testler aynı kurulum dosyasıyla, eski kurulumu taklit
eden **yalıtılmış** bir ortamda (ayrı veri klasörü, v1.0.4 demo yedeğinden kopya veritabanı) yapıldı:

| Test (yalıtılmış ortam) | Sonuç |
|---|---|
| Temiz kurulum: eski veritabanı yedek + doğrulama + ayırma + arşiv | ✅ |
| Sihirbaz 7 adım (şirket → yönetici → iletişim → merkez depo → yazıcı atlandı → yedekleme klasörü → tamamla) | ✅ |
| Yönetici ile giriş; `admin@example.com / demo şifresi` reddedildi | ✅ |
| Tüm modüller boş açılıyor (ürün, stok, satış, aracılı satış, sipariş, iade, müşteri, tedarikçi, cari, kasa, satın alma, üretim, reçete, hammadde, rapor, kullanıcı, yedekleme, POS) | ✅ 23 ekran, hata yok |
| Yedek alma + geri yükleme testi (11 tutarlılık kontrolü) | ✅ |
| Yeniden başlatma ×2: şirket adı, merkez depo, yönetici, eklenen ürün korunuyor; demo hesabı geri gelmiyor | ✅ |
| Otomatik testler | Birim 87/87 · entegrasyon 129 geçti, 0 başarısız, 1 atlandı · ön yüz 30/30 · TypeScript + lint temiz |

## 3. Bu iş sırasında bulunan ve düzeltilen hatalar

1. **Eski kurulum programı temiz kurulum yapamıyordu:** eski program kaldırılsa bile veri klasöründeki ayar dosyası kaldığı için yeni kurulum
   "güncelleme" sanıp **eski veritabanını kullanıp yükseltiyordu.** → "Temiz kurulum" modu eklendi.
2. **Güvenlik:** yönetici kullanıcı adını değiştirdikten sonra program her açılışta `admin@example.com` hesabını **bilinen demo şifresiyle yeniden
   oluşturuyordu.** → Kurulum hesapları artık yalnız kullanıcı tablosu tamamen boşken oluşturulur (testle kilitlendi).
3. Boş veritabanında gereksiz "güncelleme öncesi yedek" alınıyordu → kaldırıldı.
4. Sihirbazın 3. adımı 1. adımda girilen şirket adını eziyordu → düzeltildi.

## 4. Kurulum dosyasının davranışı

- Bilgisayarda eski kurulum varsa pencerede iki seçenek çıkar: **Güncelle** (veriler korunur) ya da **Temiz kurulum** (yeni boş veritabanı).
  Temiz kurulum ayrıca bir onay penceresi ister.
- **Kullanılacak veritabanı her zaman pencerede yazar** (ad ve dosya yolu); kurulum bitince özet penceresi veritabanını ve arşiv klasörünü gösterir.
- Yeni kurulumlar `ParfumErp` değil `AltayliParfume` adını kullanır; bu ad doluysa sonuna sayı eklenir. Mevcut bir veritabanına ya da eski
  `.mdf` dosyasına **asla bağlanmaz**.
- Temiz kurulumda hiçbir veritabanı silinmez (`DROP` yok). Yedek alınamazsa ya da klasör taşınamazsa kurulum durur; ayrılmış veritabanı geri bağlanır.
- Komut satırı: `AltayliParfume-Kurulum-v2.0.0.exe --install --silent --fresh --no-demo`.

## 5. Eski verilere geri dönmek gerekirse

1. `Belgeler\ParfumERP-Eski-Yedekler\…\ParfumErp-eski-v2.0.0-20261204-192650.bak` ya da arşivdeki `.bak` dosyası SQL Server LocalDB'ye geri yüklenebilir,
   **veya** `eski-veri-klasoru\data\ParfumErp.mdf/.ldf` dosyaları LocalDB'ye bağlanabilir.
2. Bu işlem yeni programın veritabanını değiştirmez; iki kurulumu karıştırmamak için yardım isteyin.

## 6. Bilinen sınırlar

- Kurulum penceresinin (WinForms) görsel kontrolü bu oturumda ekran görüntüsüyle yapılmadı; gerçek kurulum sessiz modda (`--silent`) çalıştırıldı.
  Pencere metinleri kodda; seçimlerin davranışı aynı kurulum çekirdeğini kullanır.
- Yalıtılmış testte ve gerçek kurulumda gerçek yazıcı/barkod okuyucu yoktur (yazıcı adımı atlanabilir).
