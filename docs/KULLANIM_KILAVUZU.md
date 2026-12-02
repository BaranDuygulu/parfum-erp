# Altaylı Parfüme — Kullanım Kılavuzu (v2.0.0)

Bu kılavuz programın günlük kullanımını anlatır. Teknik ayrıntılar için `README.md` ve `docs/` klasörüne bakın.

> **Henüz bağlı olmayan dış sistemler:** Banka POS cihazı, e-Fatura/e-Arşiv entegratörü ve kargo firması programa **bağlı değildir.**
> Program bunları "yapılmış" gibi göstermez: kart çekimi cihazdan yapılır ve programda onaylanır, e-belgeler yalnız **taslak** olarak hazırlanır.

---

## 1. Kurulum ve ilk açılış

1. `AltayliParfume-Kurulum-v2.0.0.exe` dosyasını çalıştırın. Program, gerekirse SQL Server LocalDB'yi kendisi kurar (internet gerekir).
2. **"Demo verileri ekle"** kutusunu gerçek kullanım için **boş bırakın.**
3. Kurulum bitince ekranda gösterilen **geçici yönetici şifresini** not edin. İlk girişte yeni şifre belirlemeniz istenir.
4. İlk girişte **İlk kurulum sihirbazı** açılır:
   - **İşletme bilgileri:** fişte ve e-faturada kullanılır. Bilmediğiniz alanları boş bırakın; program örnek bilgi doldurmaz.
   - **Yedek kopyası:** ikinci bir disk, USB ya da OneDrive/Google Drive klasörü seçin (önerilir).
   - **Etiket yazıcısı:** Xprinter vb. yazıcının Windows sürücüsü kuruluysa listeden seçin.
   - **Bitir.**

Program güncellemelerinde veritabanı değişmeden önce **otomatik yedek** alınır; yedek alınamazsa güncelleme yapılmaz ve verileriniz olduğu gibi kalır.

### Menü (sol taraf)

| Kategori | Öğeler |
|---|---|
| (üst) | Ana Sayfa · Satış Yap (POS, **F1**) · Raporlar |
| **Satış** | Satış Geçmişi · Toptan Siparişler · Aracılı Satış · İadeler |
| **Ürün ve Stok** | Ürünler · Barkod ve Etiket · Stok · Satın Alma (+ ayardan açılırsa Üretim ve Reçeteler, Hammadde ve Ambalaj) |
| **Cari ve Finans** | Müşteriler · Tedarikçiler · Cari Hesaplar · Kasa, Tahsilat, Ödeme |
| **Yönetim** | Kullanıcılar ve Yetkiler · Ayarlar (Şirket ve Sistem, Fiyat Listeleri, Yedekleme, Denetim Kaydı) |

- Bir öğenin birden çok ekranı varsa (ör. **Stok**: Stok Durumu, Hareketler, Kritik Stok, Lot / SKT, Sayım / Fire / Numune) bu ekranlar
  sayfanın üstünde **sekme** olarak görünür.
- Kategori başlığına tıklayınca kategori kapanır / açılır (açık sayfanın kategorisi hep açıktır). Program bunu hatırlar.
- Üst çubuktaki **menü simgesi** (aramanın solunda) menüyü yalnız simgelere daraltır; simgenin üzerine gelince adı ve alt ekranları görünür.
  1024 piksel genişliğindeki ekranlarda menü varsayılan olarak daraltılmış açılır.
- Yetkiniz olmayan ekranlar menüde görünmez. Bir ekranı yıldızla **Favoriler**e ekleyebilirsiniz.
- Tek merkez depo kullanılır: hiçbir ekranda depo seçilmez, depolar arası transfer yoktur. 2.0 öncesi eski transfer kayıtları
  **Stok › Hareketler** ve **Sayım / Fire / Numune** listesinde "(arşiv)" etiketiyle salt okunur görünür.

## 2. Hızlı satış (POS)

- **F1** her ekrandan POS'u açar.
- **Barkod okutun** ya da ürün adını yazın. `3*` + barkod ile 3 adet eklenir. Harf içeren eski barkodlar (ör. `AP-0012`) da tam eşleşir.
- Tanımsız barkod okutulursa pencere açılır: mevcut bir ürüne bağlayabilir ya da yeni ürün açabilirsiniz.
- Satır fiyatını değiştirebilirsiniz; liste fiyatı satırda "referans" olarak saklanır ve değişiklik **kim / ne zaman / eski → yeni** olarak denetim kaydına yazılır.
- **Ödeme al:** Nakit (para üstü hesaplanır), Kart, Havale/EFT, Açık hesap (müşteri seçilmeli), Parçalı.

