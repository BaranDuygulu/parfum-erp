# Altaylı Parfüme Android uygulaması — kurulum ve kullanım

Uygulama ana bilgisayardaki programla **aynı veritabanını** kullanır; telefonda ayrı bir veritabanı yoktur. Tek kullanıcı sistemi:
telefonda da masaüstündeki kullanıcı adı ve şifreyle girilir, yetkiler roldür (aracı yalnız aracı portalını, kasiyer POS'u görür).

## 1. Telefona kurulum

1. Ana bilgisayarda programı açın: **Mobil ve Senkronizasyon › Bağlantı ve uygulama › "Android uygulamasını indir"** QR kodunu
   telefonun kamerasıyla okutun (ya da bağlantıyı telefona gönderin).
2. İnen `AltayliParfume.apk` dosyasını açın. Android "bilinmeyen kaynaklardan yükleme" izni ister: yalnız bu tarayıcı için izin verin.
3. Mağaza ağı adresinden indirirken tarayıcı "bağlantınız gizli değil" diyebilir (sertifika dükkân bilgisayarınındır):
   *Gelişmiş › devam et*. Uzak adres (Cloudflare) yapılandırıldıysa bu uyarı çıkmaz.
4. İsterseniz dosyanın SHA-256 değerini ekrandaki değerle karşılaştırın.

Güncelleme: sunucuda yeni sürüm olunca uygulamada **Hesabım** ekranında "Yeni sürüm" görünür; indirip açın, Android
onayınızla üzerine kurar. Veriler ve oturum silinmez. Uygulama kendiliğinden (sessizce) güncellenmez.

## 2. İlk açılış: sunucuya bağlanma

- **QR kodu okut** (önerilen): masaüstündeki "Uygulama bağlantı kodu"nu okutun. Kod yalnız adres ve sertifika parmak izi içerir; şifre içermez.
- **Elle giriş**: uzak adres (`https://erp.alanadiniz.com`) ve/veya mağaza ağı adresi (`192.168.1.20`). Mağaza ağı için **Oku**'ya basın;
  çıkan parmak izini masaüstündekiyle karşılaştırıp **"Aynı, onaylıyorum"** deyin. Farklıysa onaylamayın.

Uygulama her açılışta önce mağaza ağını (2,5 sn), sonra uzak adresi dener. Üst çubukta durum görünür: **Mağaza ağı / İnternet / Çevrimdışı**.
Wi-Fi ↔ mobil veri değişince bağlantı kendiliğinden yeniden seçilir.

## 3. Giriş

- E-posta + şifre. **Beni hatırla** açıksa oturum telefonda saklanır (uygulamanın özel deposu, yedeklemeye girmez);
  kapalıysa uygulama kapanınca oturum biter (en fazla 12 saat).
- **Şifremi unuttum**: talep yöneticinin ekranına düşer (e-posta gönderilmez). Yönetici Kullanıcılar ekranından geçici şifre verir.
- Yöneticinin "mobil erişim" kapattığı kullanıcı uygulamadan giremez.

## 4. Barkod okutma (kamera)

- **Aracı › Satış**: arama kutusundaki kamera simgesi. EAN-13, EAN-8 ve Code 128 okunur; her okutma sepete 1 adet ekler.
  EAN kontrol hanesi tutmayan okumalar yok sayılır. Kamera izni ilk kullanımda sorulur; verilmezse barkod elle yazılabilir.
- **Satış Yap (POS)**: aynı kamera düğmesi (kasiyer yetkisi gerekir).
- **Barkod Sorgula** (Ürün ve Stok › Barkod ve Etiket): ürün, fiyat ve stok görünür. Maliyet gösterilmez.

## 5. İnternet yokken (çevrimdışı) satış

- Aracı satışları ve tahsilatları bağlantı yokken **telefonda bekler** (Satışlarım › Gönderilmeyi bekleyen). Bağlantı gelince
  otomatik gönderilir; ayrıca 30 saniyede bir denenir.
- Her kaydın kalıcı bir istek kimliği vardır. Bağlantı gönderim sırasında koparsa ve kayıt ikinci kez gönderilirse sunucu onu
  **ikinci kez işlemez** (masaüstünde "Mükerrer" olarak görünür). Bu yüzden çift satış oluşmaz.
- Bekleyen satıştaki adetler telefondaki "elinizde" miktarından düşülür. Sunucu yine de stok denetimi yapar; yetmiyorsa kayıt
  **Reddedildi** olarak telefonda hata mesajıyla kalır, kullanıcı siler ya da düzeltir.
- Çevrimdışıyken ürün listesi telefonda saklanan son listeden gelir. Yeni müşteri ekleme bağlantı gerektirir.
- Aynı telefonda farklı aracı hesabıyla girilirse her hesap yalnız kendi bekleyen kayıtlarını görür ve gönderir.
- POS (kasiyer) satışı çevrimdışı **bekletilmez**; bağlantı yoksa satış yapılmaz (stok ve kasa anlık olmalı).

## 6. Yönetici: Mobil ve Senkronizasyon ekranı

- **Telefonlar**: kim, hangi cihaz, son görülme, son eşitleme, bekleyen/hatalı kayıt sayısı. Kaybolan telefon için **Oturumu kapat**.
- **Mobil erişim**: kullanıcı bazında aç/kapat.
- **Senkronizasyon kayıtları**: Başarılı / Mükerrer / Reddedildi (açıklamasıyla).
- **Şifre talepleri**.
- **Bağlantı ve uygulama**: bağlantı QR'ı, APK indirme QR'ı, mağaza ağı ve Cloudflare ayarı (bkz. UZAKTAN_ERISIM.md).

## 7. Geliştirici: APK derleme

```powershell
powershell -ExecutionPolicy Bypass -File desktop\build-android.ps1 -CreateKeystore   # ilk kez
powershell -ExecutionPolicy Bypass -File desktop\build-android.ps1                   # sonraki sürümler
powershell -ExecutionPolicy Bypass -File desktop\build.ps1                           # APK'yı içeren masaüstü kurulumu
```

- Gerekenler: JDK 21, Android SDK (platform 37, build-tools 37), Node.js.
- İmza anahtarı ve şifresi **depo dışında**: `%USERPROFILE%\.altayli\altayli-release.jks` ve `android-signing.properties`.
  **Bu iki dosyayı güvenli bir yere yedekleyin**: kaybolursa telefonlardaki uygulama güncellenemez (kaldırıp yeniden kurmak gerekir).
- Sürüm: `frontend/android/app/build.gradle` (`versionCode` / `versionName`). Uygulama kimliği `com.altayliparfume.erp`.
- Mağaza ağı sertifikası `AltayliNetPlugin` (Java) içinde parmak iziyle doğrulanır; parmak izi tutmayan sertifika reddedilir.
