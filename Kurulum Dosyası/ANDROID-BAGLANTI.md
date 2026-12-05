# Android uygulaması — kurulum ve bağlantı

Telefonda ayrı bir veritabanı yoktur; uygulama dükkândaki bilgisayardaki programa bağlanır. Telefonda da masaüstündeki
kullanıcı e-postası ve şifresiyle girilir; kullanıcı yalnız rolünün izin verdiği ekranları görür (aracı: aracı portalı, kasiyer: satış).

## 1. Uygulamayı telefona kurma

**Yol 1 — QR ile (önerilen):**
1. Bilgisayarda programı açın: **Yönetim › Kullanıcılar ve Yetkiler › Mobil ve Senkronizasyon › Bağlantı ve uygulama**.
2. **"Android uygulamasını indir"** QR kodunu telefonun kamerasıyla okutun ve açılan bağlantıdan APK'yı indirin.
3. Mağaza Wi-Fi adresinden indirirken tarayıcı "bağlantınız gizli değil" diyebilir (sertifika dükkân bilgisayarınındır): *Gelişmiş › Devam et*.

**Yol 2 — Dosyayla:** `AltayliParfume-v2.0.0.apk` dosyasını (bu klasörde veya GitHub Releases'ta) telefona aktarın.

Sonra:
4. İnen APK'yı açın. Android **"bilinmeyen kaynaklardan yükleme"** izni ister: yalnız o uygulama (tarayıcı/dosya yöneticisi) için izin verin.
5. **Yükle**'ye basın. Play Protect uyarısı çıkarsa *Yine de yükle* (uygulama Play Store'da değildir).
6. İsterseniz APK'nın SHA-256 değerini [SHA256SUMS.txt](SHA256SUMS.txt) ile karşılaştırın.

Uygulamanın imza sertifikası (SHA-256): `d11eafb9533f73d81b5707cba3adf20503103549ca1312480651a934f6cbd11b`.
Güncellemeler aynı imzayla gelir; farklı imzalı bir APK telefondaki uygulamanın üzerine kurulamaz.

## 2. İlk açılış — sunucuya bağlanma

- **QR kodu okut (önerilen):** bilgisayardaki **"Uygulama bağlantı kodu"**nu uygulamanın bağlantı ekranından okutun.
  Kod yalnız adresleri ve sertifika parmak izini içerir; şifre içermez.
- **Elle giriş:**
  - Mağaza ağı adresi: bilgisayarın IP'si (örn. `192.168.1.20`). **Oku**'ya basın, ekranda çıkan **parmak izini** bilgisayardaki ile karşılaştırın,
    aynıysa **"Aynı, onaylıyorum"**. Farklıysa onaylamayın.
  - Uzak adres (yalnız Cloudflare kuruluysa): `https://…` adresi.

Uygulama her açılışta önce mağaza ağını, olmazsa uzak adresi dener. Üst çubukta durum görünür: **Mağaza ağı / İnternet / Çevrimdışı**.

## 3. Giriş

- E-posta + şifre. **Beni hatırla** açıksa oturum telefonda (uygulamanın özel deposunda) saklanır.
- İlk girişte geçici şifre verilmişse yeni şifre belirlemeniz istenir.
- **Şifremi unuttum**: talep yöneticinin ekranına düşer (e-posta gönderilmez); yönetici geçici şifre verir.
- Yönetici bir kullanıcının **mobil erişimini** kapatabilir ve kaybolan telefonun **oturumunu kapatabilir** (Mobil ve Senkronizasyon › Telefonlar).

## 4. Barkod, aracılı satış, çevrimdışı çalışma

- **Barkod**: arama kutusundaki kamera simgesi. EAN-13, EAN-8, Code 128.
- **Aracılı satış**: Aracı › Satış. Bağlantı yoksa satış telefonda **bekler** ve bağlantı gelince otomatik gönderilir.
  Aynı kayıt iki kez gönderilse bile sunucu onu **bir kez** işler (masaüstünde "Mükerrer" olarak görünür).
- Kasiyer (POS) satışı çevrimdışı yapılamaz.

Ayrıntılar: [../docs/ANDROID_UYGULAMA.md](../docs/ANDROID_UYGULAMA.md)

## 5. Sorun giderme

| Belirti | Kontrol |
|---|---|
| "Sunucuya ulaşılamıyor" | Bilgisayar açık ve **uykuda değil** mi? Program (veya arka plan sunucusu) çalışıyor mu? |
| Wi-Fi'dayken bağlanmıyor | Telefon dükkânın **ana** Wi-Fi'ında mı (misafir ağı değil)? Güvenlik duvarında 5443 izni var mı (kurulumdaki "Mobil erişim")? Wi-Fi ağı Windows'ta **Özel** ağ olarak mı işaretli? |
| Parmak izi değişti uyarısı | Bilgisayardaki sertifika yenilenmiş olabilir; bilgisayardaki değerle karşılaştırıp yeniden QR okutun. Emin değilseniz onaylamayın. |
| Dışarıdayken bağlanmıyor | Uzak erişim (Cloudflare) kurulu mu? Bkz. [UZAKTAN-ERISIM.md](UZAKTAN-ERISIM.md). |
