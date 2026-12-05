# Uzaktan erişim (dükkân dışından telefonla bağlanma)

Telefon dükkânın Wi-Fi'ındayken uzak erişime gerek yoktur. Dükkân dışından (mobil veriyle) bağlanmak için
**Cloudflare Tunnel** kullanılır: bilgisayar Cloudflare'a dışarı doğru bağlanır, modemde port açılmaz, telefon geçerli
bir https sertifikasıyla bağlanır. SQL Server / LocalDB portu hiçbir zaman internete açılmaz.

> **Durum (v2.0.0):** Program tarafı hazır. Kalıcı uzak erişim için **sizin Cloudflare hesabınız ve alan adınız** gerekir;
> bunlar henüz yapılandırılmadı. Geliştirme sırasında yalnız geçici test tünelleriyle (trycloudflare.com) denendi.

## Kalıcı kurulum (Cloudflare hesabı + alan adı ile)

1. Cloudflare hesabı açın, alan adınızı Cloudflare'a ekleyin.
2. **Zero Trust › Networks › Tunnels › Create a tunnel** (Cloudflared). Ad: örn. `altayli-dukkan`.
3. "Install connector" ekranındaki uzun **tünel anahtarını** (eyJ… ile başlar) kopyalayın. `cloudflared`'i ayrıca kurmanız gerekmez.
4. **Public hostname** ekleyin: alt alan adı `erp`, alan adı `alanadiniz.com`, hizmet **HTTP** › `localhost:5095`.
5. Programda **Mobil ve Senkronizasyon › Uzak erişim**: genel adresi (`https://erp.alanadiniz.com`) ve tünel anahtarını girip **Kaydet ve bağlan**.
   Program `cloudflared.exe`'yi resmî kaynaktan indirir, Cloudflare dijital imzasını doğrular ve arka planda çalıştırır.
   Anahtar bilgisayarda şifreli saklanır; ekranda ve kayıtlarda gösterilmez. **Anahtarı kimseyle paylaşmayın, GitHub'a koymayın.**
6. **HTTPS kontrolü** düğmesiyle doğrulayın, sonra telefonlarda bağlantı QR kodunu yeniden okutun (uzak adres QR'a eklenir).
7. Önerilen ek koruma: Cloudflare Access ile yalnız belirli e-postalara izin.

Kapatmak: Uzak erişim › Kapat (tünel durur, anahtar silinir).

## Geçici test tüneli (hesap gerekmez, yalnız deneme için)

```powershell
& "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:5095
```

- Ekranda `https://<rastgele>.trycloudflare.com` adresi çıkar; telefonda bağlantı ekranına **uzak adres** olarak yazılır.
- Adres **her başlatmada değişir**, pencere kapanınca ya da bilgisayar uyuyunca/yeniden başlayınca tünel kapanır.
- Kalıcı kullanım için uygun değildir; adresi bilen herkes giriş ekranına ulaşabilir (şifreler yine gereklidir).

## Bilgisayarın açık kalması

Telefonlar yalnız bilgisayar **açık ve uyanıkken** bağlanabilir. Kurulumdaki "Mobil erişim" seçeneği sunucuyu Windows oturumu
açılınca pencere olmadan başlatır. Bilgisayarın uykuya geçmesini önlemek için kurulumdaki **"Prize takılıyken uykuya geçme"**
seçeneğini (`--prevent-sleep`) ya da Windows **Ayarlar › Sistem › Güç** ayarını kullanın.

Ayrıntılar: [../docs/UZAKTAN_ERISIM.md](../docs/UZAKTAN_ERISIM.md)