### Kartla ödeme (banka POS cihazı bağlı değil)

1. Tutarı **banka POS cihazından** çekin.
2. Slip "onaylandı" çıktıktan sonra programda **"Kart çekimi banka POS cihazında onaylandı"** kutusunu işaretleyin.
3. İsterseniz slip / provizyon numarasını yazın.

Kutu işaretlenmeden kartlı satış **tamamlanmaz.** Kayıtlar **Kasa, Tahsilat, Ödeme › Kart İşlemleri** ekranında listelenir; gün sonunda banka POS raporuyla karşılaştırın.

### Satış iptali ve iade

- **İptal** (yetkili kullanıcı): stok, kasa ve cari ters kayıtla geri alınır; satış silinmez, "İptal" olarak kalır.
- **İade:** sağlam ürün stoğa döner, hasarlı ürün fireye yazılır.
- Kartla ödenen satış iptal edilirse ya da karta iade yapılırsa kayıt **"İade bekliyor"** olur. İadeyi **banka POS cihazından** yapın,
  sonra Kart İşlemleri ekranında **"İade yapıldı"** deyip iade slip numarasını girin.

## 3. Barkod işlemleri

### Eski barkodları içe aktarma (Barkod ve Etiket › Barkod İçe Aktarma)

1. Excel (.xlsx) ya da CSV dosyasını seçin. Türkçe karakterler ve baştaki sıfırlar korunur.
2. Sütunları eşleştirin: Barkod, Stok kodu (SKU) ve/veya Ürün adı.
3. **Doğrula:** her satır için sonuç gösterilir — Hazır, Zaten bağlı, Çakışma (başka ürüne kayıtlı), Bulunamadı, Geçersiz, Dosyada tekrar.
4. Sorunlu satırlar varken kayıt yapılmaz. Sorunlu satırları düzeltin ya da listeden çıkarın, sonra **Kaydet.**
   İşlem "ya hep ya hiç"tir ve denetim kaydına yazılır.

Excel'de barkod sütunu "Sayı" biçimindeyse `8,69E+12` gibi görünebilir; bu satırlar reddedilir. Sütunu **Metin** biçimine çevirip yeniden kaydedin.

### Etiket yazdırma (Barkod ve Etiket › Etiket Yazdırma)

- Şablonlar: 40×30, 50×30, 58×40 mm (ölçü ve kaydırma ayarlanabilir).
- **Sürücü ile yazdırma** (önerilen): Windows yazıcı sürücüsü kullanılır; her etiket ayrı sayfa olarak gönderilir.
- **Ham TSPL modu:** yalnız TSPL destekleyen yazıcılarda. **Gerçek Xprinter ile doğrulanmadı;** önce tek etiketle deneyin.
- İlk kullanımda tek etiket basıp ölçüyü ve kaydırmayı ayarlayın.

## 4. Aracılı satış

Ayrıntılı, ekran görüntülü anlatım: **`docs/ARACILI_SATIS_KILAVUZU.md`**. Özet:

- Menü: **Satış › Aracılı Satış.** Aracı ekleyin, isterseniz telefondan giriş hesabı açın (ilk girişte şifre değişikliği zorunlu).
- **1. adım – Aracıya Satış Yap:** aracı, ürün, adet ve **elle yazılan fiyat** (KDV dahil/hariç seçilir). Merkezi stok **bir kez**
  düşer, ürün aracının eline geçer, tutar ana işletme cirosuna ve aracının carisine borç olarak yazılır.
- **2. adım – aracının kendi müşterisine satışı** (aracı portalı): yalnız aracının elindeki ürünler satılır; fiyatı aracı yazar.
  Merkezi stok, ana işletme cirosu ve carisi **değişmez.** Ciro ve fiyat farkı aracıya aittir.
- Aracının elindeki stok: **Aracılı Satış › Elindeki stok** ya da aracının sayfası (ayrı depo değil, emanet kaydı).
- Raporlar: **Doğrudan / aracı satış ayrımı** ve **Aracı satıcı raporu.**
- Telefondan erişim için `docs/UZAKTAN_ERISIM.md`.

