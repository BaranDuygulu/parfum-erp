# Aracılı Satış — Kullanım Kılavuzu

**Menü yeri:** sol menü › **Satışlar › Aracılı Satış** (adres: `/sales/intermediary`). Başka menüde kopyası yoktur.

![Menü](ekran-goruntuleri/aracili-satis/01-menu-satislar-aracili-satis.jpg)

## Akış: iki adım, stok yalnız bir kez düşer

| Adım | Kim yapar | Ne olur | Ne olmaz |
|---|---|---|---|
| **1. Ana işletme → aracı** | Ana işletme (Aracılı Satış ekranı) | Merkezi stoktan düşer · aracının elindeki ürün artar · ana işletme cirosuna yazılır · tutar aracının carisine borç yazılır · satış geçmişine kaydedilir | — |
| **2. Aracı → kendi müşterisi** | Aracı (telefondaki aracı portalı) ya da ana işletme aracı adına | Aracının elindeki ürün azalır · aracının cirosu ve fiyat farkı yazılır | Merkezi stok, ana işletme cirosu ve ana işletme carisi **değişmez** |

Aracının elindeki ürünler ayrı bir depo değildir; aracıya teslim edilen ürünlerin **emanet kaydıdır** (program tek depolu kalır).

**Örnek (ekran görüntülerindeki gerçek işlem; maliyet 250 yalnız test verisi):**

| | Tutar |
|---|---|
| Ana işletme → aracı (KDV hariç 450 + KDV 90) | aracının borcu **540** |
| Ana işletme cirosu / brüt kâr | **450 / 200** |
| Aracı → müşteri (KDV hariç 600 + KDV 120) | müşteri öder **720** |
| Aracı cirosu / fiyat farkı | **600 / 150** |
| Merkezi stok | 5 → **4** (yalnız 1. adımda) |

> Program ürün maliyeti ya da kâr marjı **hesaplamaz ve önermez.** Satış fiyatını her satışta siz yazarsınız;
> ekrandaki "brüt kâr", ürün kartına sizin girdiğiniz alış maliyetinden gelir.

## 1. Aracıya satış yapmak (ana işletme)

1. **Satışlar › Aracılı Satış** › sağ üstte **Aracıya Satış Yap** (ya da aracının sayfasındaki aynı düğme).
2. Aracıyı seçin, ürünü arayın (ad, kod ya da barkod). Her ürünün yanında **merkezi stok** görünür.
3. Adet ve **birim fiyatı** yazın. Fiyat alanı **boş gelir**; maliyetten ya da listeden otomatik doldurulmaz.
4. **KDV hariç / KDV dahil** seçin. Net tutar, KDV ve genel toplam anında hesaplanır.
5. İsterseniz açıklama yazın › **İşlemi tamamla** › onay ekranında **Evet, satışı tamamla**.
6. Başarı ekranında satış numarası (ör. `TS-2026-00051`) görünür; satış belgesi buradan açılabilir.

![Aracıya satış penceresi](ekran-goruntuleri/aracili-satis/02-araciya-satis-penceresi.jpg)
![Onay](ekran-goruntuleri/aracili-satis/03-onay.jpg)
![Tamamlandı](ekran-goruntuleri/aracili-satis/04-satis-tamamlandi.jpg)

Koruma: stok yetmezse satış yapılmaz ve hangi üründe kaç adet olduğu yazılır. Düğmeye iki kez basılsa ya da bağlantı kopup
istek tekrar gönderilse de aynı satış ikinci kez oluşmaz (her pencere tek bir istek kimliği kullanır).

## 2. Aracının elindeki stoku görmek

- **Aracılı Satış › Elindeki stok** sekmesi: tüm aracılar.
- Aracının sayfası › **Aracının elindeki ürünler**: ürün, barkod, eldeki adet, satılabilir adet, ortalama alış fiyatı.
  Satırdaki **Hareketler** düğmesi: alış, iade, iptal ve aracının satışları tarih sırasıyla, kalan bakiyeyle birlikte.
- Aracı sayfasında ayrıca: borç, bu ay / tüm zamanlar ana işletme ve aracı rakamları (ayrı sütunlarda), aracıya satışlar,
  aracının kendi satışları, **Cari kart / ekstre** ve **Aracıdan tahsilat al**.

