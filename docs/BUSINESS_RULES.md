# İş kuralları

Bu belge sistemin "neden böyle davrandığını" işletme diliyle anlatır. Her kural kodda tek bir yerde uygulanır ve testlerle doğrulanır.

## Fiyat ve vergi

- **Perakende fiyatlar KDV dahildir.** Satır tutarı = fiyat × adet − iskonto; net = tutar ÷ (1 + KDV); KDV = tutar − net.
- **Toptan fiyatlar KDV hariçtir.** Net = fiyat × adet − iskonto; KDV = net × oran; toplam = net + KDV.
- Belge (sepet) iskontosu satır iskontolarından sonra, satırlara tutarlarıyla orantılı dağıtılır; kuruş farkı en büyük satıra yazılır.
- Hediye satırı %100 iskontolu satırdır: stoktan düşer, maliyeti kârdan düşer, tutarı sıfırdır.
- Yuvarlama kuruşa, .5 sıfırdan uzağa (ör. 0,125 → 0,13).

### Toptan fiyat önceliği
1. **Müşteriye özel fiyat** (geçerlilik tarihi dolmamışsa)
2. Müşterinin fiyat listesindeki **kademe** (miktar ≥ en büyük eşik; ör. 1+ 300 ₺, 10+ 280 ₺, 24+ 260 ₺)
3. Varsayılan toptan listedeki kademe
4. Ürün kartındaki toptan fiyat

Sipariş ekranı her satırda uygulanan fiyatın kaynağını ve bir sonraki kademeyi ("24 adete çıkarsanız birim fiyat 260 ₺") gösterir.
Fiyatı elle değiştirmek `prices.override` yetkisi ister.

### Perakende fiyat
Müşteriye perakende tipinde bir fiyat listesi atanmışsa o listedeki fiyat, değilse ürün kartındaki etiket fiyatı uygulanır.

## Koli
Her varyantın bir **koli içi adedi** vardır. Siparişte miktar adet ya da "koli + adet" olarak girilir; sistem adede çevirir ve
"5 koli + 10 adet (130 adet)" biçiminde gösterir.

## Stok

- Stok **lot** bazında tutulur (mal kabulde tedarikçi lotu, üretimde parti numarası). Her çıkış **FEFO** ile yapılır:
  son kullanma tarihi en yakın lot önce düşer.
