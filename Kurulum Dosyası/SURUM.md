# Sürüm bilgisi — Altaylı Parfüme v2.0.0

| | Windows | Android |
|---|---|---|
| Dosya | `AltayliParfume-Kurulum-v2.0.0.exe` | `AltayliParfume-v2.0.0.apk` |
| Sürüm | 2.0.0 | 2.0.0 (versionCode 20000) |
| Boyut | 132.202.405 bayt (~126 MB) | 4.379.289 bayt (~4,2 MB) |
| SHA-256 | `1901098A44358B7FD31320F0229603A8DE4231F9D2D3A6928D555D5E599E9553` | `ED45515F3F6850B3C744B17CF44EB6091AA46BA47DA8D4D5A1D6530A4E4BF479` |
| Hedef | Windows 10/11 x64, .NET 10 (içinde gelir) | Android 8.0+ (minSdk 26, targetSdk 37) |
| İmza | Kod imzası yok (SHA-256 ile doğrulayın) | APK Signature Scheme v2, sertifika SHA-256 `d11eafb9533f73d81b5707cba3adf20503103549ca1312480651a934f6cbd11b` |
| Uygulama kimliği | `ParfumERP` | `com.altayliparfume.erp` |
| Yayın | Git etiketi `v2.0.0`, GitHub Releases | aynı |

Windows kurulumu Android APK'sını da içerir: kurulu program, telefonlara APK'yı yerel ağdan ve (varsa) uzak adresten sunar.

## v2.0.0'daki yenilikler

- **Android uygulaması**: aynı kullanıcılar ve roller, aracı portalı, kasiyer satış ekranı, barkod sorgulama.
- **Kamera ile barkod**: EAN-13, EAN-8, Code 128 (EAN kontrol hanesi doğrulanır).
- **Çevrimdışı aracı satışı**: bağlantı yokken telefonda bekler, gelince gönderilir; aynı kayıt iki kez işlenmez.
- **Telefon bağlantısı**: mağaza Wi-Fi'ı (https, sertifika parmak iziyle) ve Cloudflare Tunnel ile uzak erişim; QR ile kurulum.
- **Mobil ve Senkronizasyon ekranı**: telefonlar, oturum kapatma (kayıp telefon), kullanıcı bazında mobil erişim, senkron kayıtları
  (Başarılı / Mükerrer / Reddedildi), şifre talepleri, bağlantı ayarları.
- **Arka plan sunucusu**: program penceresi kapalıyken de telefonlar bağlanabilir.
- **Güncelleme güvenliği**: veritabanı yapısı değişmeden önce otomatik doğrulanmış yedek.
- İlk kurulum sihirbazına mobil adımlar eklendi.

## Bilinen sınırlamalar

- Gerçek Android telefonla uçtan uca test **henüz yapılmadı** (bkz. [SABAH-TELEFON-TESTI.md](SABAH-TELEFON-TESTI.md)).
- Kalıcı uzak erişim için Cloudflare hesabı ve alan adı gerekir; henüz yapılandırılmadı.
- Windows kurulum dosyası kod imzalı değildir; SmartScreen uyarısı verebilir.
- APK Play Store'da değildir; "bilinmeyen kaynak" izniyle kurulur. Uygulama kendiliğinden güncellenmez.
