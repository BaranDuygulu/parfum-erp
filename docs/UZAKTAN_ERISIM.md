# Uzaktan erişim ve telefon bağlantısı

Telefonlar (Android uygulaması ya da tarayıcı) ana bilgisayardaki programa iki yoldan bağlanır:

| Yol | Ne zaman | Nasıl korunur |
|---|---|---|
| **Mağaza ağı (Wi-Fi)** `https://<bilgisayarın IP'si>:5443` | Telefon dükkânın Wi-Fi'ındayken. İnternet gerekmez. | https; sertifika bu bilgisayarda üretilir, telefon onu **SHA-256 parmak iziyle** tanır. |
| **Uzak erişim (Cloudflare Tunnel)** `https://erp.alanadiniz.com` | Telefon dükkân dışındayken. | Cloudflare'ın geçerli https sertifikası; bilgisayar dışarıya doğru bağlanır, modemde port açılmaz. |

Uygulama önce mağaza ağını, olmazsa uzak adresi dener. **SQL Server / LocalDB portu hiçbir zaman ağa açılmaz**; programın kendi
yerel adresi (`http://127.0.0.1:5095`) yalnız bu bilgisayardan erişilebilir.

Tüm ayarlar programda: **Yönetim › Kullanıcılar ve Yetkiler › Mobil ve Senkronizasyon › Bağlantı ve uygulama**
(ilk kurulum sihirbazında da 7–9. adımlar).

## 1. Sunucunun pencere kapalıyken de çalışması

Kurulumdaki **"Mobil erişim"** seçeneği (varsayılan açık) şunları yapar:

- Windows oturumu açılınca sunucuyu pencere olmadan başlatır (`HKCU\...\Run` › `AltayliParfume-Sunucu`, yönetici yetkisi gerekmez).
  Program penceresi açılınca bu sunucuya bağlanır; ikinci bir sunucu başlatmaz.
- Windows Güvenlik Duvarı'nda **yalnız özel / etki alanı ağları** için TCP 5443'e izin verir ("Altayli Parfume - yerel ag (https)").
  Bu adım yönetici onayı ister; reddedilirse telefon Wi-Fi üzerinden bağlanamaz (uzak erişim etkilenmez).
- İsteğe bağlı: prize takılıyken bilgisayarın uykuya geçmesini kapatır (kurulumda ayrı seçenek, varsayılan kapalı).

Elle: `ParfumERP.exe --register-background` / `--unregister-background`.

Bilgisayar kapalıysa, uykudaysa ya da internet yoksa telefonlar bağlanamaz; aracı satışları telefonda bekler (bkz. ANDROID_UYGULAMA.md).

## 2. Mağaza ağı (Wi-Fi)

- Açık/kapalı: Mobil ve Senkronizasyon › Mağaza ağı. Değişiklik sunucuyu kendiliğinden yeniden başlatır.
- Sertifika ilk açılışta üretilir (`%LOCALAPPDATA%\ParfumERP\certs`, Windows DPAPI ile şifreli). Parmak izi ekranda ve QR kodda görünür.
- Bilgisayarın IP adresi değişirse uygulama bir sonraki girişte yeni adresi sunucudan alır (sertifika aynı kaldığı sürece).
- Modem "misafir ağı / istemci yalıtımı" açıksa telefonlar bilgisayarı göremez; telefonu dükkânın ana Wi-Fi'ına bağlayın.

## 3. Uzak erişim: Cloudflare Tunnel

> **Durum:** Program tarafı hazır. Kalıcı tünel **sizin Cloudflare hesabınız ve alan adınızla** kurulur; bunlar olmadan uzak erişim çalışmaz.
> Geliştirmede yalnız geçici bir test tüneliyle (trycloudflare) denendi; kalıcı yapılandırma yapılmadı.

1. Cloudflare hesabı açın ve alan adınızı Cloudflare'a ekleyin.
2. **Zero Trust › Networks › Tunnels › Create a tunnel** (Cloudflared). Ad: örn. `altayli-dukkan`.
3. "Install connector" ekranındaki uzun **tünel anahtarını** (eyJ… ile başlar) kopyalayın. `cloudflared`'i kendiniz kurmanıza gerek yok.
4. **Public hostname** ekleyin: alt alan adı `erp`, alan adı `alanadiniz.com`, hizmet **HTTP** › `localhost:5095`.
5. Programda Mobil ve Senkronizasyon › Uzak erişim: genel adresi (`https://erp.alanadiniz.com`) ve tünel anahtarını girip **Kaydet ve bağlan**.
   Program `cloudflared.exe`'yi GitHub'daki resmî sürümden indirir, **Cloudflare, Inc. dijital imzasını doğrular** ve arka planda çalıştırır;
   kopar ise kendiliğinden yeniden bağlanır. Anahtar bilgisayarda şifreli saklanır, ekranda ve kayıtlarda gösterilmez.
6. **HTTPS kontrolü** düğmesi: sunucu kendi genel adresine internet üzerinden bağlanır ve sonucu gösterir.
7. Önerilen ek koruma: Cloudflare Access ile yalnız belirli e-postalara izin.

Kapatmak: Uzak erişim › Kapat (tünel durur, anahtar silinir).

## Güvenlik notları

- Her telefon girişi ayrı bir **oturum** açar; yönetici Mobil ve Senkronizasyon › Telefonlar ekranından kaybolan telefonun oturumunu kapatır.
  Kullanıcının **mobil erişimi** kapatılabilir (masaüstü/tarayıcı erişimi etkilenmez). Pasif yapılan kullanıcının tüm oturumları anında kapanır.
- Aracı hesapları yalnız aracı portalını görür; ana işletmenin maliyet, kâr ve diğer müşteri verilerine erişemez.
- Giriş denemeleri IP başına sınırlıdır. Tünel ve yerel vekil başlıkları yalnız bu bilgisayardan (127.0.0.1) gelirse dikkate alınır.
- "Şifremi unuttum" e-posta göndermez; talep yöneticinin ekranına düşer, yönetici geçici şifre verir.
