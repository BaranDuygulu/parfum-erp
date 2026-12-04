# Uzaktan erişim (aracı satıcı portalı)

> **Durum:** Altyapı hazır, gerçek tünelle **test edilmedi.** Tünel hesabı (Cloudflare) ve alan adı sizin tarafınızdan sağlanmalıdır.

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

## 2. Güvenli tünel (Cloudflare Tunnel — henüz kurulmadı)

> Programa hazır bir tünel kurulumu **eklenmedi.** Cloudflare hesabı ve alan adı sizden gelmelidir; bunlar olmadan uzak erişim çalışmaz.

1. Cloudflare hesabı ve alan adı gerekir. `cloudflared` kurun, bir tünel oluşturun.
2. Tünelin hedefi: `http://127.0.0.1:5095` (SQL Server / LocalDB portları internete açılmaz).
3. Uzak erişim adresine ek koruma (ör. Cloudflare Access) eklenmesi önerilir.

## Güvenlik notları

- Aracı hesapları yalnız **aracı portalını** görür (rol: "Aracı Satıcı"). Ana işletmenin maliyet, kâr ve diğer müşteri verilerine erişemez.
- Giriş denemeleri IP başına sınırlıdır (dakikada 20). Tünel `X-Forwarded-For` başlığını ilettiği için sınır gerçek istemci IP'sine uygulanır.
- Tüm kullanıcılar için güçlü şifre kullanın; ilk girişte şifre değişikliği zorunludur.
- Telefonda internet yoksa portal satışları **giden kutusunda** bekler ve bağlantı gelince aynı istek kimliğiyle gönderilir (mükerrer satış oluşmaz).

## Sizden beklenenler

- Cloudflare hesabı ve alan adı
- Dükkân bilgisayarının gün boyu açık ve internete bağlı olup olmayacağı
- Aracının kullanacağı telefon(lar) ile gerçek bir deneme (portal satışı + çevrimdışı giden kutusu)