![Aracının stoku ve borcu](ekran-goruntuleri/aracili-satis/05-aracinin-elindeki-stok-ve-borc.jpg)
![İki adımdan sonra özet](ekran-goruntuleri/aracili-satis/12-yonetici-ozet-iki-adim-sonrasi.jpg)

Diğer sekmeler: **Aracılar** (liste, yeni aracı), **Satış geçmişi** (1. ve 2. adım ayrı listelerde), **Raporlar** (aracı bazında bu ay),
**Cari ve borç** (aracıların ana işletmeye borcu). Tarih aralıklı rapor: **Raporlar › Aracı satıcı raporu** ve **Doğrudan / aracı satış ayrımı**.

## 3. Aracının kendi müşterisine satışı (aracı portalı)

Aracıya giriş hesabı açıldıysa (aracı kartı › Düzenle › mobil giriş), aracı telefondan programın adresine girer;
ilk girişte şifresini değiştirir. Aracı **yalnız kendi** stokunu, satışlarını, müşterilerini ve ana işletmeye borcunu görür;
ana işletmenin maliyetlerini, kasasını ve diğer aracıları göremez.

1. **Satış** sekmesi: yalnız aracının elindeki ürünler listelenir. Ürüne dokunun.
2. Kendi satış fiyatınızı yazın (alan boş gelir), **KDV dahil / KDV hariç** seçin. Net, KDV, müşterinin ödeyeceği
   ve fiyat farkınız görünür. Elinizdekinden fazla adet girilemez.
3. İsterseniz müşteri seçin ya da yeni müşteri adı yazın, aldığınız ödemeyi girin.
4. **Satışı kaydet** › **Evet, kaydet**. Satış numarası `ARS-…` ile kaydedilir.

![Portal özet](ekran-goruntuleri/aracili-satis/06-portal-ozet.jpg)
![Stoğum](ekran-goruntuleri/aracili-satis/07-portal-stogum.jpg)
![Fiyat ve KDV](ekran-goruntuleri/aracili-satis/08-portal-satis-fiyat-kdv.jpg)
![Onay](ekran-goruntuleri/aracili-satis/09-portal-satis-onay.jpg)
![Kaydedildi](ekran-goruntuleri/aracili-satis/10-portal-satis-kaydedildi.jpg)
![Satışlarım](ekran-goruntuleri/aracili-satis/11-portal-satislarim.jpg)

Portaldaki diğer sekmeler: **Stoğum** (eldeki ürünler ve hareketleri), **Satışlarım** (iptal dahil), **Müşteriler**, **Rapor** (günlük/aylık).

## 4. İptal ve iade

- **Aracının kendi satışı** (2. adım): Satışlarım'da ya da yönetimdeki aracı sayfasında **İptal** › gerekçe. Ürün aracının
  stokuna geri döner; aracının tahsilatı varsa ters kayıtla düşülür. Merkezi stok değişmez.
- **Aracıya yapılan satış** (1. adım): satış belgesinden normal **iptal** ya da **iade**. Ürün merkezi stoka döner,
  aracının borcu azalır. Aracı o ürünü kendi müşterisine **zaten sattıysa** iptal/iade engellenir ve nedeni yazılır
  (önce aracının satışı iptal edilmelidir).

## 5. KDV ve fiyat farkı tanımı

- Fiyat "KDV dahil" girilirse net = fiyat ÷ (1 + KDV oranı); "KDV hariç" girilirse KDV = net × oran (kuruşa yuvarlanır).
- **Fiyat farkı = aracının net satışı − aracının net alışı** (KDV'ler karşılaştırmaya girmez). Örnek: 600 − 450 = 150.

## 6. Bilinen sınırlar

- Satılabilir adet = eldeki adet (rezervasyon yok).
- Aracının kendi satışında **kısmi iade yok**; yalnız satışın tamamı iptal edilir.
- Eski sürümde (tek adımlı akış) oluşturulmuş aracı satışları portaldan iptal edilemez; ana işletme satış belgesinden yönetilir.
- Telefondan erişim gerçek telefon + tünel ile **test edilmedi**; mobil görünüm tarayıcı emülasyonunda doğrulandı.
