# Uzaktan erişim (aracı satıcı portalı)

> **Durum:** Altyapı hazır, gerçek tünelle **test edilmedi.** Tünel hesabı (Tailscale ya da Cloudflare) sizin tarafınızdan açılmalıdır.

Program, sunucuyu güvenlik için **yalnız bu bilgisayara açık** (`http://127.0.0.1:5095`) çalıştırır. Modemden port açmak
**önerilmez**. Aracı satıcının telefondan portala (`/portal`) bağlanabilmesi için aşağıdaki iki adım gerekir.

## 1. Sunucunun sürekli çalışması

Program penceresi kapanınca sunucu da durur. Pencere kapalıyken de çalışması için, **dükkân bilgisayarında, programı kullanan
Windows kullanıcısıyla** şu komutu bir kez çalıştırın (yönetici yetkisi gerekmez):

```powershell
& "$env:LOCALAPPDATA\Programs\ParfumERP\ParfumERP.exe" --register-background
```

- Windows oturumu açılınca `ParfumERP.exe --app --headless` başlatan, yalnız bu kullanıcıya ait bir "oturum açılışında çalıştır" kaydı
  (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run` › `AltayliParfume-Sunucu`) oluşur. Yönetici yetkisi gerekmez.
  (Görev Zamanlayıcı yöntemi standart kullanıcıda "Erişim engellendi" verdiği için değiştirildi.) Ayarlar › Uygulamalar › Başlangıç
  ekranında "ParfumERP" olarak görünür; program kaldırılınca kayıt da silinir.
- Program penceresi açıldığında arka plandaki sunucuyu bulur ve ona bağlanır; ikinci bir sunucu başlatmaz.
- Kaldırmak için: `ParfumERP.exe --unregister-background`
- Kurulum klasörünüz farklıysa yolu ona göre değiştirin (Ayarlar › Hakkında / kısayolun "Dosya konumunu aç" seçeneği).
- Bilgisayar uyku moduna geçerse portal da erişilemez olur. Windows güç ayarlarından uyku kapatılmalıdır.

## 2. Güvenli tünel (birini seçin)

### A. Tailscale — önerilen (özel ağ, internete açılmaz)

1. Dükkân bilgisayarına ve aracının telefonuna Tailscale kurun, aynı hesaba (tailnet) bağlayın.
2. Dükkân bilgisayarında: `tailscale serve --bg --https=443 http://127.0.0.1:5095`
3. Telefonda: `https://<bilgisayar-adı>.<tailnet>.ts.net/portal`
4. Yalnız tailnet'e eklenen cihazlar erişebilir. Aracı ayrılırsa cihazını tailnet'ten çıkarın **ve** programdaki aracı hesabını pasife alın.

### B. Cloudflare Tunnel (genel internet adresi)

1. Cloudflare hesabı ve alan adı gerekir. `cloudflared` kurun, bir tünel oluşturun.
2. Tünelin hedefi: `http://127.0.0.1:5095`
3. **Mutlaka** Cloudflare Access (e-posta doğrulamalı erişim) kuralı ekleyin; aksi hâlde giriş ekranı internete açık olur.

## Güvenlik notları

- Aracı hesapları yalnız **aracı portalını** görür (rol: "Aracı Satıcı"). Ana işletmenin maliyet, kâr ve diğer müşteri verilerine erişemez.
- Giriş denemeleri IP başına sınırlıdır (dakikada 20). Tünel `X-Forwarded-For` başlığını ilettiği için sınır gerçek istemci IP'sine uygulanır.
- Tüm kullanıcılar için güçlü şifre kullanın; ilk girişte şifre değişikliği zorunludur.
- Telefonda internet yoksa portal satışları **giden kutusunda** bekler ve bağlantı gelince aynı istek kimliğiyle gönderilir (mükerrer satış oluşmaz).

## Sizden beklenenler

- Tünel tercihi (Tailscale / Cloudflare) ve hesabı
- Dükkân bilgisayarının gün boyu açık ve internete bağlı olup olmayacağı
- Aracının kullanacağı telefon(lar) ile gerçek bir deneme (portal satışı + çevrimdışı giden kutusu)
