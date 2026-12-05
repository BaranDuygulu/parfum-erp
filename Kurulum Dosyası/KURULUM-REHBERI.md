# Altaylı Parfüme v2.0.0 — Kurulum Rehberi

Bu klasör, programı kurmak için gereken her şeyi ve adım adım anlatımı içerir.

## Hangi dosyayı indireceğim?

| Ne kuruyorsunuz? | Dosya | Nereden |
|---|---|---|
| **Dükkândaki Windows bilgisayar** (ana program + veritabanı) | `AltayliParfume-Kurulum-v2.0.0.exe` (~126 MB) | GitHub Releases (aşağıdaki bağlantı). Boyutu GitHub'ın 100 MB dosya sınırını aştığı için depoda **değil**, yalnız Releases'ta. |
| **Android telefon** (aracı / kasiyer uygulaması) | `AltayliParfume-v2.0.0.apk` (~4,2 MB) | Bu klasörde ve GitHub Releases'ta. En kolayı: kurulu programdaki QR kodla telefona indirmek (bkz. [ANDROID-BAGLANTI.md](ANDROID-BAGLANTI.md)). |

**İndirme sayfası:** https://github.com/BaranDuygulu/parfum-erp/releases/tag/v2.0.0

- Windows kurulumu: https://github.com/BaranDuygulu/parfum-erp/releases/download/v2.0.0/AltayliParfume-Kurulum-v2.0.0.exe
- Android APK: https://github.com/BaranDuygulu/parfum-erp/releases/download/v2.0.0/AltayliParfume-v2.0.0.apk

> Depo **özel (private)**: bağlantılar yalnız depoya erişimi olan GitHub hesabıyla oturum açıkken çalışır.

İndirdikten sonra dosyanın bozulmadığını SHA-256 ile doğrulayın: [SHA256SUMS.txt](SHA256SUMS.txt)

```powershell
Get-FileHash .\AltayliParfume-Kurulum-v2.0.0.exe -Algorithm SHA256
```

Çıkan değer `SHA256SUMS.txt`'dekiyle **birebir aynı** olmalı. Farklıysa dosyayı kullanmayın, yeniden indirin.

---

## A. Windows bilgisayara ilk kurulum (yeni müşteri)

Gereksinimler ve otomatik kurulan bileşenler: [GEREKSINIMLER.md](GEREKSINIMLER.md) (Windows 10/11 64-bit, internet bağlantısı ilk kurulumda gerekli).

1. `AltayliParfume-Kurulum-v2.0.0.exe` dosyasını indirin ve çift tıklayın.
2. Windows "Bilinmeyen yayımcı / SmartScreen" uyarısı verirse: **Ek bilgi › Yine de çalıştır**. (Kurulum dosyası kod imzalı değildir; SHA-256 ile doğrulayın.)
3. Kurulum penceresinde:
   - Kurulum klasörü: varsayılan (`%LOCALAPPDATA%\Programs\ParfumERP`) önerilir. Yönetici izni gerekmez.
   - **Demo veri**: gerçek kullanım için **kapalı** bırakın (demo yalnız deneme içindir).
   - **Mobil erişim** (telefon bağlantısı): telefon kullanılacaksa açık bırakın. Windows Güvenlik Duvarı izni için bir kez yönetici onayı istenebilir.
4. Veritabanı motoru (SQL Server Express LocalDB) yoksa kurulum onu Microsoft'tan indirip kurar; bunun için **bir kez Windows yönetici onayı** istenir.
5. Kurulum bitince program açılır ve **İlk Kurulum Sihirbazı** başlar.

### İlk yapılandırma (sihirbaz)

1. **Yönetici hesabı**: ad, e-posta ve güçlü bir şifre belirleyin. Bu şifreyi kimseyle paylaşmayın; unutursanız kurtarma için bilgisayara erişim gerekir.
2. **İşletme bilgileri**: şirket adı, vergi dairesi/numarası, adres, telefon. (Program bu bilgileri tahmin etmez; siz girersiniz.)
3. **Depo ve ürünler**, **fiyat/KDV**, **kullanıcılar ve roller** (kasiyer, depo, muhasebe, aracı).
4. **Yedekleme**: yedek klasörü ve otomatik yedek saatini kontrol edin. Mümkünse yedekleri ayrıca harici diske/buluta kopyalayın.
5. **Mobil adımlar (7–9)**: mağaza ağı (Wi-Fi), uzak erişim (Cloudflare, isteğe bağlı) ve telefon bağlantı QR kodu. Ayrıntı: [ANDROID-BAGLANTI.md](ANDROID-BAGLANTI.md), [UZAKTAN-ERISIM.md](UZAKTAN-ERISIM.md).

## B. Mevcut kurulumu güncelleme (verileri korur)

Programı kullanan bir bilgisayarda yeni sürümü kurmak **veritabanını silmez**.

1. Programı kapatın (açık kalırsa kurulum kapatmanızı ister).
2. İsterseniz önce elle yedek alın: **Yönetim › Yedekleme › Şimdi yedekle**.
3. `AltayliParfume-Kurulum-v2.0.0.exe`'yi çalıştırın, **Güncelle**'yi seçin. "Temiz kurulum / verileri sıfırla" seçeneğini **seçmeyin**.
4. Kurulum, veritabanı yapısını güncellemeden önce **otomatik doğrulanmış yedek** alır (`%LOCALAPPDATA%\ParfumERP\backups\…_guncelleme-oncesi_….bak`). Yedek alınamazsa güncelleme durur ve hiçbir şey değişmez.
5. Program açılınca kullanıcılar, ürünler, satışlar ve ayarlar yerinde olmalıdır.

Sessiz (komut satırından) güncelleme, teknik kullanıcı için:

```powershell
.\AltayliParfume-Kurulum-v2.0.0.exe --install --silent
```

## C. Android uygulaması

Telefon kurulumu, QR ile bağlanma, giriş ve barkod okutma: [ANDROID-BAGLANTI.md](ANDROID-BAGLANTI.md)

## D. Sorun giderme

| Belirti | Çözüm |
|---|---|
| "Veritabanı motoru kurulamadı" | Yönetici onayını verin ve kurulumu yeniden çalıştırın. Olmazsa [GEREKSINIMLER.md](GEREKSINIMLER.md) › LocalDB'yi elle kurma. |
| Program penceresi boş/beyaz | Microsoft Edge WebView2 eksik: [GEREKSINIMLER.md](GEREKSINIMLER.md) › WebView2. |
| Telefon bağlanamıyor | Bilgisayar açık ve uyanık mı? Telefon aynı Wi-Fi'da mı? [ANDROID-BAGLANTI.md](ANDROID-BAGLANTI.md) › Sorun giderme. |
| Kayıtlar (log) | `%LOCALAPPDATA%\ParfumERP\logs` |

## Diğer belgeler

- [SURUM.md](SURUM.md) — sürüm bilgisi ve bu sürümdeki yenilikler
- [SHA256SUMS.txt](SHA256SUMS.txt) — dosya doğrulama değerleri
- [SABAH-TELEFON-TESTI.md](SABAH-TELEFON-TESTI.md) — gerçek telefonla yapılacak kabul testi listesi
- Ayrıntılı kullanım: [../docs/KULLANIM_KILAVUZU.md](../docs/KULLANIM_KILAVUZU.md), aracılı satış: [../docs/ARACILI_SATIS_KILAVUZU.md](../docs/ARACILI_SATIS_KILAVUZU.md)