> **Fiyat farkı** = aracının KDV hariç satışı − KDV hariç alışı (ör. 600 − 450 = 150). Program maliyet ya da kâr marjı hesaplayıp fiyat önermez.

## 5. e-Fatura / e-Arşiv

- Satış detayında **e-Fatura / e-Arşiv** bölümü vardır. **e-Arşiv taslağı** ya da **e-Fatura taslağı** ile belge hazırlanır.
  ETTN bir kez atanır ve tekrar denemelerde değişmez.
- Gönderim için eksik firma/müşteri bilgileri listelenir.
- **Entegratör yapılandırılmadığı için "Gönder" kapalıdır.** Resmî fatura kesilmez, GİB'e hiçbir şey gönderilmez.
  Entegratör seçildiğinde adaptör eklenip aynı ekrandan gönderilecektir.
- Eski sürümün ürettiği `DMO…` numaraları resmî fatura değildir; ekranda üstü çizili gösterilir (veri değiştirilmez).
- Tüm belgeler: **Satış Geçmişi › e-Fatura / e-Arşiv.**

## 6. Stok, satın alma, cari ve kasa

- **Stok:** depo bazında miktar, lot (parti) ve son kullanma takibi; sayım, fire, numune ve transfer fişleri.
- **Satın alma:** sipariş → mal kabul; maliyet lotlara işlenir, tedarikçi carisine borç yazılır.
- **Cari hesaplar:** müşteri/tedarikçi ekstresi, vadesi geçen tutarlar, tahsilat ve ödeme.
- **Kasa ve banka:** nakit kasa, POS hesabı ve banka hesabı hareketleri; gelir/gider fişleri, virman.

## 7. Raporlar

Raporlar ekranından tarih aralığı seçip raporu getirin. Her rapor **Excel** ve **PDF** olarak indirilebilir.
Maliyet ve kâr sütunları yalnız **maliyet görme** yetkisi olan kullanıcılara gösterilir.

## 8. Yedekleme ve geri yükleme (Ayarlar › Yedekleme)

- Otomatik: günlük ve her güncelleme öncesi. Elle: **Şimdi yedekle.**
- Her yedek doğrulanır (SQL `RESTORE VERIFYONLY` + SHA-256). **Geri yükleme testi**, yedeği geçici bir veritabanına açıp 11 tutarlılık kontrolü çalıştırır; gerçek verinize dokunmaz.
- **Geri yükleme:** önce mevcut durumun güvenlik yedeği alınır; geri yükleme başarısız olursa eski hâle otomatik dönülür. Onay için kutuya `GERİ YÜKLE` yazılır.
- Program kaldırılırken yedek klasörü **silinmez.**

## 9. Kullanıcılar ve yetkiler

Hazır roller: Yönetici, Kasiyer, Depo, Üretim, Muhasebe, Aracı Satıcı. Roller **Kullanıcılar ve Yetkiler › Roller ve Yetkiler** ekranından düzenlenebilir.
Kasiyer maliyet ve kâr göremez; satış iptali ve kart iadesi işaretleme yetkisi Yönetici ve Muhasebe'dedir.

> **1.x'ten yükseltenler:** Mevcut rollerinize program kendiliğinden yetki eklemez; yeni yetkiler yalnız **Yönetici** rolüne eklenir.
> İsterseniz **Kullanıcılar ve Yetkiler › Roller ve Yetkiler** ekranından verin: Kasiyer'e "Satışta fiyatı elle değiştirme"; Muhasebe'ye "Satış iptali",
> "e-Fatura / e-Arşiv hazırlama" ve "Aracı satıcıları yönetme".

## 10. Sorun giderme

| Belirti | Çözüm |
|---|---|
| "Kart çekiminin onaylandığını işaretleyin" | Banka POS cihazında çekimi yapıp kutuyu işaretleyin |
| e-Belge "Gönder" kapalı | Entegratör yapılandırılmadı (beklenen durum) |
| Barkod `8,69E+12` reddedildi | Excel'de sütunu Metin biçimine çevirin |
| Etiket kayık basılıyor | Etiket Yazdır › şablon › yatay/dikey kaydırma (mm) |
| Program açılmıyor | `%LOCALAPPDATA%\ParfumERP\logs` klasöründeki günlüğü destek için gönderin |
