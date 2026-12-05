# Gereksinimler, sürücüler ve bağımlılıklar

## Windows bilgisayar (ana program)

| Gereken | Ayrıntı | Kurulum |
|---|---|---|
| İşletim sistemi | Windows 10 (1809+) veya Windows 11, **64-bit** | — |
| Disk | ~1 GB boş alan (program + veritabanı + yedekler zamanla büyür) | — |
| .NET çalışma ortamı | Gerekmez: programın içinde gelir (self-contained). | — |
| **Microsoft Edge WebView2** | Program penceresi için. Windows 11'de ve güncel Windows 10'da zaten vardır. | Yoksa kurulum otomatik indirip kurar. Elle: https://developer.microsoft.com/microsoft-edge/webview2/ (Evergreen Bootstrapper) |
| **SQL Server Express LocalDB** | Veritabanı motoru (ücretsiz, yalnız bu bilgisayarda çalışır, ağa açılmaz). | Yoksa kurulum Microsoft'tan indirip kurar (bir kez yönetici onayı). |
| İnternet | İlk kurulumda (LocalDB/WebView2 indirme) gerekir. Günlük kullanımda gerekmez; yalnız uzak erişim (Cloudflare) için gerekir. | — |

### LocalDB'yi elle kurma (otomatik kurulum başarısız olursa)

1. https://www.microsoft.com/tr-tr/sql-server/sql-server-downloads › **Express** › indirin.
2. Önyükleyicide **Medya indir › LocalDB** seçin, inen `SqlLocalDB.msi`'yi kurun.
3. Altaylı Parfüme kurulumunu yeniden çalıştırın.

### Yazıcı / barkod okuyucu / kasa donanımı

- **USB barkod okuyucu**: ek sürücü gerekmez; klavye gibi çalışan (HID) okuyucular doğrudan POS ve ürün ekranlarında çalışır.
  Okuyucunun okuma sonunda **Enter** göndermesi ayarlı olmalıdır (çoğu cihazda varsayılan).
- **Etiket / fiş yazıcısı**: üreticinin Windows sürücüsünü kurun; program Windows yazdırma penceresini kullanır.
- Ek sürücü ya da üçüncü taraf yazılım **gerekmez**.

### Güvenlik duvarı

- Telefonların mağaza Wi-Fi'ından bağlanması için **TCP 5443** yalnız **özel ağlarda** açılır (kurulumdaki "Mobil erişim" seçeneği, yönetici onayı ister).
- SQL Server / LocalDB portu hiçbir zaman ağa açılmaz.

## Android telefon

| Gereken | Ayrıntı |
|---|---|
| Android sürümü | **Android 8.0 (API 26) ve üstü** |
| Kamera | Barkod/QR okutma için (yoksa barkod elle yazılabilir) |
| İzinler | Kamera (ilk kullanımda sorulur), ağ erişimi. Konum, rehber vb. **istenmez**. |
| Kurulum izni | APK Play Store dışından kurulduğu için "bilinmeyen kaynaklardan yükleme" izni bir kez verilir. |
| Ağ | Mağaza Wi-Fi'ı (yerel ağ) veya internet (yalnız uzak erişim kuruluysa) |
