# Gerçek telefonla kabul testi (sabah)

**Bu testlerin hiçbiri henüz gerçek bir Android telefonda yapılmadı.** Geliştirme bilgisayarında emülatör çalışmadı
(sanallaştırma kapalı). Aşağıdaki akışlar sunucu tarafında **API ile** (Android istemcisi gibi davranan otomatik testlerle, ayrık
test veritabanında, hem yerel hem trycloudflare tüneli üzerinden) doğrulandı; ama telefondaki ekran, kamera, Android izinleri
ve WebView davranışı ancak gerçek cihazda doğrulanabilir.

İşaretler: 📱 = **gerçek cihaz gerekli** · ✅ API ile doğrulandı (telefon testi yerine geçmez)

## Hazırlık (bilgisayarda)

- [ ] Bilgisayar prizde, **uyku kapalı** (ya da test boyunca kullanımda). Program veya arka plan sunucusu çalışıyor.
- [ ] Telefon ve bilgisayar **aynı Wi-Fi**'da (misafir ağı değil). Windows'ta ağ türü **Özel**.
- [ ] Uzaktan test edilecekse: geçici tünel adresi açık (bkz. [UZAKTAN-ERISIM.md](UZAKTAN-ERISIM.md)) ve tarayıcıdan `https://<adres>/health` → `{"status":"ok","app":"ParfumERP"}`.
- [ ] Test için ayrı bir **aracı kullanıcısı** ve az miktarda aracı stoğu (gerçek müşteri kayıtlarıyla karıştırmamak için adını "TEST" ile başlatın).

## 1. Kurulum

| # | Adım | Beklenen | Tür | Sonuç |
|---|---|---|---|---|
| 1.1 | Masaüstündeki "Android uygulamasını indir" QR'ını okut, APK'yı indir | İndirme başlar; dosya ~4,2 MB | 📱 (sunucu tarafı ✅) | |
| 1.2 | APK'yı kur ("bilinmeyen kaynak" izni) | "Altaylı Parfüme" simgesi ana ekranda | 📱 | |
| 1.3 | Uygulamayı aç | Koyu açılış ekranı, sonra bağlantı ekranı | 📱 | |

## 2. QR ile bağlantı

| # | Adım | Beklenen | Tür | Sonuç |
|---|---|---|---|---|
| 2.1 | "QR kodu okut" → kamera izni iste | Android izin penceresi; izin verilince kamera açılır | 📱 | |
| 2.2 | Masaüstündeki "Uygulama bağlantı kodu"nu okut | Adres ve parmak izi dolar; üst çubuk **Mağaza ağı** | 📱 (QR çözümleme birim testli ✅) | |
| 2.3 | Elle: IP yaz → **Oku** | Gösterilen parmak izi masaüstündekiyle aynı | 📱 (sunucu sertifikası/parmak izi eşleşmesi ✅) | |
| 2.4 | Wi-Fi'ı kapat, mobil veriye geç (uzak adres varsa) | Durum **İnternet**'e döner | 📱 | |

## 3. Giriş

| # | Adım | Beklenen | Tür | Sonuç |
|---|---|---|---|---|
| 3.1 | Aracı e-postası + geçici şifre, "Beni hatırla" açık | Yeni şifre belirleme ekranı, sonra aracı portalı | 📱 (✅ API) | |
| 3.2 | Uygulamayı tamamen kapat, yeniden aç | Tekrar şifre sormadan portal açılır | 📱 | |
| 3.3 | Masaüstü › Mobil ve Senkronizasyon › Telefonlar | Cihaz adı, son görülme görünür | 📱 (✅ API) | |
| 3.4 | Aracı hesabıyla ana işletme ekranları (stok, maliyet) | Menüde yok; erişim reddedilir | 📱 (✅ API: 403) | |

## 4. Barkod okutma

| # | Adım | Beklenen | Tür | Sonuç |
|---|---|---|---|---|
| 4.1 | Aracı › Satış › kamera simgesi, ürün barkodunu (EAN-13) okut | Ürün sepete 1 adet eklenir, titreşim/ses | 📱 | |
| 4.2 | EAN-8 ve Code 128 etiket | Okunur | 📱 | |
| 4.3 | Kamera iznini reddet | Barkod elle yazılabilir, uygulama çökmez | 📱 | |
| 4.4 | Barkod Sorgula (yetkili kullanıcı) | Ürün, fiyat, stok; maliyet yok | 📱 | |

## 5. Aracılı satış (çevrim içi)

| # | Adım | Beklenen | Tür | Sonuç |
|---|---|---|---|---|
| 5.1 | 1 adet satış kaydet | "Gönderildi"; Satışlarım'da görünür | 📱 (✅ API) | |
| 5.2 | Masaüstünde aracının satışları | Aynı satış görünür; senkron kaydı **Başarılı** | 📱 (✅ API) | |
| 5.3 | Stoğundan fazla satmayı dene | Hata mesajı, satış oluşmaz | 📱 (✅ API: reddedilir) | |

## 6. Çevrimdışı satış ve senkronizasyon

| # | Adım | Beklenen | Tür | Sonuç |
|---|---|---|---|---|
| 6.1 | Uçak modunu aç, 1 satış kaydet | Durum **Çevrimdışı**; satış "Gönderilmeyi bekleyen"de; elinizdeki adet düşer | 📱 | |
| 6.2 | Uygulamayı kapat-aç (hâlâ çevrimdışı) | Bekleyen satış kaybolmaz | 📱 | |
| 6.3 | Uçak modunu kapat | 30 sn içinde otomatik gönderilir; bekleyen listesi boşalır | 📱 (✅ API: kuyruk gönderimi) | |
| 6.4 | Masaüstünde kontrol | Satış **bir kez** görünür | 📱 (✅ API) | |
| 6.5 | Gönderim sırasında Wi-Fi'ı kes (zamanlama zor; birkaç kez dene) | Tekrar gönderimde ikinci satış oluşmaz, masaüstünde **Mükerrer** kaydı | 📱 (✅ API: aynı kimlikle 3 gönderim = 1 satış) | |

## 7. Güvenlik

| # | Adım | Beklenen | Tür | Sonuç |
|---|---|---|---|---|
| 7.1 | Masaüstünden telefonun **Oturumu kapat** | Telefon hemen giriş ekranına döner | 📱 (✅ API: 401) | |
| 7.2 | Kullanıcının **mobil erişimini** kapat | Telefon girişi reddedilir; masaüstü/tarayıcı girişi çalışır | 📱 (✅ API) | |
| 7.3 | Test bitince | Test aracısının mobil erişimini kapatın veya kullanıcıyı pasif yapın; test satışlarını masaüstünden iptal edin | — | |

Sorun çıkarsa: ekran görüntüsü + saat, ve bilgisayarda `%LOCALAPPDATA%\ParfumERP\logs` içindeki son kayıt dosyası.