- **SKT'si geçmiş lot** satışta, üretimde, numune ve hediyede kullanılmaz; yalnız fire veya sayım düzeltmesiyle çıkarılabilir.
- **Stok eksiye düşmez.** Yetersizlikte işlem tümüyle reddedilir ve eksik kalemler (gereken / mevcut) gösterilir.
- Her giriş/çıkış **değiştirilemez hareket defterine** önceki ve sonraki miktarla yazılır. Düzeltme yeni bir hareketle yapılır.
- Sayım modunda kullanıcı sayılan miktarı girer, sistem mevcut miktarla farkı hesaplayıp yalnız farkı düzeltme olarak işler.
- Stok tahmini (kaç günlük stok kaldı) son 30 günlük (Ayarlar'dan değiştirilebilir) tüketim hızına dayanır ve ekranda her zaman **"Tahmini"** olarak etiketlenir.

## Maliyet ve kâr

- Malzeme birim maliyeti **ağırlıklı ortalamadır**; her mal kabulde güncellenir ve değişim "maliyet değişimleri" raporuna yazılır.
- **Reçete maliyeti** = Σ (birim başı miktar, malzeme birimine çevrilmiş × malzemenin güncel maliyeti). Ör. 15 ml esans × 2 ₺ +
  35 ml alkol (0,035 L) × 50 ₺/L + şişe 10 ₺ + pompa 3 ₺ + kutu 5 ₺ = **49,75 ₺**.
- **Üretim (parti) maliyeti** = gerçekte tüketilen lotların maliyeti (tahmini değil); partinin birim maliyeti mamul lotuna yazılır.
- **Satılan malın maliyeti** = satışta düşülen lotların gerçek maliyeti. **Brüt kâr = KDV hariç net satış − maliyet.**
- İade edilen tutar ve maliyet **orijinal satışa** yazılır; böylece raporlar ve dashboard iadeyi satışın dönemine göre düşer
  (bu ayki iade geçen ayın kârını düzeltir, bu ayın kârını bozmaz).
- Fiyat hesaplayıcı yalnız öneri üretir; hiçbir fiyatı kendiliğinden değiştirmez.

## Üretim

- Önizleme reçetenin aktif versiyonuyla ihtiyacı hesaplar; kaynak depodaki **kullanılabilir** (SKT'si geçmemiş) stokla karşılaştırır.
  Yetmezse "Üretim için yeterli hammadde bulunmuyor." ve eksik listesi gösterilir; en fazla üretilebilir adet de hesaplanır.
- Planlı emir stok olmadan açılabilir; **tamamlama** anında stok yetmezse işlem reddedilir.
- Tamamlanan emir bir **parti** (`PRF-YYYY-NNNNN`) oluşturur: tüketilen lotlar (geriye izleme) ve partiden yapılan satışlar
  (ileriye izleme) parti ekranında görünür.

## Satış (POS)

- Bölünmüş ödeme: nakit, kart, havale, açık hesap. Toplam ödeme satış tutarından az olamaz; **para üstü yalnız nakitten** verilir
  (kart + havale + açık hesap toplamı satış tutarını aşamaz).
- **Açık hesap** (veresiye) müşteri seçimi gerektirir ve müşterinin risk limitini aşamaz; vade müşterinin vade gününe göre belirlenir.
- Müşteri seçildiyse satış müşteri carisine borç, anında alınan ödeme alacak olarak işlenir (tam ekstre).
- Her POS isteği bir istemci kimliği taşır; ağ tekrarında aynı satış ikinci kez oluşmaz.
- Fiş bilgi fişidir; e-Arşiv/e-Fatura demo modundadır.

## Toptan sipariş

Durumlar: **Taslak → Onaylandı → Hazırlanıyor → Hazır → Sevk edildi → Teslim edildi**; sevkiyat yapılmamış sipariş iptal edilebilir.
- Onaylarken ve onaylı sipariş düzenlenirken **risk limiti** kontrol edilir (mevcut borç + sipariş tutarı ≤ limit; limit 0 = sınırsız).
- **Kısmi sevk** desteklenir; her sevkiyat bir toptan satış belgesi (`TS-…`) üretir, stok o anda düşer ve müşteri carisine vadesiyle borç yazılır.
- Sipariş anında stok yetersizliği yalnız uyarıdır; sevkiyatta stok yoksa sevk reddedilir.

## Cari ve tahsilat

- Müşteri bakiyesi = borç (satışlar) − alacak (tahsilatlar, iade alacakları). Pozitif bakiye müşterinin bize borcudur.
- Tahsilat, belge seçilmezse **vadesi en eski açık belgeden başlayarak** dağıtılır; artan tutar avans (alacak) olarak kalır ve sonraki
  açık hesap satışlarına otomatik mahsup edilir.
- Açık hesaplı satışın iadesi nakit ödenmez; **cari alacak dekontu** (`IAL-…`) olarak işlenir.
- Tahsilat/ödeme iptal edilebilir; dağıtımlar geri alınır.

## Kasa / banka
- Her tahsilat/ödeme/POS ödemesi yöntemine göre varsayılan hesaba işlenir (nakit → kasa, kart → POS hesabı, havale → banka).
- **Nakit kasa eksiye düşemez.** Hareketler silinmez; hata ters kayıtla düzeltilir.

## İade
- İade edilebilir miktar = satılan − daha önce iade edilen.
- **Sağlam** ürün stoğa orijinal maliyetiyle geri girer; **hasarlı** ürün stoğa girmez, maliyeti fire olarak kalır.

## Yetki
- Roller: Yönetici, Kasiyer, Depo, Üretim, Muhasebe (Ayarlar → Roller'den yetki matrisi düzenlenebilir; Yönetici her zaman tam yetkilidir).
- **Maliyet / kâr** (`costs.view`): ürün ve malzeme birim maliyeti, stok değeri, kâr ve marj. Yetkisi olmayan kullanıcıya bu alanlar
  API'den `null` döner, raporlarda maliyet kolonları ve maliyet grafikleri gönderilmez.
- **Alış fiyatları** satın alma belgesinin parçasıdır: satın alma yetkilisi (ör. Depo) sipariş ve mal kabul fiyatlarını görür.

## Belge numaraları
`ÖNEK-YIL-SIRA` (5 hane): PS perakende satış · TS toptan satış · SIP toptan sipariş · UE üretim emri · PRF parti · SA satın alma
siparişi · MK mal kabul · THS tahsilat · ODM tedarikçi ödemesi · IAL iade alacak dekontu · IAD iade · STK stok belgesi · KSA kasa fişi.
Kartlar: MUS-0001 müşteri, TED-0001 tedarikçi, HM-0001 malzeme.
